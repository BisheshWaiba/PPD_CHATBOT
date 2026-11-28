// One phone, more than one person. Run with: npm test
//
// A finished check-in is kept in the browser for the results page and the home screen. Logging out
// removes it, but people do not always log out: a sign-in runs out, or the browser is closed. The
// next person must never be shown the first one's answers. These run /js/auth.js, the script that
// guards this, against a stand-in for the browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import vm from 'vm';
import { fileURLToPath } from 'url';

const publicDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const read = file => fs.readFileSync(path.join(publicDir, file), 'utf8');

function storage() {
  const items = new Map();
  return {
    getItem: key => (items.has(key) ? items.get(key) : null),
    setItem: (key, value) => items.set(key, String(value)),
    removeItem: key => items.delete(key)
  };
}

// A page opening in a browser: `local` is shared by every tab, `session` belongs to one tab
function openPage({ local, session = storage() }) {
  const listeners = {};
  let reloads = 0;
  const window = {
    addEventListener: (type, listener) => (listeners[type] ||= []).push(listener),
    location: { pathname: '/', search: '', reload: () => { reloads += 1; }, assign() {}, replace() {} }
  };
  const document = {
    addEventListener() {},
    dispatchEvent() {},
    querySelector: () => null,
    body: { classList: { add() {}, remove() {} }, hasAttribute: () => false }
  };
  vm.runInNewContext(read('js/auth.js'), {
    window, document, localStorage: local, sessionStorage: session, URLSearchParams, AbortController,
    setTimeout, clearTimeout, CustomEvent: class {}, fetch: () => Promise.resolve({ status: 200 }),
    atob: text => Buffer.from(text, 'base64').toString('binary')
  });
  return {
    auth: window.MOMAuth,
    fire: (type, event) => (listeners[type] || []).forEach(listener => listener(event)),
    reloads: () => reloads
  };
}

const token = `x.${Buffer.from(JSON.stringify({ exp: 4102444800 })).toString('base64url')}.y`;
const mina = { id: 'mina-1', name: 'Mina' };
const sita = { id: 'sita-2', name: 'Sita' };

const takeCheckIn = local => {
  local.setItem('epdsAnswers', '[3,3,3,3,3,3,3,3,3,3]');
  local.setItem('epdsCompletedAt', '2026-11-28T10:00:00Z');
  local.setItem('userAge', '29');
};
const kept = local => ['epdsAnswers', 'epdsCompletedAt', 'userAge'].filter(key => local.getItem(key) !== null);

test('another account signing in removes a check-in left by someone who never logged out', () => {
  const local = storage();
  const page = openPage({ local });
  page.auth.saveSession(token, mina, true);
  takeCheckIn(local);
  page.auth.clearSession(); // her sign-in ran out
  page.auth.saveSession(token, sita, true);
  assert.deepEqual(kept(local), []);
});

test('the same account signing in again still has its check-in', () => {
  const local = storage();
  const page = openPage({ local });
  page.auth.saveSession(token, mina, true);
  takeCheckIn(local);
  page.auth.clearSession();
  page.auth.saveSession(token, mina, false);
  assert.equal(kept(local).length, 3);
});

test('a check-in nobody can be sure about is removed: it was saved before owners were noted', () => {
  const local = storage();
  takeCheckIn(local);
  openPage({ local }).auth.saveSession(token, sita, true);
  assert.deepEqual(kept(local), []);
});

test('opening any page checks first, for a sign-in that is already there', () => {
  const local = storage();
  openPage({ local }).auth.saveSession(token, mina, false); // not remembered: it goes with the tab
  takeCheckIn(local);
  // The browser is closed; later someone else is signed in on it without passing the sign-in form
  local.setItem('token', token);
  local.setItem('user', JSON.stringify(sita));
  openPage({ local });
  assert.deepEqual(kept(local), []);
});

test('opening a page keeps the check-in for its owner, and while nobody is signed in', () => {
  const local = storage();
  openPage({ local }).auth.saveSession(token, mina, true);
  takeCheckIn(local);
  openPage({ local });
  assert.equal(kept(local).length, 3, 'the owner');
  local.removeItem('token');
  local.removeItem('user');
  openPage({ local });
  assert.equal(kept(local).length, 3, 'signed out: every page that shows it needs a sign-in');
});

test('two tabs, two accounts: whoever reads or writes next only ever has their own', () => {
  const local = storage();
  const first = openPage({ local });
  first.auth.saveSession(token, mina, false);
  const second = openPage({ local });
  second.auth.saveSession(token, sita, false);
  first.auth.claimCheckin(); // the first tab is about to save its answers
  takeCheckIn(local);
  second.auth.claimCheckin(); // the second tab is about to show a result
  assert.deepEqual(kept(local), []);
});

test('logging out removes the check-in and the note of whose it was', () => {
  const local = storage();
  const page = openPage({ local });
  page.auth.saveSession(token, mina, true);
  takeCheckIn(local);
  page.auth.logout('/');
  assert.deepEqual(kept(local), []);
  assert.equal(local.getItem('checkinOwner'), null);
});

test('a page brought back with Back is drawn again if someone else is signed in by now', () => {
  const local = storage();
  openPage({ local }).auth.saveSession(token, mina, true);
  const page = openPage({ local });
  page.fire('pageshow', { persisted: true });
  assert.equal(page.reloads(), 0, 'still the same person');
  openPage({ local }).auth.saveSession(token, sita, true);
  page.fire('pageshow', { persisted: false });
  assert.equal(page.reloads(), 0, 'an ordinary load is already fresh');
  page.fire('pageshow', { persisted: true });
  assert.equal(page.reloads(), 1);
});

test('a tab left open is drawn again when the account changes in another tab', () => {
  const local = storage();
  openPage({ local }).auth.saveSession(token, mina, true);
  const page = openPage({ local });
  page.fire('storage', { key: 'token' });
  page.fire('storage', { key: 'epdsAnswers' });
  assert.equal(page.reloads(), 0);
  openPage({ local }).auth.saveSession(token, sita, true);
  page.fire('storage', { key: 'token' });
  assert.equal(page.reloads(), 1);
});

test('a browser that blocks storage still gets the sign-in script', () => {
  const refuse = () => { throw new Error('storage is blocked'); };
  const blocked = { getItem: refuse, setItem: refuse, removeItem: refuse };
  assert.equal(typeof openPage({ local: blocked, session: blocked }).auth.apiFetch, 'function');
});

test('the pages that save or show the check-in make sure whose it is at that moment', () => {
  assert.match(read('js/pages/check-in.js'), /MOMAuth\.claimCheckin\(\);\s*localStorage\.setItem\('epdsLanguage'/);
  assert.match(read('js/chatbot-client.js'), /MOMAuth\.claimCheckin\(\);\s*response = respondTo\(userMessage\);/);
  assert.match(read('js/pages/home.js'), /MOMAuth\.claimCheckin\(\);\s*result = checkInSummary/);
});
