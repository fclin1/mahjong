'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { createServerApp } = require('../server');

test('HTTP server serves public/ only and exposes /healthz', async (t) => {
  const { server, shutdown } = createServerApp({ sweepIntervalMs: 60_000 });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  t.after(async () => {
    server.closeAllConnections?.();
    await shutdown();
  });

  const healthRes = await httpRequestNoKeepAlive(`${baseUrl}/healthz`);
  assert.equal(healthRes.status, 200);
  assert.deepEqual(JSON.parse(healthRes.text), { ok: true });

  for (const blockedPath of [
    '/server.js',
    '/game/rules.js',
    '/game/hkScoring.js',
    '/docs/specs/SPEC.md',
    '/docs/tasks/todo.md',
    '/package.json',
    '/%2e%2e/server.js',
    '/..%2fserver.js',
    '/.env',
    '/.git/HEAD',
  ]) {
    const res = await httpRequestNoKeepAlive(`${baseUrl}${blockedPath}`);
    assert.equal(res.status, 404, `expected 404 for ${blockedPath}`);
  }

  // GET / serves public/index.html and static assets resolve cleanly under css/, js/, and assets/
  const rootRes = await httpRequestNoKeepAlive(`${baseUrl}/`);
  assert.equal(rootRes.status, 200);

  for (const assetPath of [
    '/css/style.css',
    '/js/tiles.js',
    '/js/audio.js',
    '/js/game.js',
    '/assets/tabletop.webp',
    '/assets/tiles/0.webp',
    '/assets/tiles/41.webp',
    '/assets/tiles/back.webp',
  ]) {
    const res = await httpRequestNoKeepAlive(`${baseUrl}${assetPath}`);
    assert.equal(res.status, 200, `expected 200 for ${assetPath}`);
  }

  // Read-only HK scoring guide endpoint matches hkScoring single source of truth
  const guideRes = await httpRequestNoKeepAlive(`${baseUrl}/api/guide/hk-old-style`);
  assert.equal(guideRes.status, 200);
  const guideBody = JSON.parse(guideRes.text);
  assert.equal(guideBody.startingPoints, 500);
  assert.ok(Array.isArray(guideBody.payoutTable));
  assert.equal(guideBody.payoutTable.length, 14);
  assert.deepEqual(guideBody.minFanOptions, [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(guideBody.maxFanOptions, [8, 10, 13]);
  assert.ok(guideBody.guide && Array.isArray(guideBody.guide.limitHands));
  assert.ok(Array.isArray(guideBody.guide.patterns));
  assert.ok(Array.isArray(guideBody.guide.flowers));

  // Read-only Fuzhou scoring guide endpoint matches fuzhouScoring single source of truth
  const fzGuideRes = await httpRequestNoKeepAlive(`${baseUrl}/api/guide/fuzhou`);
  assert.equal(fzGuideRes.status, 200);
  const fzGuideBody = JSON.parse(fzGuideRes.text);
  assert.equal(fzGuideBody.startingPoints, 500);
  assert.equal(fzGuideBody.basePoints, 3);
  assert.equal(fzGuideBody.baseReservedWall, 18);
  assert.ok(fzGuideBody.guide && Array.isArray(fzGuideBody.guide.winTiers));
  assert.ok(Array.isArray(fzGuideBody.guide.bonuses));
  assert.ok(Array.isArray(fzGuideBody.guide.notes));
});

function httpRequestNoKeepAlive(url, { method = 'GET', headers = {}, body = null, timeoutMs = 3000 } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      url,
      { method, agent: false, headers: { connection: 'close', ...headers }, timeout: timeoutMs },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          const out = {
            status: res.statusCode,
            text: Buffer.concat(chunks).toString('utf8'),
          };
          req.destroy();
          resolve(out);
        });
      }
    );
    req.on('timeout', () => {
      req.destroy(new Error(`Request timeout: ${method} ${url}`));
    });
    req.on('error', reject);
    if (body !== null) req.write(body);
    req.end();
  });
}

/**
 * Minimal Engine.IO v4 HTTP long-polling client helper (zero external packages).
 */
async function createPollingClient(baseUrl) {
  const openRes = await httpRequestNoKeepAlive(`${baseUrl}/socket.io/?EIO=4&transport=polling`);
  assert.equal(openRes.status, 200);
  const openText = openRes.text;
  assert.equal(openText[0], '0');
  const { sid } = JSON.parse(openText.slice(1));

  const postPacket = async (body) => {
    const res = await httpRequestNoKeepAlive(
      `${baseUrl}/socket.io/?EIO=4&transport=polling&sid=${encodeURIComponent(sid)}`,
      {
        method: 'POST',
        headers: {
          'content-type': 'text/plain;charset=UTF-8',
          'content-length': Buffer.byteLength(body),
        },
        body,
      }
    );
    assert.equal(res.status, 200);
  };

  const pollPackets = async () => {
    const res = await httpRequestNoKeepAlive(
      `${baseUrl}/socket.io/?EIO=4&transport=polling&sid=${encodeURIComponent(sid)}`
    );
    assert.equal(res.status, 200);
    const text = res.text;
    if (!text) return [];
    return text.split('\x1e').filter(Boolean);
  };

  await postPacket('40');
  const connectPackets = await pollPackets();
  assert.ok(connectPackets.some((p) => p.startsWith('40')), `expected namespace connect, got ${connectPackets}`);

  let nextAckId = 1;
  const events = [];
  const acks = new Map();

  const ingest = (packets) => {
    for (const pkt of packets) {
      if (pkt.startsWith('43')) {
        const m = pkt.match(/^43(\d+)([\s\S]*)$/);
        if (m) acks.set(Number(m[1]), JSON.parse(m[2])[0]);
      } else if (pkt.startsWith('42')) {
        const parsed = JSON.parse(pkt.slice(2));
        events.push({ name: parsed[0], data: parsed[1] });
      }
    }
  };

  const emitAck = async (name, payload) => {
    const id = nextAckId++;
    await postPacket(`42${id}${JSON.stringify([name, payload])}`);
    for (let attempt = 0; attempt < 8 && !acks.has(id); attempt += 1) {
      ingest(await pollPackets());
    }
    assert.equal(acks.has(id), true, `missing ack for ${name}`);
    return acks.get(id);
  };

  const waitForEvent = async (predicate, maxAttempts = 8) => {
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      for (let i = events.length - 1; i >= 0; i -= 1) {
        if (predicate(events[i])) return events[i];
      }
      ingest(await pollPackets());
    }
    for (let i = events.length - 1; i >= 0; i -= 1) {
      if (predicate(events[i])) return events[i];
    }
    return null;
  };

  const close = async () => {
    try {
      await postPacket('41');
    } catch {
      // Socket may already be disconnected by server (e.g. superseded).
    }
    try {
      await postPacket('1');
    } catch {
      // Engine.IO session may already be closed.
    }
  };

  return { sid, events, emitAck, waitForEvent, close };
}

test('Socket.IO polling smoke test validates malformed payloads, enforces filtered room:state, and emits room:superseded', async (t) => {
  const { server, shutdown } = createServerApp({ sweepIntervalMs: 60_000 });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  const c1 = await createPollingClient(baseUrl);
  const c2 = await createPollingClient(baseUrl);
  const c1Dup = await createPollingClient(baseUrl);

  t.after(async () => {
    await c1.close();
    await c2.close();
    await c1Dup.close();
    server.closeAllConnections?.();
    await shutdown();
  });

  // Malformed payloads return clean error acks without crashing server
  assert.equal((await c1.emitAck('room:create', null)).code, 'INVALID_INPUT');
  assert.equal((await c1.emitAck('room:setConfig', { variant: 123 })).code, 'INVALID_CONFIG');
  assert.equal((await c1.emitAck('room:addBot', { seat: 4 })).code, 'INVALID_SEAT');
  assert.equal((await c1.emitAck('game:discard', { actionSeq: -1, tileId: 0 })).code, 'INVALID_INPUT');
  assert.equal((await c1.emitAck('game:discard', { actionSeq: 0, tileId: 136 })).code, 'INVALID_INPUT');
  assert.equal((await c1.emitAck('game:action', { actionSeq: 0, type: 'win', tileIds: [1, 2, 3, 4, 5] })).code, 'INVALID_INPUT');
  assert.equal((await c1.emitAck('game:action', { actionSeq: 0, type: 'win', tileIndex: 34 })).code, 'INVALID_INPUT');

  // Create HK room, join player 2, add 2 bots, start
  const created = await c1.emitAck('room:create', { displayName: 'Alice' });
  assert.equal(created.ok, true);
  const cfg = await c1.emitAck('room:setConfig', { variant: 'hk-old-style', minFan: 3, maxFan: 10 });
  assert.equal(cfg.ok, true);
  const joined = await c2.emitAck('room:join', { roomCode: created.roomCode, displayName: 'Bob' });
  assert.equal(joined.ok, true);
  assert.equal(joined.seat, 1);
  assert.equal((await c1.emitAck('room:addBot', { seat: 2 })).ok, true);
  assert.equal((await c1.emitAck('room:addBot', { seat: 3 })).ok, true);
  assert.equal((await c1.emitAck('room:start', {})).ok, true);

  const s1Evt = await c1.waitForEvent((e) => e.name === 'room:state' && e.data.phase === 'AWAIT_DISCARD');
  const s2Evt = await c2.waitForEvent((e) => e.name === 'room:state' && e.data.phase === 'AWAIT_DISCARD');
  assert.ok(s1Evt && s2Evt);
  const s1 = s1Evt.data;
  const s2 = s2Evt.data;
  assert.equal(s1.config.variant, 'hk-old-style');
  assert.equal(s1.hand.length, 14);
  assert.equal(s2.hand.length, 13);
  const s1Ids = new Set(s1.hand.map((t) => t.id));
  assert.equal(s2.hand.some((t) => s1Ids.has(t.id)), false);
  for (const seat of s2.seats) {
    assert.equal('hand' in seat, false);
    assert.equal('drawnTileId' in seat, false);
    assert.equal('availableActions' in seat, false);
    assert.equal('hkLiveFan' in seat, false);
  }

  // Reconnect Alice in duplicate tab -> old tab receives room:superseded while seat stays connected
  const rejoin = await c1Dup.emitAck('room:join', {
    roomCode: created.roomCode,
    playerToken: created.playerToken,
  });
  assert.equal(rejoin.ok, true);
  assert.equal(rejoin.reconnected, true);
  const dupEvt = await c1Dup.waitForEvent((e) => e.name === 'room:state' && e.data.phase === 'AWAIT_DISCARD');
  assert.ok(dupEvt);
  assert.equal(dupEvt.data.seats[0].connected, true);
  assert.equal(dupEvt.data.isHost, true);
  // Check old tab got room:superseded and drain Engine.IO's buffered close packet (just like a real client)
  const supersededEvt = await c1.waitForEvent((e) => e.name === 'room:superseded');
  assert.ok(supersededEvt);
  // Drain one final poll so Polling.doClose flushes cleanly instead of waiting 30s closeTimeout.
  try {
    await httpRequestNoKeepAlive(
      `${baseUrl}/socket.io/?EIO=4&transport=polling&sid=${encodeURIComponent(c1.sid)}`,
      { timeoutMs: 500 }
    );
  } catch {
    // Session may already be closed.
  }
});
