// The phone home screen in home.html: the greeting, the last check-in and the pages under "Learn".
import { PPD_INFO, checkInSummary } from '../chat-logic.js';

const byId = id => document.getElementById(id);

// An information topic, in the words the chat uses. Its first line is the title; "• " lines are a list.
document.querySelectorAll('.app-topic').forEach(section => {
  const [title, ...lines] = PPD_INFO[section.dataset.topic].split('\n').filter(Boolean);
  section.querySelector('h2').textContent = title;
  const text = section.querySelector('.app-topic-text');
  let list = null;
  for (const line of lines) {
    const bullet = line.startsWith('• ');
    if (!bullet) list = null;
    else if (!list) text.append(list = document.createElement('ul'));
    const element = document.createElement(bullet ? 'li' : 'p');
    element.textContent = bullet ? line.slice(2) : line;
    (bullet ? list : text).append(element);
  }
});

function greet(user) {
  const hour = new Date().getHours();
  const time = hour >= 5 && hour < 12 ? 'Good morning' : hour >= 12 && hour < 17 ? 'Good afternoon' : 'Good evening';
  const words = String(user.name || '').trim().split(/\s+/).filter(Boolean);
  byId('app-greeting').textContent = words.length ? `${time}, ${words[0]}` : time;
  byId('app-initials').textContent = (words.slice(0, 2).map(word => Array.from(word)[0]).join('') || 'U').toUpperCase();
}
document.addEventListener('mom:auth', event => {
  if (event.detail.user) greet(event.detail.user);
});

// The result tile shows the finished check-in kept in this browser, the one the report page shows
function showLastCheckIn() {
  let result = null;
  let when = '';
  try {
    window.MOMAuth.claimCheckin();
    result = checkInSummary(JSON.parse(localStorage.getItem('epdsAnswers')));
    const date = new Date(localStorage.getItem('epdsCompletedAt') || '');
    if (!Number.isNaN(date.getTime())) when = date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  } catch (error) {
    // Storage is blocked or what is in it cannot be read: there is no result to show
  }
  const tile = byId('app-last');
  tile.href = result ? '/report.html' : '/check-in.html';
  tile.classList.toggle('has-result', Boolean(result));
  tile.classList.toggle('is-flag', Boolean(result && result.flagged));
  byId('app-score').textContent = result ? result.score : '';
  byId('app-last-title').textContent = result ? 'Last check-in' : 'No check-in yet';
  byId('app-last-note').textContent = result ? [when, 'see report'].filter(Boolean).join(' · ') : 'Your result shows here';
}
showLastCheckIn();
// Coming back with the phone's Back button can show the page as it was: look again
window.addEventListener('pageshow', showLastCheckIn);
