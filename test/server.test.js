'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createServerApp } = require('../server');

test('HTTP server serves public/ only and exposes /healthz', async (t) => {
  const { server, shutdown } = createServerApp({ sweepIntervalMs: 60_000 });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  t.after(async () => {
    await shutdown();
  });

  const healthRes = await fetch(`${baseUrl}/healthz`);
  assert.equal(healthRes.status, 200);
  assert.deepEqual(await healthRes.json(), { ok: true });

  const serverJsRes = await fetch(`${baseUrl}/server.js`);
  assert.equal(serverJsRes.status, 404);

  const rulesRes = await fetch(`${baseUrl}/game/rules.js`);
  assert.equal(rulesRes.status, 404);

  const specRes = await fetch(`${baseUrl}/SPEC.md`);
  assert.equal(specRes.status, 404);

  const todoRes = await fetch(`${baseUrl}/tasks/todo.md`);
  assert.equal(todoRes.status, 404);

  const pkgRes = await fetch(`${baseUrl}/package.json`);
  assert.equal(pkgRes.status, 404);

  // GET / serves public/index.html (200 once frontend creates it, never a directory listing or 500)
  const rootRes = await fetch(`${baseUrl}/`);
  assert.equal(rootRes.status, 200);
});
