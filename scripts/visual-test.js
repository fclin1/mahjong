'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright-core');
const { createPreviewServer } = require('./visual-preview');
const { listScenarioMeta } = require('../test/visual/scenarios');

const OUT_DIR = path.join(__dirname, '..', 'test-results', 'visual');
const VIEWPORTS = {
  desktop: { width: 1920, height: 1080 },
  mobile: { width: 390, height: 844 },
};

function parseArgs(argv) {
  const opts = {
    scenarioFilter: null,
    viewport: 'desktop',
    view: 'both',
    keyframes: false,
    video: false,
    headed: false,
  };
  for (const arg of argv) {
    if (arg.startsWith('--scenario=')) {
      opts.scenarioFilter = arg.slice('--scenario='.length).split(',').map((s) => s.trim()).filter(Boolean);
    } else if (arg.startsWith('--viewport=')) {
      opts.viewport = arg.slice('--viewport='.length).trim();
    } else if (arg.startsWith('--view=')) {
      opts.view = arg.slice('--view='.length).trim();
    } else if (arg === '--keyframes') {
      opts.keyframes = true;
    } else if (arg === '--video') {
      opts.video = true;
    } else if (arg === '--headed') {
      opts.headed = true;
    }
  }
  return opts;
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

function expectedSelectorFor(scenario, view) {
  if (scenario.kind === 'lobby') return '#lobby-view:not(.hidden)';
  if (scenario.kind === 'table') return '#table-view:not(.hidden)';
  if (scenario.kind === 'game-start') return '#game-start-overlay:not(.hidden)';
  if (scenario.kind === 'flower-draw') return '#flower-draw-overlay:not(.hidden)';
  if (scenario.kind === 'callout') return '.callout-pill';
  if (scenario.kind === 'round-end') {
    return view === 'modal' ? '#round-end-modal:not(.hidden)' : '#win-overlay:not(.hidden)';
  }
  return '#table-view:not(.hidden)';
}

function dialogBoundsSelectorFor(scenario, view) {
  if (scenario.kind === 'round-end' && view === 'modal') return '#round-end-modal .modal-card';
  if (scenario.kind === 'round-end' && view === 'overlay') return '#win-overlay .win-card';
  if (scenario.kind === 'game-start') return '#game-start-overlay .gs-stage';
  if (scenario.kind === 'flower-draw') return '#flower-draw-overlay .fd-stage';
  return null;
}

async function collectHealthChecks(page, { scenario, view, errors, failedRequests }) {
  const issues = [];

  if (errors.length > 0) {
    issues.push(`Console/page errors: ${errors.join(' | ')}`);
  }
  if (failedRequests.length > 0) {
    issues.push(`Failed HTTP requests: ${failedRequests.join(' | ')}`);
  }

  const domReport = await page.evaluate(
    ({ expectedSelector, boundsSelector, expectedTheme, isOverlay }) => {
      const target = document.querySelector(expectedSelector);
      const targetStyle = target ? getComputedStyle(target) : null;
      const targetOpacity = targetStyle ? parseFloat(targetStyle.opacity) : 0;
      const targetVisible = Boolean(
        target &&
        target.getBoundingClientRect().width > 0 &&
        target.getBoundingClientRect().height > 0 &&
        targetOpacity > 0.1
      );
      const overflowX = document.documentElement.scrollWidth - window.innerWidth;

      const brokenImgs = [];
      for (const img of document.querySelectorAll('img')) {
        const rect = img.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0 && (!img.complete || img.naturalWidth === 0)) {
          brokenImgs.push(img.getAttribute('src') || '<no-src>');
        }
      }

      let themeOk = true;
      let actualTheme = null;
      if (isOverlay && expectedTheme) {
        const ov = document.getElementById('win-overlay');
        if (ov) {
          actualTheme = ov.classList.contains('is-loser')
            ? 'loser'
            : ov.classList.contains('is-other')
              ? 'other'
              : 'gold';
          themeOk = actualTheme === expectedTheme;
        } else {
          themeOk = false;
        }
      }

      let boundsClipped = null;
      if (boundsSelector) {
        const el = document.querySelector(boundsSelector);
        if (el) {
          const r = el.getBoundingClientRect();
          if (r.left < -2 || r.top < -2 || r.right > window.innerWidth + 2 || r.bottom > window.innerHeight + 2) {
            boundsClipped = { left: Math.round(r.left), top: Math.round(r.top), right: Math.round(r.right), bottom: Math.round(r.bottom), vw: window.innerWidth, vh: window.innerHeight };
          }
        }
      }

      return { targetVisible, overflowX, brokenImgs, themeOk, actualTheme, boundsClipped };
    },
    {
      expectedSelector: expectedSelectorFor(scenario, view),
      boundsSelector: dialogBoundsSelectorFor(scenario, view),
      expectedTheme: scenario.expectedTheme,
      isOverlay: scenario.kind === 'round-end' && view === 'overlay',
    }
  );

  if (!domReport.targetVisible) {
    issues.push(`Expected element not visible: ${expectedSelectorFor(scenario, view)}`);
  }
  if (domReport.overflowX > 1) {
    issues.push(`Horizontal overflow detected: +${domReport.overflowX}px`);
  }
  if (domReport.brokenImgs.length > 0) {
    issues.push(`Broken images: ${domReport.brokenImgs.join(', ')}`);
  }
  if (!domReport.themeOk) {
    issues.push(`Unexpected #win-overlay theme: expected=${scenario.expectedTheme} actual=${domReport.actualTheme}`);
  }
  if (domReport.boundsClipped) {
    issues.push(`Dialog clipped outside viewport: ${JSON.stringify(domReport.boundsClipped)}`);
  }

  return issues;
}

async function waitForAssets(page) {
  await page.evaluate(async () => {
    if (document.fonts && document.fonts.ready) {
      await document.fonts.ready;
    }
    const pending = [];
    for (const img of document.querySelectorAll('img')) {
      if (!img.complete) {
        pending.push(
          new Promise((resolve) => {
            img.addEventListener('load', resolve, { once: true });
            img.addEventListener('error', resolve, { once: true });
          })
        );
      }
    }
    await Promise.all(pending);
  });
}

async function runScenario({ browser, baseUrl, scenario, view, vpName, vpSize, opts }) {
  const dir = path.join(OUT_DIR, vpName);
  fs.mkdirSync(dir, { recursive: true });
  const videoDir = path.join(OUT_DIR, 'videos');
  if (opts.video) fs.mkdirSync(videoDir, { recursive: true });

  const context = await browser.newContext({
    viewport: vpSize,
    deviceScaleFactor: 1,
    ...(opts.video ? { recordVideo: { dir: videoDir, size: vpSize } } : {}),
  });
  const page = await context.newPage();

  const errors = [];
  const failedRequests = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const locUrl = msg.location && msg.location() ? msg.location().url || '' : '';
      if (locUrl.endsWith('/favicon.ico')) return;
      errors.push(msg.text());
    }
  });
  page.on('response', (res) => {
    if (res.status() >= 400 && !res.url().includes('favicon.ico')) {
      failedRequests.push(`${res.status()} ${res.url()}`);
    }
  });

  const url = `${baseUrl}/?scenario=${encodeURIComponent(scenario.id)}&view=${encodeURIComponent(view)}&toolbar=0&manual=1`;
  const keyframeReport = [];
  let issues = [];
  const screenshots = [];

  try {
    // Hold UI auto-dismiss timers while capturing deterministic keyframe/settled screenshots
    const shouldHoldTimers = !opts.video && !(scenario.kind === 'round-end' && view === 'modal');
    if (shouldHoldTimers) {
      await page.addInitScript(() => {
        const origSetTimeout = window.setTimeout.bind(window);
        const origClearTimeout = window.clearTimeout.bind(window);
        let nextId = 900000;
        const held = new Map();
        window.__mjHeldTimers = held;
        window.setTimeout = function (fn, ms, ...args) {
          if (window.__mjHoldTimers && typeof ms === 'number' && ms >= 1000 && ms <= 4000) {
            const id = nextId++;
            held.set(id, { fn, ms, args });
            return id;
          }
          return origSetTimeout(fn, ms, ...args);
        };
        window.clearTimeout = function (id) {
          if (held.has(id)) {
            held.delete(id);
            return;
          }
          return origClearTimeout(id);
        };
      });
    }

    const wantsKeyframes =
      opts.keyframes &&
      Array.isArray(scenario.keyframeTimes) &&
      scenario.keyframeTimes.length > 0 &&
      !(scenario.kind === 'round-end' && view === 'modal');

    if (wantsKeyframes) {
      await page.goto(url, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => Boolean(window.__mjPreviewConnected));
      await page.evaluate(() => window.__mjPreviewConnected);
      await page.evaluate(() => { window.__mjHoldTimers = true; });

      await page.evaluate(
        ({ id, v }) => {
          window.__mjPreviewTrigger(id, v);
        },
        { id: scenario.id, v: view }
      );
      await page.waitForSelector(expectedSelectorFor(scenario, view), { state: 'visible', timeout: 5000 });
      await page.evaluate(() => {
        for (const anim of document.getAnimations({ subtree: true })) {
          anim.pause();
        }
      });
      await waitForAssets(page);

      // Run DOM health checks at settled peak frame (not t=0 where opacity can be 0).
      for (const t of scenario.keyframeTimes) {
        const animInfo = await page.evaluate(
          ({ timeMs, selector }) => {
            const active = [];
            for (const anim of document.getAnimations({ subtree: true })) {
              anim.pause();
              anim.currentTime = timeMs;
              const name = anim.animationName || (anim.effect && anim.effect.target ? anim.effect.target.className : 'anim');
              active.push(String(name));
            }
            const el = document.querySelector(selector);
            const cs = el ? getComputedStyle(el) : null;
            return {
              timeMs,
              animationCount: active.length,
              animations: [...new Set(active)].slice(0, 12),
              opacity: cs ? cs.opacity : null,
              transform: cs ? cs.transform : null,
            };
          },
          { timeMs: t, selector: expectedSelectorFor(scenario, view) }
        );
        keyframeReport.push(animInfo);
        const fileName = `${scenario.id}--${view}--t${String(t).padStart(4, '0')}ms.png`;
        const filePath = path.join(dir, fileName);
        await page.screenshot({ path: filePath, animations: 'allow' });
        screenshots.push(filePath);
      }

      // Check DOM health at the scenario's peak settled time.
      const peakMs = typeof scenario.settledTimeMs === 'number'
        ? scenario.settledTimeMs
        : scenario.keyframeTimes[Math.floor(scenario.keyframeTimes.length / 2)];
      await page.evaluate((ms) => {
        for (const anim of document.getAnimations({ subtree: true })) {
          anim.pause();
          anim.currentTime = ms;
        }
      }, peakMs);
      issues = await collectHealthChecks(page, { scenario, view, errors, failedRequests });
    } else if (opts.video && scenario.keyframeTimes && scenario.keyframeTimes.length > 0 && view === 'overlay') {
      await page.goto(url, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => Boolean(window.__mjPreviewConnected));
      await page.evaluate(() => window.__mjPreviewConnected);
      await page.evaluate(({ id, v }) => window.__mjPreviewTrigger(id, v), { id: scenario.id, v: view });
      await page.waitForSelector(expectedSelectorFor(scenario, view), { state: 'visible', timeout: 5000 });
      await waitForAssets(page);
      issues = await collectHealthChecks(page, { scenario, view, errors, failedRequests });
      await page.waitForTimeout(scenario.kind === 'round-end' ? 2800 : 2200);
      const fileName = `${scenario.id}--${view}.png`;
      const filePath = path.join(dir, fileName);
      await page.screenshot({ path: filePath });
      screenshots.push(filePath);
    } else {
      await page.goto(url, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => Boolean(window.__mjPreviewConnected));
      await page.evaluate(() => window.__mjPreviewConnected);
      if (shouldHoldTimers) {
        await page.evaluate(() => { window.__mjHoldTimers = true; });
      }
      await page.evaluate(({ id, v }) => window.__mjPreviewTrigger(id, v), { id: scenario.id, v: view });
      await page.waitForSelector(expectedSelectorFor(scenario, view), { state: 'visible', timeout: 5000 });
      await waitForAssets(page);

      // Pause animated overlays at their visible peak frame instead of faded-out endTime.
      if (scenario.kind !== 'lobby' && scenario.kind !== 'table' && !(scenario.kind === 'round-end' && view === 'modal')) {
        const settleMs = typeof scenario.settledTimeMs === 'number' ? scenario.settledTimeMs : 900;
        await page.evaluate((ms) => {
          for (const anim of document.getAnimations({ subtree: true })) {
            anim.pause();
            anim.currentTime = ms;
          }
        }, settleMs);
      }

      issues = await collectHealthChecks(page, { scenario, view, errors, failedRequests });
      const fileName = `${scenario.id}--${view}.png`;
      const filePath = path.join(dir, fileName);
      await page.screenshot({ path: filePath, animations: 'allow' });
      screenshots.push(filePath);
    }
  } finally {
    const videoObj = page.video();
    await context.close();
    if (videoObj && opts.video) {
      try {
        const rawVideoPath = await videoObj.path();
        const namedVideoPath = path.join(videoDir, `${vpName}--${scenario.id}--${view}.webm`);
        if (fs.existsSync(rawVideoPath)) {
          fs.renameSync(rawVideoPath, namedVideoPath);
        }
      } catch (_err) {
        // Ignore rename errors if video wasn't produced
      }
    }
  }

  return {
    scenario: scenario.id,
    view,
    viewport: vpName,
    ok: issues.length === 0,
    issues,
    screenshots: screenshots.map((p) => path.relative(path.join(__dirname, '..'), p)),
    keyframes: keyframeReport,
  };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const vpKeys =
    opts.viewport === 'all'
      ? ['desktop', 'mobile']
      : VIEWPORTS[opts.viewport]
        ? [opts.viewport]
        : ['desktop'];

  let scenarios = listScenarioMeta();
  if (opts.scenarioFilter && opts.scenarioFilter.length > 0) {
    scenarios = scenarios.filter((s) =>
      opts.scenarioFilter.some((f) => s.id === f || s.id.includes(f))
    );
  }
  if (scenarios.length === 0) {
    console.error('No matching visual scenarios.');
    process.exit(1);
  }

  const { server, shutdown } = createPreviewServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  const browser = await launchBrowser({ headed: opts.headed });
  const results = [];
  let failed = 0;

  try {
    for (const vpName of vpKeys) {
      const vpSize = VIEWPORTS[vpName];
      for (const scenario of scenarios) {
        const views =
          scenario.kind === 'round-end'
            ? opts.view === 'both'
              ? ['overlay', 'modal']
              : [opts.view]
            : ['overlay'];

        for (const view of views) {
          const res = await runScenario({ browser, baseUrl, scenario, view, vpName, vpSize, opts });
          results.push(res);
          const status = res.ok ? 'PASS' : 'FAIL';
          console.log(`[${status}] ${vpName} ${scenario.id} (${view})${res.keyframes.length ? ` [${res.keyframes.length} keyframes]` : ''}`);
          if (!res.ok) {
            failed += 1;
            for (const issue of res.issues) {
              console.log(`       - ${issue}`);
            }
          }
        }
      }
    }
  } finally {
    await browser.close();
    await shutdown();
  }

  const reportPath = path.join(OUT_DIR, 'report.json');
  fs.writeFileSync(reportPath, JSON.stringify({ generatedAt: new Date().toISOString(), opts, results }, null, 2));
  console.log(`\nVisual report: ${path.relative(path.join(__dirname, '..'), reportPath)}`);
  console.log(`Total: ${results.length}, Passed: ${results.length - failed}, Failed: ${failed}`);

  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
