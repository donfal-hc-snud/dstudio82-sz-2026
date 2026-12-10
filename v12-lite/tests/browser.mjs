// Browser check: no interface but the 12/3 label, seven curves drawn together and centred on a
// transparent page, tumbling, colour every three cycles, jing at the start of the drawing.
import assert from 'node:assert/strict'; import { mkdir } from 'node:fs/promises'; import { execFileSync } from 'node:child_process'; import os from 'node:os'; import { pathToFileURL } from 'node:url';
const { chromium } = await import('playwright').catch(() => import(pathToFileURL(process.env.PLAYWRIGHT_MODULE || `${os.homedir()}/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs`)));
const base = process.env.TEST_URL || 'http://127.0.0.1:5174';
await mkdir('test-results', { recursive: true });
const results = {};
async function open(args, viewport = { width: 1280, height: 800 }, init = null) {
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-webgl', '--ignore-gpu-blocklist', ...args] });
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1 }), errors = [];
  page.setDefaultTimeout(120000);
  if (init) await page.addInitScript(init);
  page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(base); await page.waitForFunction(() => window.rhythmic?.frame >= 5);
  return { browser, page, errors };
}
// The first strike played after the drawing (re)started, relative to the start of the drawing.
const strike = page => page.evaluate(async () => { for (let i = 0; i < 200; i++) { const e = rhythmic.clock.epoch, at = rhythmic.audio.strikes.find(t => t >= e - .2); if (at !== undefined) return { at, epoch: e, off: +(at - e).toFixed(4) }; await new Promise(r => setTimeout(r, 20)); } return null; });
// Draw a fixed moment of the animation (seconds after the start) and wait until it is on screen.
const show = async (page, t) => { const f = await page.evaluate(t => { rhythmic.freeze(rhythmic.clock.epoch + t); return rhythmic.frame; }, t); await page.waitForFunction(f => rhythmic.frame >= f + 2, f); };
// Alpha statistics of a transparent screenshot: [corner alpha, share of pixels with ink].
const alpha = file => JSON.parse(execFileSync('python3', ['-c', `from PIL import Image;im=Image.open('${file}').convert('RGBA');a=im.getchannel('A');w,h=im.size;d=list(a.getdata());print([a.getpixel((2,2)),sum(1 for x in d if x>8)/len(d)])`]).toString());
try {
  // 1. Autoplay allowed (exhibition PC flag): the jing and the drawing start together.
  {
    // Software (CPU) WebGL in CI renders a full window at ~0.5 fps, which starves the audio
    // timer; timing is checked in a small window, the picture in a large one (section 3).
    const { browser, page, errors } = await open(['--autoplay-policy=no-user-gesture-required'], { width: 320, height: 200 });
    results.ui = await page.evaluate(() => ({ controls: document.querySelectorAll('button,input,select,a,textarea').length, top: [...document.body.children].filter(e => e.tagName !== 'SCRIPT' && !e.hidden).map(e => e.tagName + '#' + e.id), label: document.querySelector('#meter-label .n').textContent + '/' + document.querySelector('#meter-label .d').textContent, background: getComputedStyle(document.body).backgroundColor, state: rhythmic.state, rhythms: rhythmic.rhythms, points: rhythmic.views.map(v => v.g.path.length), warmupMs: Math.round(rhythmic.warmup) }));
    assert.equal(results.ui.controls, 0); assert.deepEqual(results.ui.top, ['CANVAS#stage', 'DIV#meter-label']); assert.equal(results.ui.label, '12/3');
    assert.equal(results.ui.background, 'rgba(0, 0, 0, 0)'); assert.ok(results.ui.points.every(n => n <= 160));
    results.autoplay = { running: await page.evaluate(() => rhythmic.audio.running), first: await strike(page) };
    assert.equal(results.autoplay.running, true); assert.ok(results.autoplay.first && Math.abs(results.autoplay.first.off) < .001, 'jing on the drawing start');
    results.loopStrike = await page.evaluate(async () => { const d = rhythmic.clock.duration; for (let i = 0; i < 300; i++) { const t = performance.now() / 1000, s = rhythmic.audio.scheduled.find(s => s.at > t); if (s) { const k = (s.at - rhythmic.clock.epoch) / d; return +Math.abs(k - Math.round(k)).toFixed(5); } await new Promise(r => setTimeout(r, 20)); } return null; });
    assert.ok(results.loopStrike !== null && results.loopStrike < .01);
    assert.deepEqual(errors, []); await browser.close();
  }
  // 2. Sound blocked until a gesture (simulated, as headless Chrome allows autoplay): the drawing
  //    still starts at once, with no click; the jing joins on a ripple after the first drag.
  {
    const block = () => { const Real = window.AudioContext; let allowed = false; addEventListener('pointerdown', () => { allowed = true; }, true);
      window.AudioContext = class extends Real { constructor(o) { super(o); super.suspend(); } get state() { return allowed ? super.state : 'suspended'; } resume() { return allowed ? super.resume() : new Promise(() => {}); } }; };
    const { browser, page, errors } = await open([], { width: 320, height: 200 }, block);
    await page.waitForTimeout(1500);
    results.blocked = await page.evaluate(() => ({ running: rhythmic.audio.running, drawing: Number.isFinite(rhythmic.clock.epoch) && performance.now() / 1000 > rhythmic.clock.epoch, strikes: rhythmic.audio.strikes.length }));
    assert.deepEqual([results.blocked.running, results.blocked.drawing, results.blocked.strikes], [false, true, 0], 'plays at once without a click');
    await page.mouse.move(160, 100); await page.mouse.down(); await page.mouse.move(200, 90, { steps: 3 }); await page.mouse.up();
    await page.waitForFunction(() => rhythmic.audio.running);
    results.blocked.afterDrag = await page.evaluate(async () => { for (let i = 0; i < 400; i++) { const at = rhythmic.audio.strikes[0]; if (at !== undefined) { const k = (at - rhythmic.clock.epoch) / rhythmic.clock.duration; return +Math.abs(k - Math.round(k)).toFixed(5); } await new Promise(r => setTimeout(r, 20)); } return null; });
    assert.ok(results.blocked.afterDrag !== null && results.blocked.afterDrag < .01, 'jing joins on a ripple');
    assert.deepEqual(errors, []); await browser.close();
  }
  // 3. The picture.
  {
    const { browser, page, errors } = await open(['--autoplay-policy=no-user-gesture-required'], { width: 1280, height: 800 });
    await page.waitForFunction(() => Number.isFinite(rhythmic.clock.epoch));
    // Curves render at most 960 x 540 (here 864 x 540 for a 1280 x 800 window).
    results.render = await page.evaluate(() => [rhythmic.view.width, rhythmic.view.height]); assert.deepEqual(results.render, [864, 540]);
    results.centre = await page.evaluate(() => { const v = rhythmic.view; let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (const w of rhythmic.views) for (const k of w.g.path) { const p = v.project(v.world(k.p, w)); x0 = Math.min(x0, p.p[0]); x1 = Math.max(x1, p.p[0]); y0 = Math.min(y0, p.p[1]); y1 = Math.max(y1, p.p[1]); } return { cx: +((x0 + x1) / 2 / v.width).toFixed(3), cy: +((y0 + y1) / 2 / v.height).toFixed(3) }; });
    assert.ok(Math.abs(results.centre.cx - .5) < .03 && Math.abs(results.centre.cy - .5) < .03, 'figure centred');
    // Label above the start of the front curve, near the top of the figure.
    results.label = await page.evaluate(() => { const r = document.querySelector('#meter-label .stack').getBoundingClientRect(), v = rhythmic.view, p = v.project(v.world([0, 0, 0], rhythmic.views[0])); return { bottom: Math.round(r.bottom), top: Math.round(r.top), start: Math.round(p.p[1] * innerHeight / v.height), cx: Math.round((r.left + r.right) / 2), sx: Math.round(p.p[0] * innerWidth / v.width) }; });
    assert.ok(results.label.bottom <= results.label.start && Math.abs(results.label.cx - results.label.sx) <= 2);
    results.labelCrisp = await page.evaluate(() => /^translate\(-?\d+px, ?-?\d+px\)$/.test(document.getElementById('meter-label').style.transform) && !document.querySelector('canvas#labels')); assert.equal(results.labelCrisp, true, 'label: HTML vector text at whole pixels');
    results.labelFont = await page.evaluate(async () => { await document.fonts.ready; const f = [...document.fonts].find(f => f.family.replace(/["']/g, '') === 'Noto Serif KR'); return { status: f?.status, family: getComputedStyle(document.getElementById('meter-label')).fontFamily, weight: getComputedStyle(document.getElementById('meter-label')).fontWeight }; });
    assert.equal(results.labelFont.status, 'loaded', 'label font: Noto Serif KR Medium'); assert.equal(results.labelFont.weight, '500');
    // The jing circle is drawn on the front curve (nearest the camera), not the back one.
    await show(page, 1);
    results.ripple = await page.evaluate(() => { const v = rhythmic.view, z = rhythmic.views.map(w => w.offset[2]), front = rhythmic.views[z.indexOf(Math.max(...z))], cam = v.camera.position.clone(), d = w => v.world([0, 0, 0], w).distanceTo(cam); return { drawnOn: v.rippleKey, front: front.key, nearest: rhythmic.views.reduce((a, w) => d(w) < d(a) ? w : a).key }; });
    assert.equal(results.ripple.drawnOn, results.ripple.front); assert.equal(results.ripple.front, results.ripple.nearest); assert.equal(results.ripple.front, 'curve:0');
    // Drawn together top to bottom; the jing circle fades from halfway and is gone at the end.
    for (const [name, t] of [['0.6s', .6], ['2.0s', 2], ['3.0s', 3], ['3.95s', 3.95], ['loop-5.5s', 5.5]]) { await show(page, t); await page.screenshot({ path: `test-results/lite-${name}.png`, omitBackground: true }); }
    results.transparent = alpha('test-results/lite-2.0s.png');
    assert.equal(results.transparent[0], 0, 'page corner is transparent'); assert.ok(results.transparent[1] > .002, 'curves are drawn');
    // Random colours: hold 3 cycles, glide linearly to the next colour over 3 cycles, hold, …
    results.colors = await page.evaluate(async () => { const at = async c => { rhythmic.freeze(rhythmic.clock.epoch + c * rhythmic.clock.duration); const f = rhythmic.frame; while (rhythmic.frame < f + 1) await new Promise(r => requestAnimationFrame(r)); return rhythmic.state.curveColors.map(x => [...x]); }; const o = {}; for (const c of [0, 1.5, 2.999, 3, 4.5, 5.999, 6, 7.5, 8.999, 9, 10.5, 12]) o[c] = await at(c); return o; });
    { const C = results.colors, d = (a, b) => Math.max(...a.flatMap((x, i) => x.map((v, j) => Math.abs(v - b[i][j])))), mid = (a, b) => a.map((x, i) => x.map((v, j) => (v + b[i][j]) / 2));
      results.colorCheck = { hold0: d(C[0], C[3]), changed: +d(C[0], C[6]).toFixed(3), glideMid: d(C['4.5'], mid(C[0], C[6])), jumpAt6: +d(C['5.999'], C[6]).toFixed(5), hold1: d(C[6], C[9]), nextMid: d(C['10.5'], mid(C[9], C[12])), changedAgain: +d(C[9], C[12]).toFixed(3) };
      const k = results.colorCheck; assert.ok(k.hold0 < 1e-9 && d(C[0], C['1.5']) < 1e-9 && d(C[0], C['2.999']) < 1e-9, 'held for 3 cycles');
      assert.ok(k.changed > .05 && k.glideMid < 1e-6 && k.jumpAt6 < .005, 'linear glide over the next 3 cycles'); assert.ok(k.hold1 < 1e-9 && d(C[6], C['7.5']) < 1e-9, 'held again'); assert.ok(k.nextMid < 1e-6 && k.changedAgain > .05, 'then the next colour'); }
    await show(page, 2); await page.screenshot({ path: 'test-results/lite-colours-cycle0.png', omitBackground: true });
    await show(page, 4.5 * 4 + 2); await page.screenshot({ path: 'test-results/lite-colours-glide.png', omitBackground: true });
    await show(page, 6 * 4 + 2); await page.screenshot({ path: 'test-results/lite-colours-cycle6.png', omitBackground: true });
    // Tumbling: dragging turns the 3D view; beams are not rebuilt, only re-stroked.
    await show(page, 3);
    const before = await page.evaluate(() => ({ builds: rhythmic.view.totalBuilds, cam: rhythmic.view.camera.position.toArray() }));
    await page.mouse.move(640, 400); await page.mouse.down(); await page.mouse.move(820, 330, { steps: 6 }); await page.mouse.up();
    await page.waitForFunction(f => rhythmic.frame >= f + 2, await page.evaluate(() => rhythmic.frame));
    results.tumble = await page.evaluate(b => ({ moved: rhythmic.view.camera.position.toArray().some((v, i) => Math.abs(v - b.cam[i]) > 1), rebuilt: rhythmic.view.totalBuilds - b.builds }), before);
    assert.equal(results.tumble.moved, true); assert.equal(results.tumble.rebuilt, 0);
    await page.screenshot({ path: 'test-results/lite-tumbled.png', omitBackground: true });
    // Tumbling is the only interaction: no wheel zoom, no double-click or key reset.
    const cam = await page.evaluate(() => rhythmic.view.camera.position.toArray());
    await page.mouse.move(640, 400); await page.mouse.wheel(0, -600); await page.mouse.dblclick(640, 400); await page.keyboard.press('KeyR');
    await page.waitForFunction(f => rhythmic.frame >= f + 2, await page.evaluate(() => rhythmic.frame));
    results.onlyTumble = await page.evaluate(c => rhythmic.view.camera.position.toArray().every((v, i) => Math.abs(v - c[i]) < 1e-6) && !rhythmic.view.controls.enableZoom && !rhythmic.view.controls.enablePan, cam);
    assert.equal(results.onlyTumble, true);
    // Resize: the render resolution follows the window, up to 960 x 540.
    await page.setViewportSize({ width: 640, height: 360 }); await show(page, 2);
    results.resized = [await page.evaluate(() => [rhythmic.view.width, rhythmic.view.height])]; await page.setViewportSize({ width: 1920, height: 1080 }); await show(page, 2);
    results.resized.push(await page.evaluate(() => [rhythmic.view.width, rhythmic.view.height])); assert.deepEqual(results.resized, [[640, 360], [960, 540]]);
    await page.screenshot({ path: 'test-results/lite-1920x1080.png', omitBackground: true });
    assert.deepEqual(errors, []); await browser.close();
  }
  console.log(JSON.stringify(results, null, 1));
} catch (e) { console.log(JSON.stringify(results, null, 1)); throw e; }
