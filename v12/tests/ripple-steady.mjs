// The jing circle must never jump while nothing is entered. Run against `PROD_SIM=1 npm run dev`
// (CDN-cached answers, slow Blob reads, network delay, server clock 2.5 s ahead), with other
// screens keeping the cache warm. v12 1.4.0 jumped here; 1.4.1 must not.
import assert from 'node:assert/strict'; import os from 'node:os'; import { pathToFileURL } from 'node:url';
const { chromium } = await import('playwright').catch(() => import(pathToFileURL(process.env.PLAYWRIGHT_MODULE || `${os.homedir()}/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs`)));
const base = process.env.TEST_URL || 'http://127.0.0.1:5173', seconds = Number(process.env.SECONDS_TO_WATCH || 90);
await fetch(base + '/api/traces', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: base }, body: JSON.stringify({ id: crypto.randomUUID(), settings: { meter: 6, rhythm: '3 4 3 2', startRight: true } }) });
const others = setInterval(() => fetch(base + '/api/traces').catch(() => {}), 900); // other screens polling
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-webgl', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage({ viewport: { width: 320, height: 240 } });
  await page.goto(base); await page.waitForFunction(() => window.rhythmic?.frame >= 3, null, { timeout: 60000 });
  const result = await page.evaluate(async ms => {
    const jumps = [], offsets = new Set(); let prev = null; const end = performance.now() + ms;
    await new Promise(done => { const step = () => { const t = rhythmic.now(), d = rhythmic.shared.display(t), s = { epoch: d.epoch, id: d.revision, cp: d.cyclePhase(t) };
      offsets.add(Math.round(rhythmic.shared.clockOffset));
      if (prev && s.id === prev.id && Math.abs(s.epoch - prev.epoch) > 1e-6) jumps.push({ by: s.epoch - prev.epoch, from: prev.cp, to: s.cp });
      prev = s; if (performance.now() < end) setTimeout(step, 100); else done(); }; step(); });
    return { jumps, offsets: [...offsets] };
  }, seconds * 1000);
  console.log(JSON.stringify(result));
  assert.deepEqual(result.jumps, [], 'the ripple jumped');
  assert.ok(result.offsets.every(o => Math.abs(o - 2500) < 300), 'clock offset within 300 ms of the true 2.5 s');
  console.log(`PASS ripple steady for ${seconds} s under production-like caching and latency`);
} finally { clearInterval(others); await browser.close(); }
