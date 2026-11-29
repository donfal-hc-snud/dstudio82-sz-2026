// RhythmicVisual v12-litelite 1.1: seven 12/3 rhythm curves drawn together, top to bottom, in
// the middle of a transparent page, the v12-lite way. No interface: the settings are fixed
// below; the view can be tumbled (drag), zoomed (wheel) and reset (double-click or R).
import { generate, meters, clamp, curveColor } from './model.js';
import { View } from './renderer.js';
import { AudioEngine } from './audio.js';
import { meter, rhythms, state, spacing, maxPoints, maxRender, colorHold, colorGlide } from './config.js';

const $ = id => document.getElementById(id), now = () => performance.now() / 1000;
const views = rhythms.map((rhythm, i) => {
  const g = generate({ meter, rhythm, startRight: i % 2 === 1, spacing });
  if (g.path.length > maxPoints) throw Error(`${rhythm}: ${g.path.length} points`);
  // 3D: the curves stand one behind another along Z, P.z = 0.8 apart (v12-lite depth history).
  return { g, offset: [0, 0, -i * state.pz], figure: 1, id: i + 1, live: true, key: `curve:${i}` };
});

// One clock for all seven curves (12/3 = 4 s): reveal once, then loop with the travelling gap,
// a new ripple and a jing every cycle, as in v12-lite.
const clock = {
  duration: meters[meter].duration, epoch: Infinity, revealEpoch: Infinity,
  start(t) { this.epoch = this.revealEpoch = t; },
  cycle(t) { return Math.floor(Math.max(0, t - this.epoch) / this.duration); },
  cyclePhase(t) { return Math.max(0, t - this.epoch) % this.duration; },
  repeating(t) { return t - this.revealEpoch >= this.duration; },
  phase(t) { return this.repeating(t) ? this.cyclePhase(t) : clamp(t - this.revealEpoch, 0, this.duration); },
};
// Random colours, fully random per curve: hold a colour for 3 cycles, glide linearly to the next
// random colour over the next 3 cycles, hold that one for 3 cycles, and so on.
let colorBase = (Math.random() * 2 ** 32) >>> 0;
const colorSeed = k => (colorBase + k * 0x9e3779b9) >>> 0;
function curveColors(t) {
  const cycles = Math.max(0, t - clock.epoch) / clock.duration, period = colorHold + colorGlide;
  const k = Math.floor(cycles / period), f = clamp((cycles - k * period - colorHold) / colorGlide);
  state.colorSeed = colorSeed(k);
  return views.map(v => { const a = curveColor(v.figure, v.id, colorSeed(k)), b = curveColor(v.figure, v.id, colorSeed(k + 1)); return a.map((x, i) => x + (b[i] - x) * f); });
}

let view, stopped = false, frame = 0, warmup = 0, frozen = null; // frozen: test hook, a fixed time to draw
const audio = new AudioEngine(clock, message => console.warn(message));
const lead = .12; // start a moment ahead so the first jing is scheduled on time
function begin(withSound) {
  const t = now();
  if (Number.isFinite(clock.epoch)) return;
  colorBase = (Math.random() * 2 ** 32) >>> 0;
  clock.start(t + lead);
  // Arm after the clock is set: the first strike (at the start) is scheduled right here.
  if (withSound) audio.arm(t);
}

// The meter, 12 over 3, written above the start of the curves. It is HTML text in the page's own
// vector font, not part of the 960 x 540 rendering, so it never shows its pixels.
const label = $('meter-label');
label.querySelector('.n').textContent = meters[meter].total;
label.querySelector('.d').textContent = meters[meter].division;
function placeLabel() {
  const p = view.project(view.world([0, 0, 0], views[0]));
  label.hidden = !p;
  // Whole CSS pixels: the vector text stays sharp however low the curves render.
  if (p) label.style.transform = `translate(${Math.round(p.p[0] * innerWidth / view.width)}px,${Math.round(p.p[1] * innerHeight / view.height)}px)`;
}

function animate() {
  if (stopped) return;
  requestAnimationFrame(animate);
  try {
    const t = frozen ?? now();
    state.curveColors = curveColors(t);
    view.render(views, clock, state, t);
    audio.tick(); // also from the frame loop, in case the timer is starved by slow frames
    placeLabel();
    frame++;
  } catch (e) { stopped = true; console.error(e); $('error').hidden = false; $('error').textContent = 'Rendering stopped: ' + e.message; }
}

try {
  const [created] = await Promise.all([View.create($('stage')), audio.init()]);
  view = created;
  view.maxRender = maxRender; view.resize();
  view.frame(views);
  // Build all seven spectra (the slow, CPU-heavy part) and let the GPU finish the first
  // picture before the clock starts, so neither delays the drawing or the first jing.
  const built = performance.now();
  view.render(views, clock, state, now());
  await new Promise(r => requestAnimationFrame(() => { view.render(views, clock, state, now()); requestAnimationFrame(r); }));
  warmup = performance.now() - built;
  // The jing always sounds at the very start: the drawing does not begin before sound can play.
  // Where the browser allows autoplay (exhibition Chrome flag) that is at once. Otherwise the page
  // waits at the start (12/3 and the start points) until the first click, tap, drag or key,
  // which enables sound; the drawing and the jing then begin together.
  if (await audio.resume()) begin(true);
  else {
    const unlock = async () => {
      if (!(await audio.resume(2))) return;
      for (const type of ['pointerdown', 'keydown', 'touchend']) removeEventListener(type, unlock, true);
      begin(true);
    };
    for (const type of ['pointerdown', 'keydown', 'touchend']) addEventListener(type, unlock, true);
  }
  // Invisible controls only: double-click or R puts the camera back to the front view.
  $('stage').addEventListener('dblclick', () => view.frame(views));
  addEventListener('keydown', e => { if (e.code === 'KeyR') view.frame(views); });
  addEventListener('pagehide', () => audio.dispose());
  window.rhythmic = { views, clock, state, view, audio, rhythms, get frame() { return frame; }, get warmup() { return warmup; }, freeze(t) { frozen = t; } };
  animate();
} catch (e) {
  console.error(e);
  $('error').hidden = false;
  $('error').textContent = 'WebGL 2 is required. ' + e.message;
}
