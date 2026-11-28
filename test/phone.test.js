// What a phone gets. Run with: npm test
//
// These read the page files, so they only catch something being removed. How it looks and works
// on a small screen still needs a browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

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
  assert.match(read('js/pages/chat.js'), /getElementById\('help-toggle'\)/);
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
  assert.match(head, /\.welcome,\s*\.help-now\s*\{\s*display:\s*none/, 'hidden unless a phone rule shows them');
  for (const target of ['/signup.html', '/login.html', '#help-now']) {
    assert.match(home, new RegExp(`<a href="${target}" class="welcome-`), target);
  }
  // The same numbers as the chat gives, so one cannot be changed without the other
  const numbers = (html, kind) => [...html.matchAll(new RegExp(`href="(tel:[+\\d]+)" class="${kind}`, 'g'))].map(match => match[1]);
  assert.equal(numbers(home, 'help-now-call').length, 3);
  assert.deepEqual(numbers(home, 'help-now-call'), numbers(read('chat.html'), 'help-link'));
});

test('a list is only hidden while the buttons that repeat it are there', () => {
  assert.match(read('chat.html'), /\.message-content:has\(\.quick-replies\) \.option-line\s*\{\s*display:\s*none/);
  assert.match(read('js/chatbot-client.js'), /labels\.has\(option\[1\]\)\) line\.classList\.add\('option-line'\)/);
});
