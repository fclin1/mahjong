'use strict';

const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium } = require('playwright-core');
const { createServerApp } = require('../server');
const { buildRiggedDeck } = require('../test/visual/scenarios');

const OUT_DIR = path.join(__dirname, '..', 'test-results', 'e2e');
const DESKTOP_VIEWPORT = { width: 1920, height: 1080 };

function parseArgs(argv) {
  return {
    video: argv.includes('--video'),
    headed: argv.includes('--headed'),
  };
}

async function launchBrowser({ headed }) {
  const channels = ['chrome', 'msedge'];
  let lastErr = null;
  for (const channel of channels) {
    try {
      return await chromium.launch({ channel, headless: !headed });
    } catch (err) {
      lastErr = err;
    }
  }
  throw new Error(`Could not launch Chrome or Edge via playwright-core: ${lastErr && lastErr.message}`);
}

function attachMonitors(page, label, errors, failedRequests) {
  page.on('pageerror', (err) => errors.push(`[${label}] pageerror: ${err.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const locUrl = msg.location && msg.location() ? msg.location().url || '' : '';
      if (locUrl.endsWith('/favicon.ico')) return;
      errors.push(`[${label}] console.error: ${msg.text()}`);
    }
  });
  page.on('response', (res) => {
    if (res.status() >= 400 && !res.url().includes('favicon.ico')) {
      failedRequests.push(`[${label}] ${res.status()} ${res.url()}`);
    }
  });
}

async function assertNoOverflowAndBrokenImages(page, label) {
  const check = await page.evaluate(() => {
    const overflowX = document.documentElement.scrollWidth - window.innerWidth;
    const brokenImgs = [];
    for (const img of document.querySelectorAll('img')) {
      const r = img.getBoundingClientRect();
      if (r.width > 0 && r.height > 0 && (!img.complete || img.naturalWidth === 0)) {
        brokenImgs.push(img.getAttribute('src') || '<no-src>');
      }
    }
    return { overflowX, brokenImgs };
  });
  assert.ok(check.overflowX <= 1, `[${label}] Horizontal overflow: +${check.overflowX}px`);
  assert.deepEqual(check.brokenImgs, [], `[${label}] Broken images found`);
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const videoDir = path.join(OUT_DIR, 'videos');
  if (opts.video) fs.mkdirSync(videoDir, { recursive: true });

  // Deck 1: HK Discard Win (Seat 0 discards Red Dragon 31 -> Seat 1 wins, Seat 2 neutral, Bot 3 safe)
  const discardWinDeck = buildRiggedDeck({
    includeBonus: true,
    hands: [
      [31, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
      [27, 27, 27, 28, 28, 28, 29, 29, 29, 30, 30, 30, 31],
      [12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24],
      [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
    ],
    dealerDraw: 25,
  });

  // Deck 2: HK Self-Draw Win (dealer rotates to Seat 1 Bob after Round 1, so dealing starts at Bob:
  // hands[0] is dealt to dealer Bob, hands[1] to Carol, hands[2] to Bot 4, hands[3] to Alice).
  const selfDrawDeck = buildRiggedDeck({
    includeBonus: true,
    hands: [
      [27, 27, 27, 28, 28, 28, 29, 29, 29, 30, 30, 30, 31],
      [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
      [13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25],
      [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
    ],
    dealerDraw: 31,
  });

  const deckQueue = [discardWinDeck, selfDrawDeck];
  const { server, shutdown } = createServerApp({
    engineOptions: {
      randInt: (min) => min, // initial dealer = Seat 0
      deckFactory: () => {
        const next = deckQueue.shift();
        if (!next) throw new Error('Ran out of rigged E2E decks');
        return next;
      },
      // Compress short bot delays (800-1500ms) while preserving the 15s claim timeout.
      setTimeout: (fn, ms) => setTimeout(fn, ms <= 2000 ? 40 : ms),
    },
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  const browser = await launchBrowser({ headed: opts.headed });
  const errors = [];
  const failedRequests = [];

  const ctxOpts = () => ({
    viewport: DESKTOP_VIEWPORT,
    deviceScaleFactor: 1,
    ...(opts.video ? { recordVideo: { dir: videoDir, size: DESKTOP_VIEWPORT } } : {}),
  });

  const ctxAlice = await browser.newContext(ctxOpts());
  const ctxBob = await browser.newContext(ctxOpts());
  const ctxCarol = await browser.newContext(ctxOpts());

  const alice = await ctxAlice.newPage();
  const bob = await ctxBob.newPage();
  const carol = await ctxCarol.newPage();

  attachMonitors(alice, 'Alice', errors, failedRequests);
  attachMonitors(bob, 'Bob', errors, failedRequests);
  attachMonitors(carol, 'Carol', errors, failedRequests);

  try {
    console.log('1. Opening 3 player sessions at 1920x1080...');
    await Promise.all([
      alice.goto(baseUrl, { waitUntil: 'domcontentloaded' }),
      bob.goto(baseUrl, { waitUntil: 'domcontentloaded' }),
      carol.goto(baseUrl, { waitUntil: 'domcontentloaded' }),
    ]);

    // Alice creates room (Seat 0) and switches to HK Old Style
    await alice.fill('#display-name-input', 'Alice');
    await alice.click('#create-room-btn');
    await alice.waitForSelector('#lobby-room-code');
    const roomCode = (await alice.textContent('#lobby-room-code')).trim();
    assert.match(roomCode, /^[A-Z0-9]{5}$/, `Unexpected room code: ${roomCode}`);
    await alice.click('#variant-hk-btn');

    // Bob (Seat 1) and Carol (Seat 2) join the same real room
    await bob.fill('#display-name-input', 'Bob');
    await bob.fill('#room-code-input', roomCode);
    await bob.click('#join-room-btn');
    await bob.waitForSelector('#lobby-room-code');

    await carol.fill('#display-name-input', 'Carol');
    await carol.fill('#room-code-input', roomCode);
    await carol.click('#join-room-btn');
    await carol.waitForSelector('#lobby-room-code');

    // Alice fills Seat 3 with an AI bot and starts the game
    await alice.getByRole('button', { name: 'Add AI Bot' }).first().click();
    await alice.waitForFunction(() => !document.getElementById('start-game-btn').disabled);
    await alice.screenshot({ path: path.join(OUT_DIR, '01-lobby-hk.png') });
    await assertNoOverflowAndBrokenImages(alice, 'Lobby');

    console.log('2. Starting live HK round...');
    await alice.click('#start-game-btn');
    await Promise.all([
      alice.waitForSelector('#table-view:not(.hidden)'),
      bob.waitForSelector('#table-view:not(.hidden)'),
      carol.waitForSelector('#table-view:not(.hidden)'),
    ]);
    await alice.waitForSelector('#game-start-overlay:not(.hidden)');
    await alice.screenshot({ path: path.join(OUT_DIR, '02-game-start-overlay.png') });

    // Wait for game start overlay to finish naturally
    await alice.waitForSelector('#game-start-overlay.hidden', { state: 'attached', timeout: 5000 });
    await assertNoOverflowAndBrokenImages(alice, 'Table-Start');
    await alice.screenshot({ path: path.join(OUT_DIR, '03-alice-table.png') });

    console.log('3. Alice discards Red Dragon (index 31) -> Bob claims Win...');
    const redDragon = alice.locator('#my-hand [data-index="31"]').first();
    await redDragon.click(); // select
    await redDragon.click(); // discard

    await bob.waitForFunction(() => !document.getElementById('btn-win').disabled, undefined, { timeout: 5000 });
    await bob.screenshot({ path: path.join(OUT_DIR, '04-bob-claim-window.png') });

    await bob.click('#btn-win');

    // Verify all 3 real players see their distinct themed #win-overlay simultaneously
    await Promise.all([
      alice.waitForSelector('#win-overlay:not(.hidden)'),
      bob.waitForSelector('#win-overlay:not(.hidden)'),
      carol.waitForSelector('#win-overlay:not(.hidden)'),
    ]);

    const themes = await Promise.all([
      alice.evaluate(() => document.getElementById('win-overlay').className),
      bob.evaluate(() => document.getElementById('win-overlay').className),
      carol.evaluate(() => document.getElementById('win-overlay').className),
    ]);
    assert.ok(themes[0].includes('is-loser'), `Expected Alice (discarder) to see is-loser, got: ${themes[0]}`);
    assert.ok(!themes[1].includes('is-loser') && !themes[1].includes('is-other'), `Expected Bob (winner) gold theme, got: ${themes[1]}`);
    assert.ok(themes[2].includes('is-other'), `Expected Carol (bystander) is-other theme, got: ${themes[2]}`);

    await Promise.all([
      alice.screenshot({ path: path.join(OUT_DIR, '05a-overlay-alice-loser.png') }),
      bob.screenshot({ path: path.join(OUT_DIR, '05b-overlay-bob-winner.png') }),
      carol.screenshot({ path: path.join(OUT_DIR, '05c-overlay-carol-other.png') }),
    ]);

    // Click to skip overlay if still visible (may already have auto-dismissed after 2.4s)
    await Promise.all(
      [alice, bob, carol].map(async (p) => {
        const ov = p.locator('#win-overlay:not(.hidden)');
        if (await ov.isVisible()) {
          await ov.click().catch(() => {});
        }
      })
    );
    await Promise.all([
      alice.waitForSelector('#round-end-modal:not(.hidden)'),
      bob.waitForSelector('#round-end-modal:not(.hidden)'),
      carol.waitForSelector('#round-end-modal:not(.hidden)'),
    ]);

    await assertNoOverflowAndBrokenImages(alice, 'RoundEnd-Alice');
    await assertNoOverflowAndBrokenImages(bob, 'RoundEnd-Bob');
    await assertNoOverflowAndBrokenImages(carol, 'RoundEnd-Carol');

    await Promise.all([
      alice.screenshot({ path: path.join(OUT_DIR, '06a-modal-alice-loser.png') }),
      bob.screenshot({ path: path.join(OUT_DIR, '06b-modal-bob-winner.png') }),
    ]);

    console.log('4. Play Again -> verifying live Round 2 self-draw win...');
    await alice.click('#play-again-btn');
    await bob.waitForSelector('#round-end-modal.hidden', { state: 'attached', timeout: 5000 });
    await bob.waitForFunction(() => !document.getElementById('btn-win').disabled, undefined, { timeout: 5000 });
    await bob.screenshot({ path: path.join(OUT_DIR, '07-bob-self-draw-ready.png') });
    await bob.click('#btn-win');

    await Promise.all([
      alice.waitForSelector('#win-overlay:not(.hidden)'),
      bob.waitForSelector('#win-overlay:not(.hidden)'),
    ]);
    const aliceR2Class = await alice.evaluate(() => document.getElementById('win-overlay').className);
    assert.ok(aliceR2Class.includes('is-loser'), `Expected Alice (self-draw payer) is-loser, got: ${aliceR2Class}`);
    await Promise.all(
      [alice, bob].map(async (p) => {
        const ov = p.locator('#win-overlay:not(.hidden)');
        if (await ov.isVisible()) {
          await ov.click().catch(() => {});
        }
      })
    );
    await Promise.all([
      alice.waitForSelector('#round-end-modal:not(.hidden)'),
      bob.waitForSelector('#round-end-modal:not(.hidden)'),
    ]);
    await bob.screenshot({ path: path.join(OUT_DIR, '08-bob-self-draw-modal.png') });

    assert.deepEqual(errors, [], `Console/page errors: ${errors.join('\n')}`);
    assert.deepEqual(failedRequests, [], `Failed HTTP requests: ${failedRequests.join('\n')}`);
    console.log(`\nE2E PASSED! Screenshots saved to ${path.relative(path.join(__dirname, '..'), OUT_DIR)}`);
  } finally {
    await Promise.all([ctxAlice.close(), ctxBob.close(), ctxCarol.close()]);
    await browser.close();
    await shutdown();
  }
}

main().catch((err) => {
  console.error('\nE2E FAILED:', err);
  process.exit(1);
});
