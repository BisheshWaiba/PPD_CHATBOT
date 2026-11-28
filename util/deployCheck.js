// The checks behind `npm run check:deploy -- https://your-site`: does the site that is online behave
// as the app does? A host that serves files itself can lose the security headers, publish files it
// should not, or fail to send requests to the app, and the pages would still look fine.
//
// It only reads. Nobody is signed in and nothing is created: the one POST is an empty sign-in, which
// is refused before anything is counted.

const result = (ok, title, detail = '') => ({ ok, title, detail });

// Files of the project that must never be downloadable
const PRIVATE = ['/.env', '/server.js', '/package.json', '/vercel.json', '/data/users.json', '/data/history.json', '/api/index.js'];

function missingHeaders(headers) {
  const wanted = [
    ['content-security-policy', value => value.includes("script-src 'self'") && value.includes("frame-ancestors 'none'")],
    ['x-content-type-options', value => value === 'nosniff'],
    ['x-frame-options', value => value === 'DENY'],
    ['referrer-policy', value => value.length > 0],
    ['strict-transport-security', value => /max-age=\d+/.test(value)]
  ];
  return wanted.filter(([name, good]) => !good(headers.get(name) || '')).map(([name]) => name);
}

export async function checkDeployment(address, fetchImpl = fetch) {
  const site = new URL(address).origin;
  const get = (path, options = {}) => fetchImpl(site + path, { redirect: 'manual', signal: AbortSignal.timeout(20000), ...options });
  const type = response => response.headers.get('content-type') || '';
  const json = response => response.json().catch(() => null);
  const out = [];

  let health;
  try {
    health = await get('/healthz');
  } catch (error) {
    return [result(false, `Could not reach ${site}`, error.cause?.code || error.name)];
  }
  const healthy = health.status === 200 && (await json(health))?.status === 'ok';
  out.push(healthy
    ? result(true, 'The app is running and its database is connected')
    : result(false, `The app or its database is not ready (/healthz answered ${health.status})`, 'Check MONGO_URI and JWT_SECRET on the host, that the database allows connections from it, and the host\'s logs.'));

  for (const page of ['/', '/login.html', '/chat']) {
    const response = await get(page);
    const isPage = response.status === 200 && type(response).includes('text/html');
    out.push(result(isPage, isPage ? `${page} loads` : `${page} does not load (${response.status})`));
    const missing = missingHeaders(response.headers);
    out.push(missing.length
      ? result(false, `${page} is missing security headers`, `Missing or wrong: ${missing.join(', ')}. See "headers" in vercel.json, and check that NODE_ENV is production.`)
      : result(true, `${page} has its security headers`));
  }

  const features = await get('/api/v1/auth/features');
  const data = features.status === 200 ? (await json(features))?.data : null;
  out.push(typeof data?.email === 'boolean'
    ? result(true, `The API answers (email is ${data.email ? 'on' : 'off: password reset and email confirmation are not offered'})`)
    : result(false, `The API does not answer as expected (${features.status})`, 'Requests to /api/... must reach the app with their path unchanged.'));

  const signIn = await get('/api/v1/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  out.push(signIn.status === 400
    ? result(true, 'Sign-in is ready (an empty sign-in is refused)')
    : result(false, `Sign-in is not ready (an empty sign-in answered ${signIn.status}, not 400)`, signIn.status === 503 ? 'The database is not connected.' : ''));

  const unknownApi = await get('/api/nothing-here');
  const apiSaysNo = unknownApi.status === 404 && type(unknownApi).includes('json');
  out.push(result(apiSaysNo, apiSaysNo ? 'An unknown API address says so' : `An unknown API address answered ${unknownApi.status}, not a 404 from the app`));

  const unknownPage = await get('/no-such-page');
  const pageSaysNo = unknownPage.status === 404;
  out.push(result(pageSaysNo, pageSaysNo ? 'An unknown page says "not found"' : `An unknown page answered ${unknownPage.status}, not 404`));

  for (const path of PRIVATE) {
    const response = await get(path);
    const hidden = response.status === 404;
    out.push(result(hidden, hidden ? `${path} cannot be downloaded` : `${path} answered ${response.status}: it must not be reachable`));
  }

  if (site.startsWith('https://')) {
    const plain = await fetchImpl(`${site.replace('https:', 'http:')}/login.html`, { redirect: 'manual', signal: AbortSignal.timeout(20000) }).catch(() => null);
    const sentOn = !plain || ([301, 308].includes(plain.status) && String(plain.headers.get('location')).startsWith('https://'));
    out.push(result(sentOn, sentOn ? 'Plain http is sent on to https' : `Plain http is not sent on to https (answered ${plain.status})`));
  }

  return out;
}
