// RhythmicVisual v12-litelite: the seven curves of data/curves2.abc, drawn together from top
// to bottom in the middle of the page, the v12-lite way. No interface: the v12-lite defaults
// are fixed below, and the jing strikes as the drawing starts.
import { generate, meters, clamp } from './model.js';
import { View } from './renderer.js';
import { AudioEngine } from './audio.js';
import { figure } from './figure.js';

const $ = id => document.getElementById(id), now = () => performance.now() / 1000;
// v12-lite defaults: white brightness .3, spectrum opacity .05, spread 280, softness 1,
// resolution .1, Invert ON (#F4F4F4), white curves, rainbow light, Area: Alternating spectrum.
export const state = { brightness: .3, opacity: .05, spread: 280, softness: 1, resolution: .1, random: false, colorSeed: 0, invert: true };

// Back (z = 0) to front. Each curve keeps the start point it has in the abc file.
const views = figure.curves.map((c, i) => ({
  g: generate({ meter: figure.meter, rhythm: c.rhythm, startRight: c.startRight }),
  offset: c.offset, figure: 1, id: i + 1, live: true, key: `abc:${i}`,
}));

// One clock for all seven curves (they share the 12/3 meter, 4 s): reveal once, then loop
// with the travelling gap, a new ripple and a jing every cycle, as in v12-lite.
const clock = {
  duration: meters[figure.meter].duration, epoch: Infinity, revealEpoch: Infinity,
  start(t) { this.epoch = this.revealEpoch = t; },
  cyclePhase(t) { return Math.max(0, t - this.epoch) % this.duration; },
  repeating(t) { return t - this.revealEpoch >= this.duration; },
  phase(t) { return this.repeating(t) ? this.cyclePhase(t) : clamp(t - this.revealEpoch, 0, this.duration); },
};

let view, stopped = false, frame = 0, warmup = 0, frozen = null; // frozen: test hook, a fixed time to draw
const audio = new AudioEngine(clock, message => console.warn(message));
// Start the drawing a moment ahead so the first jing can be scheduled on time.
const lead = .12;
function begin(withSound) {
  const t = now() + lead;
  if (withSound) audio.arm(now());
  clock.start(t);
}

function animate() {
  if (stopped) return;
  requestAnimationFrame(animate);
  try { view.render(views, clock, state, frozen ?? now()); frame++; }
  catch (e) { stopped = true; console.error(e); $('error').hidden = false; $('error').textContent = 'Rendering stopped: ' + e.message; }
}

try {
  const [created] = await Promise.all([View.create($('stage')), audio.init()]);
  view = created;
  view.frame(views);
  // Build all seven spectra (the slow, CPU-heavy part) before the clock starts, so the first
  // frames of the drawing and the first jing are never held up by it.
  const built = performance.now(); view.render(views, clock, state, now());
  // Let the GPU finish that first picture (shader compiles, uploads) before time starts.
  await new Promise(r => requestAnimationFrame(() => { view.render(views, clock, state, now()); requestAnimationFrame(r); }));
  warmup = performance.now() - built;
  const sound = await audio.resume();
  begin(sound);
  if (!sound) {
    // The browser blocks sound until the page is touched. The first click, tap or key
    // enables it and restarts the drawing from the top together with the jing.
    const unlock = async () => {
      if (!(await audio.resume(2))) return;
      for (const type of ['pointerdown', 'keydown', 'touchend']) removeEventListener(type, unlock, true);
      begin(true);
    };
    for (const type of ['pointerdown', 'keydown', 'touchend']) addEventListener(type, unlock, true);
  }
  addEventListener('pagehide', () => audio.dispose());
  window.rhythmic = { views, clock, state, view, audio, figure, get frame() { return frame; }, get warmup() { return warmup; }, freeze(t) { frozen = t; }, get stopped() { return stopped; } };
  animate();
} catch (e) {
  console.error(e);
  $('error').hidden = false;
  $('error').textContent = 'WebGL 2 is required. ' + e.message;
}
