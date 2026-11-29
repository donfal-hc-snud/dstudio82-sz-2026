// Browser check: no interface, the seven curves drawn together and centred, jing at the start.
import assert from 'node:assert/strict'; import { mkdir, writeFile } from 'node:fs/promises'; import os from 'node:os'; import { pathToFileURL } from 'node:url';
const { chromium } = await import('playwright').catch(() => import(pathToFileURL(process.env.PLAYWRIGHT_MODULE || `${os.homedir()}/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs`)));
const base = process.env.TEST_URL || 'http://127.0.0.1:5174';
await mkdir('test-results', { recursive: true });
const results = {};
async function open(args, viewport = { width: 1280, height: 800 }) {
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-webgl', '--ignore-gpu-blocklist', ...args] });
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1 }), errors = [];
  page.setDefaultTimeout(120000);
  page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(base); await page.waitForFunction(() => window.rhythmic?.frame >= 5);
  return { browser, page, errors };
}
// The first strike played after the drawing (re)started, relative to the start of the drawing.
const strike = page => page.evaluate(async () => { for (let i = 0; i < 200; i++) { const e = rhythmic.clock.epoch, at = rhythmic.audio.strikes.find(t => t >= e - .2); if (at !== undefined) return { at, epoch: e, off: +(at - e).toFixed(4) }; await new Promise(r => setTimeout(r, 20)); } return null; });
try {
  // 1. Autoplay allowed (exhibition PC flag): the jing and the drawing start together.
  {
    // Software (CPU) WebGL in CI renders a full window at ~0.5 fps, which starves the audio
    // timer; timing is checked in a small window, the picture in a large one (section 3).
    const { browser, page, errors } = await open(['--autoplay-policy=no-user-gesture-required'], { width: 320, height: 200 });
    results.ui = await page.evaluate(() => ({ elements: [...document.body.querySelectorAll('*')].filter(e => !['SCRIPT'].includes(e.tagName) && !e.hidden).map(e => e.tagName + (e.id ? '#' + e.id : '')), buttons: document.querySelectorAll('button,input,select,a').length, render: [rhythmic.view.width, rhythmic.view.height], state: rhythmic.state, curves: rhythmic.views.length, warmupMs: Math.round(rhythmic.warmup), rhythms: rhythmic.figure.curves.map(c => c.rhythm) }));
    assert.deepEqual(results.ui.elements, ['CANVAS#stage']); assert.equal(results.ui.buttons, 0); assert.equal(results.ui.curves, 7);
    const s = results.ui.state; assert.deepEqual([s.brightness, s.opacity, s.spread, s.softness, s.resolution, s.invert], [.3, .05, 280, 1, .1, true]);
    assert.deepEqual(results.ui.render, [320, 200]);
    results.autoplay = { running: await page.evaluate(() => rhythmic.audio.running), first: await strike(page) };
    assert.equal(results.autoplay.running, true); assert.ok(results.autoplay.first && Math.abs(results.autoplay.first.off) < .001, 'jing on the drawing start');
    // Every loop the jing strikes again on the new ripple.
    results.loopStrike = await page.evaluate(async () => { const d = rhythmic.clock.duration; for (let i = 0; i < 300; i++) { const t = performance.now() / 1000, s = rhythmic.audio.scheduled.find(s => s.at > t); if (s) { const k = (s.at - rhythmic.clock.epoch) / d; return +Math.abs(k - Math.round(k)).toFixed(5); } await new Promise(r => setTimeout(r, 20)); } return null; });
    assert.ok(results.loopStrike !== null && results.loopStrike < .01);
    assert.deepEqual(errors, []); await browser.close();
  }
  // 2. Default browser policy: if sound is blocked, the first click enables it and restarts
  //    the drawing from the top together with the jing.
  {
    const { browser, page, errors } = await open(['--autoplay-policy=document-user-activation-required'], { width: 320, height: 200 });
    results.blocked = { running: await page.evaluate(() => rhythmic.audio.running) };
    if (!results.blocked.running) {
      const before = await page.evaluate(() => rhythmic.clock.epoch);
      await page.waitForTimeout(1500); await page.mouse.click(160, 100);
      await page.waitForFunction(b => rhythmic.audio.running && rhythmic.clock.epoch > b, before);
      results.blocked.afterClick = await strike(page);
      assert.ok(results.blocked.afterClick && Math.abs(results.blocked.afterClick.off) < .001);
    }
    assert.deepEqual(errors, []); await browser.close();
  }
  // 3. The picture: centred, drawn together top to bottom, render size follows the window.
  {
    const { browser, page, errors } = await open([], { width: 1280, height: 800 });
    results.render = await page.evaluate(() => [rhythmic.view.width, rhythmic.view.height]); assert.deepEqual(results.render, [1280, 800]);
    // Centred: the projected bounding box of all seven curves sits in the middle of the window.
    results.centre = await page.evaluate(() => { const v = rhythmic.view; let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (const w of rhythmic.views) for (const k of w.g.path) { const p = v.project(v.world(k.p, w)); x0 = Math.min(x0, p.p[0]); x1 = Math.max(x1, p.p[0]); y0 = Math.min(y0, p.p[1]); y1 = Math.max(y1, p.p[1]); } return { cx: (x0 + x1) / 2 / v.width, cy: (y0 + y1) / 2 / v.height, h: (y1 - y0) / v.height }; });
    assert.ok(Math.abs(results.centre.cx - .5) < .03 && Math.abs(results.centre.cy - .5) < .03, 'figure centred');
    // Together, top to bottom: every curve's head sits at the same time in its own rhythm.
    for (const [name, t] of [['0.6s', .6], ['2.0s', 2], ['3.9s', 3.9], ['loop-5.5s', 5.5]]) {
      const f = await page.evaluate(t => { rhythmic.freeze(rhythmic.clock.epoch + t); return rhythmic.frame; }, t);
      await page.waitForFunction(f => rhythmic.frame >= f + 2, f);
      await page.screenshot({ path: `test-results/litelite-${name}.png` });
    }
    // Resize: the render resolution follows the window (up to 1920 x 1080) and stays centred.
    await page.setViewportSize({ width: 960, height: 540 }); await page.evaluate(() => rhythmic.freeze(rhythmic.clock.epoch + 2)); const f2 = await page.evaluate(() => rhythmic.frame); await page.waitForFunction(f => rhythmic.frame >= f + 2, f2);
    results.resized = await page.evaluate(() => [rhythmic.view.width, rhythmic.view.height]); assert.deepEqual(results.resized, [960, 540]);
    await page.screenshot({ path: 'test-results/litelite-960x540.png' });
    assert.deepEqual(errors, []); await browser.close();
  }
  console.log(JSON.stringify(results, null, 1));
} catch (e) { console.log(JSON.stringify(results, null, 1)); throw e; }
