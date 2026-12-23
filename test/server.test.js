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

  const specRes = await fetch(`${baseUrl}/docs/specs/SPEC.md`);
  assert.equal(specRes.status, 404);

  const todoRes = await fetch(`${baseUrl}/docs/tasks/todo.md`);
  assert.equal(todoRes.status, 404);

  const pkgRes = await fetch(`${baseUrl}/package.json`);
  assert.equal(pkgRes.status, 404);

  // GET / serves public/index.html and static assets resolve cleanly under css/, js/, and assets/
  const rootRes = await fetch(`${baseUrl}/`);
  assert.equal(rootRes.status, 200);

  for (const assetPath of [
    '/css/style.css',
    '/js/tiles.js',
    '/js/audio.js',
    '/js/game.js',
    '/assets/tabletop.webp',
    '/assets/tiles/0.webp',
    '/assets/tiles/back.webp',
  ]) {
    const res = await fetch(`${baseUrl}${assetPath}`);
    assert.equal(res.status, 200, `expected 200 for ${assetPath}`);
  }

  // Read-only HK scoring guide endpoint matches hkScoring single source of truth
  const guideRes = await fetch(`${baseUrl}/api/guide/hk-old-style`);
  assert.equal(guideRes.status, 200);
  const guideBody = await guideRes.json();
  assert.equal(guideBody.startingPoints, 500);
  assert.ok(Array.isArray(guideBody.payoutTable));
  assert.equal(guideBody.payoutTable.length, 14);
  assert.deepEqual(guideBody.minFanOptions, [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(guideBody.maxFanOptions, [8, 10, 13]);
  assert.ok(guideBody.guide && Array.isArray(guideBody.guide.limitHands));
  assert.ok(Array.isArray(guideBody.guide.patterns));
  assert.ok(Array.isArray(guideBody.guide.flowers));
});
