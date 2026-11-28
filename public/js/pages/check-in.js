// The check-in, one question to a screen (check-in.html). The questions, the scoring and the
// result's wording are the ones the chat uses, and a finished check-in is kept the same way: in
// this browser for the report page, and in the account's history.
import { EPDS_LENGTH, EPDS_QUESTIONS, buildEpdsResults, scoreEpds } from '../chat-logic.js';
import { checkInTitle } from '../history-format.js';
import { createRecorder } from '../history-recorder.js';

const SAVE_WAIT_MS = 6000; // how long the result waits for saving before saying it did not work

const byId = id => document.getElementById(id);
const asking = byId('asking');
const next = byId('next');
const back = byId('back');
const dialog = byId('help-dialog');
const radios = [...document.querySelectorAll('input[name="answer"]')];
const languages = [...document.querySelectorAll('[data-language]')];

const answers = []; // 1 to 4, question by question. Nothing is stored until all ten are answered
let index = 0;
let language = 'english';
let finished = false;
let storedHere = false;

const recorder = createRecorder((method, path, body) => window.MOMAuth.apiFetch(path, {
  method,
  headers: body ? { 'Content-Type': 'application/json' } : {},
  body: body ? JSON.stringify(body) : undefined
}));

function render(moved) {
  const item = EPDS_QUESTIONS[language][index];
  const nepali = language === 'nepali';
  asking.lang = nepali ? 'ne' : 'en';
  byId('count').textContent = `${index + 1} of ${EPDS_LENGTH}`;
  byId('progress').style.width = `${(index + 1) / EPDS_LENGTH * 100}%`;
  byId('when').textContent = nepali ? 'विगत ७ दिनमा' : 'In the past 7 days';
  byId('question').textContent = item.q;
  byId('note').hidden = index !== 0;
  radios.forEach((radio, i) => {
    radio.checked = answers[index] === i + 1;
    radio.nextElementSibling.textContent = item.a[i];
    radio.parentElement.classList.toggle('is-picked', radio.checked);
  });
  languages.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.language === language)));
  back.hidden = index === 0;
  next.disabled = !answers[index];
  next.textContent = index === EPDS_LENGTH - 1 ? 'See my result' : 'Next question';
  if (moved) {
    window.scrollTo({ top: 0, behavior: 'instant' });
    byId('question').focus({ preventScroll: true }); // so a screen reader reads the new question
  }
}

radios.forEach((radio, i) => radio.addEventListener('change', () => {
  answers[index] = i + 1;
  radios.forEach(other => other.parentElement.classList.toggle('is-picked', other.checked));
  next.disabled = false;
}));

languages.forEach(button => button.addEventListener('click', () => {
  language = button.dataset.language;
  render(false);
}));

// Each question is a step in the browser's history, so the phone's Back button goes back one
history.replaceState({ question: 0 }, '');
next.addEventListener('click', () => {
  if (!answers[index]) return;
  if (index === EPDS_LENGTH - 1) {
    finish();
    return;
  }
  index += 1;
  history.pushState({ question: index }, '');
  render(true);
});
back.addEventListener('click', () => history.back());
window.addEventListener('popstate', event => {
  if (dialog.open) dialog.close();
  if (finished) return;
  index = Math.min(event.state?.question ?? 0, answers.length, EPDS_LENGTH - 1);
  render(true);
});

byId('help').addEventListener('click', () => dialog.showModal());
byId('help-close').addEventListener('click', () => dialog.close());

// What the chat says after question 10, without its link and its "type menu" instruction
function resultText() {
  return buildEpdsResults(answers, language)
    .split('\n')
    .filter(line => !line.startsWith('📄') && !line.includes("'menu'"))
    .join('\n')
    .trim();
}

async function finish() {
  if (finished) return;
  finished = true;
  next.disabled = true;
  back.disabled = true;
  languages.forEach(button => { button.disabled = true; });
  next.textContent = 'Saving…';

  // For the report page and the home screen. The same keys the chat writes.
  try {
    window.MOMAuth.claimCheckin();
    localStorage.setItem('epdsLanguage', language);
    localStorage.setItem('epdsAnswers', JSON.stringify(answers));
    localStorage.setItem('epdsCompletedAt', new Date().toISOString());
    storedHere = true;
  } catch (error) {
    storedHere = false; // storage is blocked: the result is shown on this page instead
  }

  // For the account's history, as a conversation
  const questions = EPDS_QUESTIONS[language];
  const { score, selfHarm } = scoreEpds(answers);
  recorder.record('user', checkInTitle(score, selfHarm));
  answers.forEach((answer, i) => {
    recorder.record('bot', `Question ${i + 1} of ${EPDS_LENGTH}: ${questions[i].q}`);
    recorder.record('user', questions[i].a[answer - 1]);
  });
  recorder.record('bot', resultText());
  await waitForSaving();
}

async function waitForSaving() {
  await Promise.race([recorder.idle(), new Promise(resolve => setTimeout(resolve, SAVE_WAIT_MS))]);
  if (recorder.pending()) {
    leaveQuestions();
    byId('unsaved').hidden = false;
  } else {
    showResult();
  }
}

function leaveQuestions() {
  document.querySelector('.checkin').classList.add('is-over');
  asking.hidden = true;
  byId('foot').hidden = true;
}

byId('save-again').addEventListener('click', async event => {
  event.target.disabled = true;
  recorder.startNew(); // sends what is still waiting
  await waitForSaving();
  event.target.disabled = false;
});
byId('skip-saving').addEventListener('click', showResult);

function showResult() {
  // The report page is in English. A result in Nepali is shown here, in Nepali.
  if (language === 'english' && storedHere) {
    openReport();
    return;
  }
  leaveQuestions();
  byId('unsaved').hidden = true;
  byId('done-text').lang = language === 'nepali' ? 'ne' : 'en';
  byId('done-text').textContent = resultText();
  byId('done').hidden = false;
  window.scrollTo({ top: 0, behavior: 'instant' });
  byId('done-title').focus({ preventScroll: true });
}

// Goes back past the question steps first, so Back from the report leaves the check-in
// rather than returning to the middle of it
function openReport() {
  const steps = history.state?.question ?? 0;
  if (!steps) {
    location.replace('/report.html');
    return;
  }
  window.addEventListener('popstate', () => location.replace('/report.html'), { once: true });
  history.go(-steps);
}

render(false);
