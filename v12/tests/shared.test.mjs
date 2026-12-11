import test from 'node:test';
import assert from 'node:assert/strict';
import { appendTrace, emptyGallery, galleryLoop, normalizeRhythm } from '../src/shared-model.js';
import { Loop } from '../src/model.js';

test('all writes counted, display remains eight figures by eight curves', () => {
  let gallery = emptyGallery();
  for (let figure = 0; figure < 20; figure++) {
    for (let depth = 0; depth < 12; depth++) {
      gallery = appendTrace(gallery, { id: `${figure}-${depth}`, createdAt: 1000,
        settings: { meter: figure % 10, rhythm: '', helix: false, startRight: true } });
    }
  }
  assert.equal(gallery.sequence, 240);
  assert.equal(gallery.figures.length, 8);
  assert.ok(gallery.figures.every(f => f.traces.length === 8));
  const trace = gallery.figures[0].traces[0];
  assert.equal(appendTrace(gallery, trace), gallery);
  const local = new Loop(0);
  const restored = galleryLoop(local, JSON.parse(JSON.stringify(gallery)), 100, new Set(), new Map());
  assert.equal(restored.figures.length, 7);
  assert.equal(restored.history.length, 7);
  assert.equal(restored.active.settings.meter, trace.settings.meter);
  // A restored (remote) front curve is drawn and looped, not frozen fully drawn.
  assert.equal(restored.remote, true);
  assert.equal(restored.phase, Loop.prototype.phase);
  assert.ok(restored.phase(100) >= 0 && restored.phase(100) <= restored.duration);
  assert.equal(local.history.length, 0);
});

test('only applied input publishes, repeats do not publish', () => {
  const loop = new Loop(0, () => 1);
  const events = [];
  loop.onPublish = settings => events.push(settings);
  loop.submit({ ...loop.active.settings, rhythm: '5 3 4' }, 1);
  loop.update(3);
  assert.equal(events.length, 0);
  loop.update(4);
  assert.equal(events.length, 1);
  loop.update(40);
  assert.equal(events.length, 1);
  loop.selectMeter(0, 41);
  loop.update(44);
  assert.equal(events.length, 2);
  assert.equal(events[1].meter, 0);
});

test('a confirmed save keeps the owner curve on the local clock', () => {
  const loop = new Loop(100);
  const id = '11111111-1111-4111-8111-111111111111';
  loop.sharedTraceId = id;
  const gallery = appendTrace(emptyGallery(), { id, createdAt: Date.now(), settings: { ...loop.active.settings } });
  const display = galleryLoop(loop, gallery, 101.5, new Set([id]), new Map());
  assert.equal(display.phase(101.5), loop.phase(101.5));
  assert.equal(display.epoch, loop.epoch);
});

test('remote curves use the server clock offset', () => {
  const loop = new Loop(0);
  const gallery = appendTrace(emptyGallery(), { id: 'remote', createdAt: Date.now() + 10_000, settings: { meter: 6, rhythm: '', helix: false, startRight: true } });
  const ahead = galleryLoop(loop, gallery, 50, new Set(), new Map(), 12_000);
  assert.ok(Math.abs(ahead.epoch - 48) < 0.05);
});

test('a figure keeps its id and colours after more than eight traces', () => {
  let gallery = emptyGallery();
  const ids = [];
  for (let i = 0; i < 12; i++) {
    gallery = appendTrace(gallery, { id: `t${i}`, createdAt: 0, settings: { meter: 6, rhythm: '', helix: false, startRight: true } });
    ids.push(galleryLoop(new Loop(0), gallery, 0, new Set(), new Map()).id);
  }
  assert.deepEqual(new Set(ids), new Set([1]));
  // An index written before figure ids existed adopts its oldest visible trace.
  const legacy = structuredClone(gallery);
  delete legacy.figures[0].id;
  legacy.figures[0].traces = legacy.figures[0].traces.slice(0, 3);
  const migrated = appendTrace(legacy, { id: 'next', createdAt: 0, settings: { meter: 6, rhythm: '', helix: false, startRight: true } });
  assert.equal(migrated.figures[0].id, legacy.figures[0].traces.at(-1).sequence);
});

test('stored rhythms are normalised and still validated', () => {
  assert.equal(normalizeRhythm('  4\t 4    4 ', 6), '4 4 4');
  assert.equal(normalizeRhythm('', 6), '');
  assert.throws(() => normalizeRhythm('7 5', 6));
});

test('a pending save is shown in the shared scene, not a local-only view', async () => {
  globalThis.document ??= { hidden: true, addEventListener() {} };
  globalThis.localStorage ??= { getItem: () => null, setItem() {} };
  const { SharedGallery } = await import('../src/shared.js');
  const loop = new Loop(0);
  const shared = new SharedGallery(loop, () => {});
  clearInterval(shared.timer);
  shared.gallery = appendTrace(appendTrace(emptyGallery(), { id: 'a', createdAt: 0, settings: { meter: 2, rhythm: '', helix: false, startRight: true } }),
    { id: 'b', createdAt: 0, settings: { meter: 9, rhythm: '', helix: false, startRight: true } });
  shared.busy = true; // keep the save pending
  shared.publish({ ...loop.active.settings });
  const pending = shared.display(1);
  assert.notEqual(pending, loop);
  assert.equal(pending.figures.length + 1, 3);
  assert.equal(pending.epoch, loop.epoch);
  // The confirmed index is the same scene: same front figure, revision and clock.
  shared.gallery = appendTrace(shared.gallery, { ...shared.queue[0], createdAt: 5 });
  shared.queue = [];
  const saved = shared.display(1);
  assert.deepEqual([saved.figureId, saved.revision, saved.figures.length, saved.epoch], [pending.figureId, pending.revision, pending.figures.length, pending.epoch]);
});

test('All clear empties every screen but keeps the last meter and the dedupe list', async () => {
  const { clearGallery } = await import('../src/shared-model.js');
  const { lastMeter } = await import('../src/shared.js');
  let gallery = appendTrace(emptyGallery(), { id: 'x', createdAt: 0, settings: { meter: 2, rhythm: '', startRight: true } });
  gallery = appendTrace(gallery, { id: 'y', createdAt: 0, settings: { meter: 9, rhythm: '', startRight: true } });
  assert.equal(lastMeter(gallery), 9);
  const cleared = clearGallery(gallery);
  assert.deepEqual([cleared.figures.length, cleared.sequence, cleared.lastMeter, cleared.clears], [0, gallery.sequence + 1, 9, 1]);
  assert.equal(appendTrace(cleared, { id: 'y', createdAt: 0, settings: { meter: 9, rhythm: '', startRight: true } }), cleared);
  assert.equal(lastMeter(cleared), 9);
  // A legacy index without lastMeter falls back to its front figure.
  const legacy = structuredClone(gallery); delete legacy.lastMeter;
  assert.equal(lastMeter(legacy), 9);
});

test('a loaded empty gallery shows an empty scene with no jing; offline shows the local loop', async () => {
  globalThis.document ??= { hidden: true, addEventListener() {} };
  globalThis.localStorage ??= { getItem: () => null, setItem() {} };
  const { SharedGallery } = await import('../src/shared.js');
  const { AudioEngine } = await import('../src/audio.js');
  const { layerViews } = await import('../src/model.js');
  const loop = new Loop(0);
  const offline = new SharedGallery(loop, () => {}, () => {}, { gallery: emptyGallery(), loaded: false });
  clearInterval(offline.timer); offline.busy = true;
  assert.equal(offline.display(1), loop);
  const loaded = new SharedGallery(loop, () => {}, () => {}, { gallery: { ...emptyGallery(), sequence: 4, lastMeter: 3 }, loaded: true });
  clearInterval(loaded.timer); loaded.busy = true;
  const view = loaded.display(1);
  assert.equal(view.empty, true);
  assert.deepEqual(layerViews(view, { history: true }, 1), []);
  const audio = new AudioEngine(() => view, () => {}); audio.armTime = -1;
  assert.deepEqual(audio.plan(0, 50), []);
});

test('remote start is anchored: refining the clock offset never moves the ripple', () => {
  const loop = new Loop(0), anchors = new Map();
  const gallery = appendTrace(emptyGallery(), { id: 'r1', createdAt: Date.now() - 2_000, settings: { meter: 6, rhythm: '', startRight: true } });
  const a = galleryLoop(loop, gallery, 50, new Set(), new Map(), 0, anchors);
  for (const offset of [300, -900, 1600, 5000]) {
    const b = galleryLoop(loop, gallery, 50 + offset / 1000, new Set(), new Map(), offset, anchors);
    assert.equal(b.epoch, a.epoch);
    assert.equal(b.cyclePhase(51), a.cyclePhase(51));
  }
});

test('clock offset: cached CDN answers are ignored, server processing time is not network delay', async () => {
  const { SharedGallery } = await import('../src/shared.js');
  const headers = h => ({ headers: { get: k => h[k.toLowerCase()] ?? null } });
  const g = { clockOffset: 0, clockRtt: Infinity };
  // Server clock = client clock + 2000 ms. Sent at 0; 100 ms up, so it arrives at server time
  // 2100; the Blob read takes 1400 ms; 100 ms down, received at 1600 (client).
  SharedGallery.prototype.clock.call(g, headers({ 'x-server-time': '2100', 'x-server-elapsed': '1400', 'x-vercel-cache': 'MISS', age: '0' }), 0, 1600);
  assert.equal(g.clockOffset, 2000);
  const best = g.clockOffset;
  // A cached copy (HIT, Age 1) answered fast but carries old time: ignored.
  SharedGallery.prototype.clock.call(g, headers({ 'x-server-time': '1000', 'x-vercel-cache': 'HIT', age: '1' }), 2400, 2450);
  assert.equal(g.clockOffset, best);
});

test('own rhythm under a remote curve starts on that curve\'s boundary (no cut ripple)', () => {
  const loop = new Loop(0, () => 1);
  // A remote 12/3 curve started at t = 1.3 s: its ripple cycles end at 5.3, 9.3, …
  loop.clock = () => ({ epoch: 1.3, duration: 4 });
  assert.ok(loop.submit({ ...loop.active.settings, rhythm: '3 3 3 3' }, 2));
  assert.equal(loop.pending.time, 5.3);
  loop.update(5.31);
  assert.equal(loop.lastBoundary, 5.3);
  loop.clock = () => null; // now the visitor's own curve is in front, on its own clock
  assert.ok(Math.abs(loop.cyclePhase(5.31) - .01) < 1e-9);
  assert.equal(loop.nextBoundary(6), 9.3);
});

// 1.7.0: panel values kept for the next visit; newest save wins; All clear keeps them; curves carry them.
test('panel values: normalized, newest wins, kept by All clear, archived with curves', async () => {
  const { normalizeView, setView, clearGallery } = await import('../src/shared-model.js');
  assert.deepEqual(normalizeView({ brightness: 9, opacity: .03, spread: -4, invert: false, ortho: 'yes', colorSeed: 1.5, extra: 1 }), { brightness: 3, opacity: .03, spread: 0, invert: false });
  assert.equal(normalizeView({}), null);assert.equal(normalizeView('x'), null);
  let g = emptyGallery();
  g = setView(g, { opacity: .1 }, 100);
  g = setView(g, { opacity: .2 }, 200);
  assert.equal(setView(g, { opacity: .9 }, 150), g, 'an older save never replaces a newer one');
  assert.deepEqual(g.view, { opacity: .2, at: 200 });
  g = appendTrace(g, { id: 'a', createdAt: 1, settings: { meter: 1, rhythm: '', helix: false, startRight: true }, view: { opacity: .2 } });
  assert.deepEqual(g.figures[0].traces[0].view, { opacity: .2 });
  const cleared = clearGallery(g);
  assert.deepEqual(cleared.view, g.view);assert.equal(cleared.figures.length, 0);
});
