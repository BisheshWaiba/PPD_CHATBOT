// What a phone gets. Run with: npm test
//
// These read the page files, so they only catch something being removed. How it looks and works
// on a small screen still needs a browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { buildEpdsResults, checkInSummary, PPD_INFO } from '../public/js/chat-logic.js';
import { checkInTitle, readCheckIn, monthLabel } from '../public/js/history-format.js';

const publicDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const read = file => fs.readFileSync(path.join(publicDir, file), 'utf8');

test('where the chat closes its side panel, the helplines stay one tap away', () => {
  const chat = read('chat.html');
  const small = chat.slice(chat.indexOf('@media (max-width: 900px)'), chat.indexOf('@media (max-width: 600px)'));
  assert.match(small, /\.help-bar\s*\{[^}]*display:\s*flex/, 'the help bar shows where the panel is hidden');
  assert.match(small, /\.chat-body\.help-open \.chat-aside\s*\{[^}]*display:\s*flex/, 'and the panel can be opened');
  assert.match(chat, /<a href="tel:1166" class="help-call">/);
  assert.match(chat, /id="help-toggle" aria-expanded="false" aria-controls="chat-help"/);
  assert.match(chat, /<aside class="chat-aside" id="chat-help"/);
  // A phone has no help bar: its Help button is in the chat's own top bar, and opens the same panel
  assert.match(chat, /<button type="button" class="chat-help-button" aria-expanded="false" aria-controls="chat-help">/);
  assert.match(chat, /\.chat-help-button\s*\{\s*display:\s*inline-flex/);
  assert.match(read('js/pages/chat.js'), /querySelectorAll\('\[aria-controls="chat-help"\]'\)/);
});

test('the chat script and the chat styles mean the same screens by "a phone"', () => {
  const screens = '(max-width: 600px), (max-width: 950px) and (max-height: 500px)';
  assert.ok(read('chat.html').includes(`@media ${screens}`), 'the phone styles');
  assert.ok(read('js/chatbot-client.js').includes(`matchMedia('${screens}')`), 'long replies start at their first line there');
});

test('the phone welcome screen leads to signing up, signing in and help that needs neither', () => {
  const home = read('home.html');
  const head = home.slice(0, home.indexOf('</head>'));
  assert.match(head, /<script src="\/js\/pages\/welcome\.js"><\/script>/, 'decided before the page is drawn');
  assert.match(head, /\.welcome,\s*\.help-now,\s*\.app-topic,\s*\.app-home,\s*\.app-tabs\s*\{\s*display:\s*none/, 'hidden unless a phone rule shows them');
  for (const target of ['/signup.html', '/login.html', '#help-now']) {
    assert.match(home, new RegExp(`<a href="${target}" class="welcome-`), target);
  }
  // The same numbers as the chat gives, so one cannot be changed without the other
  const numbers = (html, kind) => [...html.matchAll(new RegExp(`href="(tel:[+\\d]+)" class="${kind}`, 'g'))].map(match => match[1]);
  assert.equal(numbers(home, 'call-card').length, 3);
  assert.deepEqual(numbers(home, 'call-card'), numbers(read('chat.html'), 'help-link'));
});

test('every link on the phone home screen leads somewhere', () => {
  const home = read('home.html');
  const app = home.slice(home.indexOf('<div class="app-home">'), home.indexOf('</nav>', home.indexOf('class="app-tabs"')));
  const links = [...app.matchAll(/<a href="([^"]+)"/g)].map(match => match[1]);
  for (const target of ['/account.html', '/chat.html', '/check-in.html', '/history.html', '#help-now', '#learn-what', '#learn-symptoms', '#learn-selfcare']) {
    assert.ok(links.includes(target), `no link to ${target}`);
  }
  for (const link of links.filter(link => link.length > 1 && link.startsWith('#'))) {
    assert.ok(home.includes(`id="${link.slice(1)}"`), `${link} has no screen`);
  }
  // Each Learn page shows one of the chat's own information texts
  const topics = [...home.matchAll(/class="app-topic" id="[^"]+" data-topic="(\d)"/g)].map(match => match[1]);
  assert.equal(topics.length, 3);
  for (const topic of topics) assert.ok(PPD_INFO[topic], `no information text ${topic}`);
});

test('the home screen follows who is signed in', () => {
  assert.match(read('js/auth.js'), /new CustomEvent\('mom:auth'/);
  for (const script of ['js/pages/welcome.js', 'js/pages/home.js']) assert.match(read(script), /addEventListener\('mom:auth'/, script);
});

test('the result on the home screen: only a finished check-in, flagged like the report', () => {
  const never = [1, 1, 4, 1, 4, 4, 4, 4, 4, 4]; // the answer worth no points, question by question
  assert.deepEqual(checkInSummary(never), { score: 0, flagged: false });
  // Any thought of self-harm is flagged, however low the total
  assert.deepEqual(checkInSummary([...never.slice(0, 9), 3]), { score: 1, flagged: true });
  // Either side of the cut-off of 10: three questions worth 3 points, then 0 or 1 more
  assert.deepEqual(checkInSummary([4, 4, 1, 1, 4, 4, 4, 4, 4, 4]), { score: 9, flagged: false });
  assert.deepEqual(checkInSummary([4, 4, 1, 2, 4, 4, 4, 4, 4, 4]), { score: 10, flagged: true });
  for (const unfinished of [null, undefined, 'x', [], never.slice(0, 9), [...never.slice(0, 9), 5], [...never.slice(0, 9), '4']]) {
    assert.equal(checkInSummary(unfinished), null, JSON.stringify(unfinished));
  }
});

test('the one-question check-in needs a sign-in, picks no answer itself and offers help', () => {
  const page = read('check-in.html');
  const script = read('js/pages/check-in.js');
  assert.match(page, /<body data-require-auth>/);
  assert.equal([...page.matchAll(/<input type="radio" name="answer" value="[1-4]">/g)].length, 4, 'four answers, none ticked');
  assert.match(page, /id="next" disabled/, 'nothing moves on until she has chosen');
  const numbers = (html, kind) => [...html.matchAll(new RegExp(`href="(tel:[+\\d]+)" class="${kind}`, 'g'))].map(match => match[1]);
  assert.deepEqual(numbers(page, 'call-card'), numbers(read('chat.html'), 'help-link'));
  // The questions, scoring and result are the shared ones, and nothing of its own
  assert.match(script, /import \{ EPDS_LENGTH, EPDS_QUESTIONS, buildEpdsResults, scoreEpds \} from '\.\.\/chat-logic\.js'/);
  assert.match(script, /createRecorder/, 'a finished check-in is saved to the account, as the privacy policy says');
});

test('the result saved to the history keeps the warning and the helplines, not the chat instructions', () => {
  const selfHarm = [1, 1, 4, 1, 4, 4, 4, 4, 4, 3];
  for (const language of ['english', 'nepali']) {
    // The same filter as resultText() in check-in.js
    const text = buildEpdsResults(selfHarm, language).split('\n').filter(line => !line.startsWith('📄') && !line.includes("'menu'")).join('\n').trim();
    assert.match(text, /⚠️/, language);
    assert.match(text, /1166/, language);
    assert.doesNotMatch(text, /<a |'menu'/, language);
    assert.ok(text.length <= 4000, `${language}: ${text.length} characters, more than one saved message holds`);
  }
});

test('the phone result screen hides nothing from a printed report, and every hidden part can be opened', () => {
  const report = read('report.html');
  const phone = report.slice(report.indexOf('/* Phones, on screen only'), report.indexOf('@media print'));
  assert.match(phone, /@media screen and \(max-width: 600px\), screen and \(max-width: 950px\) and \(max-height: 500px\)/);
  const panels = [...report.matchAll(/<section class="panel[^"]*" id="([a-z-]+)"/g)].map(match => match[1]);
  const rows = [...report.matchAll(/<button type="button" class="result-row[^"]*" aria-expanded="false" aria-controls="([a-z-]+)"/g)].map(match => match[1]);
  assert.equal(panels.length, 3);
  assert.deepEqual(rows, panels);
  assert.doesNotMatch(phone, /\.safety\s*\{[^}]*display:\s*none/, 'the notice about question 10 is never hidden');
  assert.match(report, /<div class="result-help phone-only no-print">[\s\S]*?href="tel:1166"/);
});

test('History reads back the check-in the check-in screen saved', () => {
  assert.deepEqual(readCheckIn(checkInTitle(14, false)), { score: 14, flagged: true, summary: 'Possible depression' });
  assert.deepEqual(readCheckIn(checkInTitle(9, false)), { score: 9, flagged: false, summary: 'Below the usual cut-off' });
  // Thoughts of self-harm are never shown as an all-clear, however low the score
  assert.deepEqual(readCheckIn(checkInTitle(1, true)), { score: 1, flagged: true, summary: 'Please reach out for support' });
  assert.deepEqual(readCheckIn('Check-in (10 questions)'), { score: null, flagged: false, summary: '10 questions' });
  for (const other of ['Check-in: 31/30', 'Check-in: 5/30 and more', 'I did a check-in', '', undefined]) {
    assert.equal(readCheckIn(other), null, String(other));
  }
  const now = new Date('2026-11-28T10:00:00Z');
  assert.equal(monthLabel('2026-11-02T10:00:00Z', { now, locale: 'en-GB', timeZone: 'UTC' }), 'This month');
  assert.equal(monthLabel('2025-11-02T10:00:00Z', { now, locale: 'en-GB', timeZone: 'UTC' }), 'November 2025');
});

test('the bottom bar is one set of styles, and History has it with every tab leading somewhere', () => {
  assert.match(read('css/site.css'), /\.app-tabs\.is-page,\s*html\.signed-in \.app-tabs\s*\{/);
  const history = read('history.html');
  const bar = history.slice(history.indexOf('<nav class="app-tabs is-page"'), history.indexOf('</nav>', history.indexOf('<nav class="app-tabs is-page"')));
  assert.deepEqual([...bar.matchAll(/<a href="([^"]+)"/g)].map(match => match[1]), ['/', '/chat.html', '/check-in.html', '/history.html', '/#help-now']);
  assert.match(bar, /href="\/history\.html" aria-current="page"/);
});

test('the phone account screen can do everything the panels can', () => {
  const page = read('account.html');
  const phone = page.slice(page.indexOf('<div class="me">'), page.indexOf('<div class="container account-wrap">'));
  for (const id of ['me-resend', 'me-download', 'me-logout', 'me-password', 'me-delete-account']) {
    assert.ok(phone.includes(`id="${id}"`), `no ${id}`);
  }
  for (const link of ['/', '/privacy.html', '/terms.html', '/aboutus.html']) assert.ok(phone.includes(`href="${link}"`), `no link to ${link}`);
  for (const target of [...phone.matchAll(/aria-controls="([a-z-]+)"/g)].map(match => match[1])) assert.ok(phone.includes(`id="${target}"`), target);
  const script = read('js/pages/account.js');
  for (const wired of [/wireResend\(\$\('me-resend'\)/, /wireDownload\(\$\('me-download'\)/, /wireDelete\(\$\('me-delete-account'\), \$\('me-password'\)/]) assert.match(script, wired);
});

test('a list is only hidden while the buttons that repeat it are there', () => {
  assert.match(read('chat.html'), /\.message:has\(\.quick-replies\) \.option-line\s*\{\s*display:\s*none/);
  assert.match(read('js/chatbot-client.js'), /labels\.has\(option\[1\]\)\) line\.classList\.add\('option-line'\)/);
});
