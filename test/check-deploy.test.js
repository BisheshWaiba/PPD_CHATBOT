// The check of a deployed site (npm run check:deploy). Run with: npm test
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mom-deploy-test-'));
process.env.AUTH_DATA_DIR = dataDir;
process.env.JWT_SECRET = 'test-secret-'.padEnd(48, 'x');
process.env.AUTH_STORE = 'file';
process.env.NODE_ENV = 'production';

const { checkDeployment } = await import('../util/deployCheck.js');
const { createApp } = await import('../app.js');
const { initUserStore } = await import('../util/userStore.js');
after(() => fs.rmSync(dataDir, { recursive: true, force: true }));

async function serve(handler) {
  const server = http.createServer(handler).listen(0);
  await new Promise(resolve => server.once('listening', resolve));
  return { base: `http://127.0.0.1:${server.address().port}`, close: () => new Promise(resolve => server.close(resolve)) };
}
const failures = results => results.filter(item => !item.ok).map(item => item.title);

test('the app itself, running as in production, passes every check', async () => {
  initUserStore({ mongoConnected: false });
  const server = await serve(createApp());
  try {
    const results = await checkDeployment(server.base);
    assert.deepEqual(failures(results), []);
    assert.ok(results.length >= 10);
  } finally {
    await server.close();
  }
});

test('a site with no security headers, no database and its files on show fails', async () => {
  const server = await serve((req, res) => {
    res.statusCode = req.url === '/healthz' ? 503 : 200;
    res.setHeader('Content-Type', 'text/html');
    res.end('<html></html>');
  });
  try {
    const failed = failures(await checkDeployment(server.base)).join('\n');
    for (const expected of [/security headers/i, /database/i, /\/server\.js/, /\/\.env/, /unknown page/i, /sign-in/i]) {
      assert.match(failed, expected);
    }
  } finally {
    await server.close();
  }
});

test('an https site that also answers over plain http fails', async () => {
  const asked = [];
  const fakeFetch = async url => { asked.push(url); return new Response('', { status: 200 }); };
  const results = await checkDeployment('https://sutkeri.example.com/', fakeFetch);
  assert.ok(asked.includes('http://sutkeri.example.com/login.html'));
  assert.ok(failures(results).some(title => /plain http/i.test(title)));
});

test('an address that cannot be reached is reported, not a crash', async () => {
  const server = await serve(() => {});
  await server.close();
  const results = await checkDeployment(server.base);
  assert.equal(results.length, 1);
  assert.equal(results[0].ok, false);
  assert.match(results[0].title, /reach/i);
});
