'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const path = require('node:path');

// PUBLIC_URL is read at startup, so each case renders the page in its own process.
function landing(env) {
  const code = `
    const { Store } = require('./src/store');
    const { createHandler } = require('./src/http');
    const req = { url: '/', headers: { host: 'short-name', 'x-forwarded-proto': 'https' } };
    createHandler(new Store())(req, { setHeader() {}, end: (html) => process.stdout.write(html) });`;
  return execFileSync(process.execPath, ['-e', code], {
    cwd: path.join(__dirname, '..'),
    encoding: 'utf8',
    env: { ...process.env, PUBLIC_URL: '', ...env },
  });
}

test('install link uses the request host', () => {
  assert.match(landing({}), /href="stremio:\/\/short-name\/manifest\.json"/);
});

test('PUBLIC_URL overrides the host a proxy passes on', () => {
  const html = landing({ PUBLIC_URL: 'https://addon.example.com/' });
  assert.match(html, /href="stremio:\/\/addon\.example\.com\/manifest\.json"/);
  assert.doesNotMatch(html, /short-name/);
});

test('the install page is never cached, so deploys show at once', () => {
  const { Store } = require('../src/store');
  const { createHandler } = require('../src/http');
  const headers = {};
  const res = { setHeader: (name, value) => { headers[name.toLowerCase()] = value; }, end() {} };
  createHandler(new Store())({ url: '/', headers: { host: 'x' } }, res);
  assert.equal(headers['cache-control'], 'no-store');
  assert.equal(headers['cdn-cache-control'], undefined);
});

test('the manifest is never cached either', async () => {
  const http = require('node:http');
  const { Store } = require('../src/store');
  const { createHandler } = require('../src/http');
  const server = http.createServer(createHandler(new Store()));
  await new Promise((r) => server.listen(0, r));
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/manifest.json`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.equal(res.headers.get('cdn-cache-control'), null);
    assert.equal((await res.json()).id, 'community.icc.ftp');
  } finally {
    server.close();
  }
});
