// Running on Vercel. Run with: npm test
//
// Vercel differs from `npm start` in ways that could quietly weaken the site: it serves public/
// itself (so Express never sees those requests), it starts and stops copies of the app as visitors
// come and go, and it may pause a copy as soon as it has answered. These tests cover each of those.
// The ones that need a real MongoDB are skipped unless TEST_MONGO_URI is set.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { connectTestDatabase, dropTestDatabase } from './support/mongo.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mom-vercel-test-'));
process.env.AUTH_DATA_DIR = dataDir;
process.env.JWT_SECRET = 'test-secret-'.padEnd(48, 'x');

const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const config = JSON.parse(read('vercel.json'));
const useMongo = Boolean(process.env.TEST_MONGO_URI);
const needsMongo = { skip: !useMongo && 'set TEST_MONGO_URI to run this against a real MongoDB' };

// The same server and options, but this database, whatever the address named before
function withDatabase(uri, name) {
  const parts = uri.match(/^(mongodb(?:\+srv)?:\/\/[^/?]+)[^?]*(\?.*)?$/);
  assert.ok(parts, 'TEST_MONGO_URI is a MongoDB address');
  return `${parts[1]}/${name}${parts[2] || ''}`;
}

test('the test database address never keeps another database\'s name', () => {
  for (const [from, to] of [
    ['mongodb://127.0.0.1:27017', 'mongodb://127.0.0.1:27017/t'],
    ['mongodb://127.0.0.1:27017/', 'mongodb://127.0.0.1:27017/t'],
    ['mongodb+srv://u:p@c.example.net/real?retryWrites=true&w=majority', 'mongodb+srv://u:p@c.example.net/t?retryWrites=true&w=majority'],
    ['mongodb+srv://u:p@c.example.net/?appName=x', 'mongodb+srv://u:p@c.example.net/t?appName=x']
  ]) assert.equal(withDatabase(from, 't'), to);
});

async function serve(handler) {
  const http = await import('http');
  const server = http.createServer(handler).listen(0);
  await new Promise(resolve => server.once('listening', resolve));
  return { base: `http://127.0.0.1:${server.address().port}`, close: () => new Promise(resolve => server.close(resolve)) };
}

before(async () => {
  if (useMongo) await connectTestDatabase('vercel');
});
after(async () => {
  if (useMongo) await dropTestDatabase();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

// --- The configuration ------------------------------------------------------------------------

test('pages served by Vercel carry the same security headers as pages served by the app', async () => {
  const previous = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  const { createApp } = await import('../app.js');
  const server = await serve(createApp());
  const fromApp = (await fetch(`${server.base}/login.html`)).headers;
  if (previous === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = previous;
  await server.close();

  const everywhere = config.headers.find(rule => rule.source === '/(.*)');
  const fromVercel = Object.fromEntries(everywhere.headers.map(header => [header.key.toLowerCase(), header.value]));
  for (const name of ['content-security-policy', 'x-content-type-options', 'referrer-policy', 'x-frame-options', 'strict-transport-security']) {
    assert.ok(fromApp.get(name), `the app sends ${name}`);
    assert.equal(fromVercel[name], fromApp.get(name), name);
  }
});

test('Vercel publishes only public/, and sends everything else to the app', () => {
  assert.equal(config.framework, null, 'not guessed: app.js must not be taken for the entry point');
  assert.equal(config.outputDirectory, 'public');
  assert.deepEqual(config.rewrites, [
    { source: '/', destination: '/home.html' },
    { source: '/chat', destination: '/chat.html' },
    { source: '/(.*)', destination: '/api' }
  ]);
  assert.deepEqual(fs.readdirSync(path.join(root, 'api')), ['index.js'], 'every file in api/ becomes a public address');
});

test('the app\'s own copy of the pages it sends itself goes with it', () => {
  const included = config.functions['api/index.js'].includeFiles;
  assert.equal(included, 'public/*.html');
  for (const [, file] of read('app.js').matchAll(/sendFile\(path\.join\(__dirname, 'public', '([^']+)'\)\)/g)) {
    assert.match(file, /^[^/]+\.html$/, `${file} is covered by public/*.html`);
  }
});

test('secrets and local data are never uploaded', () => {
  const ignored = read('.vercelignore').split(/\r?\n/);
  for (const entry of ['.env', '.env.*', 'data', 'review']) assert.ok(ignored.includes(entry), entry);
});

test('saved chats still expire: Vercel calls the clean-up once a day', () => {
  assert.deepEqual(config.crons, [{ path: '/api/cron/cleanup', schedule: '0 3 * * *' }]);
});

// --- Work after the answer --------------------------------------------------------------------

test('an email being sent after the answer keeps Vercel running until it is done', async () => {
  const { inBackground } = await import('../util/accountEmails.js');
  const symbol = Symbol.for('@vercel/request-context');
  const held = [];
  globalThis[symbol] = { get: () => ({ waitUntil: promise => held.push(promise) }) };
  try {
    let sent = false;
    inBackground(new Promise(resolve => setTimeout(() => { sent = true; resolve(); }, 20)), 'test');
    assert.equal(held.length, 1);
    assert.equal(sent, false, 'the answer does not wait');
    await held[0];
    assert.equal(sent, true);
  } finally {
    delete globalThis[symbol];
  }
});

// --- The daily clean-up -----------------------------------------------------------------------

test('the clean-up address only answers to Vercel\'s secret', async () => {
  const { createApp } = await import('../app.js');
  const { initUserStore } = await import('../util/userStore.js');
  initUserStore({ mongoConnected: useMongo });
  const server = await serve(createApp());
  const call = authorization => fetch(`${server.base}/api/cron/cleanup`, { headers: authorization ? { authorization } : {} });
  try {
    delete process.env.CRON_SECRET;
    assert.equal((await call('Bearer anything')).status, 404, 'switched off without a secret');
    process.env.CRON_SECRET = 'a-cron-secret-of-some-length';
    assert.equal((await call()).status, 401);
    assert.equal((await call('Bearer wrong')).status, 401);
    const right = await call('Bearer a-cron-secret-of-some-length');
    assert.equal(right.status, 200);
    assert.deepEqual(await right.json(), { success: true, removed: 0 });
  } finally {
    delete process.env.CRON_SECRET;
    await server.close();
  }
});

// --- The function itself ----------------------------------------------------------------------

const restore = saved => {
  for (const [name, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
};

// No database: the connection is stood in for, to see which address it is given
test('the address added by Vercel\'s MongoDB integration is used when MONGO_URI is not set', async () => {
  const { default: mongoose } = await import('mongoose');
  const saved = { NODE_ENV: process.env.NODE_ENV, MONGO_URI: process.env.MONGO_URI, MONGODB_URI: process.env.MONGODB_URI };
  const connect = mongoose.connect;
  const asked = [];
  mongoose.connect = async uri => { asked.push(uri); throw new Error('stand-in: no database here'); };
  process.env.NODE_ENV = 'production';
  process.env.MONGO_URI = ''; // empty, not removed, so that a local .env cannot fill it in
  process.env.MONGODB_URI = 'mongodb://integration.invalid/a';
  const { default: handler } = await import('../api/index.js');
  const server = await serve(handler);
  try {
    await fetch(`${server.base}/healthz`);
    process.env.MONGO_URI = 'mongodb://own.invalid/b';
    await fetch(`${server.base}/healthz`);
    assert.deepEqual(asked, ['mongodb://integration.invalid/a', 'mongodb://own.invalid/b'], 'your own setting comes first');
  } finally {
    mongoose.connect = connect;
    await server.close();
    restore(saved);
  }
});

test('with no database, the function says so, and tries again on the next visit', { timeout: 30000 }, async () => {
  const saved = { NODE_ENV: process.env.NODE_ENV, MONGO_URI: process.env.MONGO_URI, MONGODB_URI: process.env.MONGODB_URI, AUTH_STORE: process.env.AUTH_STORE };
  process.env.NODE_ENV = 'production';
  process.env.MONGO_URI = '';
  process.env.MONGODB_URI = '';
  delete process.env.AUTH_STORE;
  const { default: handler } = await import('../api/index.js');
  const server = await serve(handler);
  try {
    assert.equal((await fetch(`${server.base}/healthz`)).status, 503);
    const login = await fetch(`${server.base}/api/v1/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"email":"a@example.com","password":"x"}' });
    assert.equal(login.status, 503, 'never the local user file on Vercel');
    assert.equal(fs.existsSync(path.join(dataDir, 'users.json')), false);
    if (useMongo) {
      process.env.MONGO_URI = withDatabase(process.env.TEST_MONGO_URI, 'sutkeri_test_vercel');
      const { default: mongoose } = await import('mongoose');
      await mongoose.disconnect();
      assert.equal((await fetch(`${server.base}/healthz`)).status, 200, 'the next request connects');
    }
  } finally {
    await server.close();
    restore(saved);
  }
});

// --- Limits shared by every copy --------------------------------------------------------------

// No database here: its two calls are stood in for, each taking a moment to answer as a real one
// does, and each changing the count in one step as MongoDB does for a single document.
test('requests arriving together cannot all get in before any is counted', async () => {
  const { initUserStore } = await import('../util/userStore.js');
  const { default: RateLimit } = await import('../models/RateLimit.js');
  const { RateLimiter } = await import('../util/rateLimit.js');
  const saved = { findById: RateLimit.findById, findOneAndUpdate: RateLimit.findOneAndUpdate };
  const stored = new Map();
  const later = value => new Promise(resolve => setTimeout(() => resolve(value()), 10));
  RateLimit.findById = id => ({ lean: () => later(() => stored.get(id) || null) });
  RateLimit.findOneAndUpdate = ({ _id }) => ({
    lean: () => later(() => {
      const entry = stored.get(_id) || { count: 0, resetAt: new Date(Date.now() + 60000) };
      stored.set(_id, { ...entry, count: entry.count + 1 });
      return stored.get(_id);
    })
  });
  initUserStore({ mongoConnected: true });
  try {
    const limiter = new RateLimiter({ name: 'burst', max: 3, windowMs: 60000 });
    const answers = await Promise.all(Array.from({ length: 20 }, () => limiter.take('k')));
    assert.equal(answers.filter(answer => !answer.limited).length, 3);
    const refused = answers.find(answer => answer.limited);
    assert.ok(refused.retryAfterSeconds > 0 && refused.retryAfterSeconds <= 60, String(refused.retryAfterSeconds));
  } finally {
    Object.assign(RateLimit, saved);
    initUserStore({ mongoConnected: false });
  }
});

test('a limit that counts every request asks and counts in one step', () => {
  const routes = ['auth', 'assistant', 'history'].map(name => read(`routes/${name}.js`)).join('\n');
  assert.doesNotMatch(routes, /(registerByIp|forgotByIp|forgotByEmail|resendByUser|perMinute|perDay|writesByUser)\.(check|hit)\(/);
});

test('with the limit in memory, take counts up to the limit and then refuses', async () => {
  const { initUserStore } = await import('../util/userStore.js');
  const { RateLimiter } = await import('../util/rateLimit.js');
  initUserStore({ mongoConnected: false });
  const limiter = new RateLimiter({ name: 'memory', max: 2, windowMs: 60000 });
  const answers = await Promise.all([1, 2, 3].map(() => limiter.take('k')));
  assert.deepEqual(answers.map(answer => answer.limited), [false, false, true]);
});

test('the database counts a burst exactly', needsMongo, async () => {
  const { default: mongoose } = await import('mongoose');
  if (mongoose.connection.readyState !== 1) await connectTestDatabase('vercel');
  const { initUserStore } = await import('../util/userStore.js');
  initUserStore({ mongoConnected: true });
  const { RateLimiter } = await import('../util/rateLimit.js');
  const limiter = new RateLimiter({ name: 'burst-real', max: 3, windowMs: 60000 });
  const answers = await Promise.all(Array.from({ length: 20 }, () => limiter.take('k')));
  assert.equal(answers.filter(answer => !answer.limited).length, 3);
});

test('two copies of the app count sign-in attempts together, without storing who it was', needsMongo, async () => {
  const { default: mongoose } = await import('mongoose');
  if (mongoose.connection.readyState !== 1) await connectTestDatabase('vercel');
  const { initUserStore } = await import('../util/userStore.js');
  initUserStore({ mongoConnected: true });
  const { RateLimiter } = await import('../util/rateLimit.js');
  const { default: RateLimit } = await import('../models/RateLimit.js');
  await RateLimit.init();
  const copyA = new RateLimiter({ name: 'shared-test', max: 3, windowMs: 60000 });
  const copyB = new RateLimiter({ name: 'shared-test', max: 3, windowMs: 60000 });
  const key = '203.0.113.7|mina@example.com';

  await Promise.all([copyA.hit(key), copyB.hit(key), copyA.hit(key)]);
  assert.equal((await copyB.check(key)).limited, true);
  assert.ok((await copyB.check(key)).retryAfterSeconds > 0);
  assert.equal((await copyA.check('someone else')).limited, false);
  const stored = JSON.stringify(await RateLimit.find().lean());
  assert.doesNotMatch(stored, /203\.0\.113\.7|mina@example\.com/);

  await copyA.reset(key);
  assert.equal((await copyB.check(key)).limited, false);
});

test('a limit ends when its time is up', needsMongo, async () => {
  const { RateLimiter } = await import('../util/rateLimit.js');
  const limiter = new RateLimiter({ name: 'short', max: 1, windowMs: 150 });
  await limiter.hit('k');
  assert.equal((await limiter.check('k')).limited, true);
  await new Promise(resolve => setTimeout(resolve, 200));
  assert.equal((await limiter.check('k')).limited, false);
  await limiter.hit('k');
  assert.equal((await limiter.check('k')).limited, true, 'a new window starts from one');
});

test('the daily AI budget is one total for every copy of the app', needsMongo, async () => {
  const budget = await import('../util/assistantBudget.js');
  process.env.ASSISTANT_DAILY_BUDGET_USD = '1';
  try {
    budget.resetBudget();
    await budget.recordSpend(0.7);
    budget.resetBudget(); // another copy, with nothing in its own memory
    await budget.refreshSpend();
    assert.ok(Math.abs(budget.spentToday() - 0.7) < 1e-9, String(budget.spentToday()));
    await budget.recordSpend(0.4);
    budget.resetBudget();
    await budget.refreshSpend();
    assert.equal(budget.budgetReached(), true);
  } finally {
    delete process.env.ASSISTANT_DAILY_BUDGET_USD;
  }
});
