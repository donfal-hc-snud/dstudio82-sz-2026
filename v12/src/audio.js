// Sound follows the picture (1.6.0, same rules as the openFrameworks of_v12):
// - Jing: strikes each time the large ripple is born on the newest curve shown on screen (the
//   visitor's own or another visitor's), i.e. at every loop boundary, and plays its whole file.
// - Jeongju: strikes at the start of every interval of that curve (a rhythm "5 3 4" in 12/3 strikes
//   at 0, 5/3 s and 8/3 s of each loop), so the first strike of a loop coincides with the jing.
//   Three sounds: inside one rhythm shape every interval gets its own sound. Neighbouring intervals
//   always differ, any three in a row use all three sounds, and the last interval differs from the
//   first so the loop seam never repeats a sound. The order is drawn at random for each new rhythm
//   shape and kept while it loops.
// - Nothing is ever cut: every strike plays its file to the end and tails overlap. Switching a
//   sound OFF stops only new strikes. Jing and jeongju are summed and soft-limited (linear below
//   0.8, a tanh knee up to 1.0) so dense overlaps never clip.
// display() returns the loop object that the renderer is drawing right now.
// A long frame can delay the scheduling timer, so look further ahead and still play a
// strike found a little late, skipping its first moments so its tail stays in time.
const lookahead = .35, late = .15, tolerance = .03;
export const jeongjuFiles = ['jeongju_strike_rub.wav', 'jeongju_singing_bowl.wav', 'singing_bowl_6s.wav'];
export const jeongjuShort = ['rub', 'bowl', 'bowl6s'];
// Jeongju level at volume 1: tails ring on and add up, so it sits under the jing.
export const jeongjuLevel = .4;

export function softLimit(x) {
  const a = Math.abs(x);
  return a <= .8 ? x : Math.sign(x) * (.8 + .2 * Math.tanh((a - .8) / .2));
}
// Sounds for `count` intervals from a random order of the available sounds (see header).
export function intervalSounds(count, order) {
  if (!order.length) return [];
  const out = Array.from({ length: count }, (_, i) => order[i % order.length]);
  // With three sounds a count of 4, 7, 10 ... would end on the first sound; take the one that
  // differs from both its neighbour and the loop's first interval instead.
  if (order.length >= 3 && count > 1 && count % order.length === 1) out[count - 1] = order[1];
  return out;
}
// A 0.1 s silent 8 kHz mono WAV as a data URL.
function silentWav() {
  const n = 800, bytes = new Uint8Array(44 + n), v = new DataView(bytes.buffer), text = (o, s) => [...s].forEach((c, i) => { bytes[o + i] = c.charCodeAt(0); });
  text(0, 'RIFF'); v.setUint32(4, 36 + n, true); text(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, 8000, true); v.setUint32(28, 8000, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); text(36, 'data'); v.setUint32(40, n, true);
  bytes.fill(128, 44);
  let binary = ''; for (const b of bytes) binary += String.fromCharCode(b);
  return 'data:audio/wav;base64,' + btoa(binary);
}
const shuffled = (list, random) => { const v = [...list]; for (let i = v.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [v[i], v[j]] = [v[j], v[i]]; } return v; };

export class AudioEngine {
  constructor(display, onError, random = Math.random) {
    this.display = display;
    this.onError = onError;
    this.random = random;
    this.buffer = null; // jing
    this.jeongjuBuffers = [];
    this.available = [];
    this.jing = true;
    this.jeongju = true;
    this.volume = 1;
    this.jeongjuVolume = 1;
    this.ctx = null;
    this.scheduled = [];
    this.loading = null;
    this.orders = []; // [{values, epoch, order}] newest first: one interval-sound order per rhythm shape
    this.started = 0;
  }
  async unlock() {
    if (!this.ctx) {
      // 1.8.4 (phones): play through the iPhone ring/silent switch. Safari 17+ has audioSession;
      // older iOS needs a looping silent <audio> element to switch the session to playback.
      try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch { /* not supported */ }
      if (!navigator.audioSession && /iP(hone|ad|od)|Macintosh.*Mobile/.test(navigator.userAgent + (navigator.maxTouchPoints > 1 ? ' Mobile' : ''))) {
        try { this.keepAlive = new Audio(silentWav()); this.keepAlive.loop = true; this.keepAlive.setAttribute('playsinline', ''); this.keepAlive.play().catch(() => {}); } catch { /* ignore */ }
      }
      this.ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
      // jing + jeongju -> 1/4 -> soft limiter (curve of softLimit over ±4) -> output
      this.bus = this.ctx.createGain();
      this.bus.gain.value = .25;
      this.limiter = this.ctx.createWaveShaper();
      const n = 8193, curve = new Float32Array(n);
      for (let i = 0; i < n; i++) curve[i] = softLimit(4 * (2 * i / (n - 1) - 1));
      this.limiter.curve = curve;
      this.bus.connect(this.limiter);
      this.limiter.connect(this.ctx.destination);
      this.gain = this.ctx.createGain();
      this.jeongjuGain = this.ctx.createGain();
      this.gain.connect(this.bus);
      this.jeongjuGain.connect(this.bus);
      this.updateGains();
      this.ctx.onstatechange = () => this.sync(true);
      this.wake = () => { if (!document.hidden && this.ctx && this.ctx.state !== 'running' && this.ctx.state !== 'closed') { this.ctx.resume().catch(() => {}); this.keepAlive?.play().catch(() => {}); } };
      document.addEventListener('visibilitychange', this.wake);
      this.loading = this.load();
      this.timer = setInterval(() => this.tick(), 25);
    }
    await this.ctx.resume();
    this.sync(true);
    await this.loading;
    // Begin with the next ripple, never one that is already growing.
    this.armTime = performance.now() / 1000;
    return true;
  }
  async decode(file) {
    const r = await fetch('./sounds/' + file);
    if (!r.ok) throw Error('Missing sound: ' + file);
    return this.ctx.decodeAudioData(await r.arrayBuffer());
  }
  async load() {
    try {
      const [jing, ...jeongju] = await Promise.allSettled([this.decode('jing.wav'), ...jeongjuFiles.map(f => this.decode(f))]);
      if (jing.status !== 'fulfilled') throw jing.reason;
      this.buffer = jing.value;
      this.jeongjuBuffers = jeongju.map(r => r.status === 'fulfilled' ? r.value : null);
      this.available = this.jeongjuBuffers.map((b, i) => b ? i : -1).filter(i => i >= 0);
      if (!this.available.length) this.onError('Missing sounds: jeongju');
    } catch (e) { this.onError(e.message); throw e; }
  }
  // performance.now() and the audio clock drift apart, and the audio clock stops while
  // suspended. Re-measure the offset continuously instead of once at unlock.
  sync(force = false) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    let offset;
    const stamp = this.ctx.getOutputTimestamp?.();
    if (stamp && stamp.performanceTime > 0 && stamp.contextTime > 0) offset = stamp.performanceTime / 1000 - stamp.contextTime;
    else offset = performance.now() / 1000 - this.ctx.currentTime + (this.ctx.outputLatency || this.ctx.baseLatency || 0);
    if (force || this.offset === undefined || Math.abs(offset - this.offset) > .02) this.offset = offset;
    else this.offset += (offset - this.offset) * .05;
  }
  // Volumes only scale; ON/OFF never mutes what is already ringing.
  updateGains() {
    if (!this.ctx) return;
    this.gain.gain.setValueAtTime(this.volume, this.ctx.currentTime);
    this.jeongjuGain.gain.setValueAtTime(this.jeongjuVolume * jeongjuLevel, this.ctx.currentTime);
  }
  // The interval sounds of the rhythm shape shown now. A shape keeps its order while it loops.
  soundsFor(d) {
    const values = d.active.values.join(' ') + '/' + d.active.settings.meter;
    let entry = this.orders.find(o => o.values === values && Math.abs(o.epoch - d.epoch) < .1);
    if (!entry) {
      entry = { values, epoch: d.epoch, order: shuffled(this.available, this.random) };
      this.orders.unshift(entry);
      this.orders.length = Math.min(16, this.orders.length);
    }
    return intervalSounds(d.active.curves.length, entry.order);
  }
  // Strikes of the displayed curve inside [now, horizon]. The renderer draws the ripple from
  // cyclePhase = 0, i.e. at epoch + k * duration; interval i starts curves[i].start later.
  // upcoming() (optional) gives the rhythm or meter queued for the next boundary, {time, active}:
  // from that time on its strikes replace the current ones, so the boundary already plays the new
  // shape with its own sounds instead of the old shape's first sound.
  plan(now, horizon) {
    const d = this.display(now);
    if (d?.empty || !(d?.active?.duration > 0) || !Number.isFinite(d.epoch)) return [];
    const up = this.upcoming?.(), cut = up && up.active?.duration > 0 && up.time <= horizon ? up.time : Infinity;
    const events = [];
    this.strikesOf(d.active, d.epoch, now - late, Math.min(horizon, cut - .01), events);
    if (cut < Infinity) this.strikesOf(up.active, up.time, Math.max(now - late, cut - .01), horizon, events);
    return events;
  }
  strikesOf(active, epoch, from, to, events) {
    const duration = active.duration;
    if (to < from) return;
    const sounds = this.jeongju && this.available.length ? this.soundsFor({ active, epoch }) : null;
    const ok = at => at >= from && at <= to && at > (this.armTime ?? Infinity);
    for (let k = Math.max(0, Math.floor((from - epoch) / duration)); ; k++) {
      const base = epoch + k * duration;
      if (base > to) break;
      if (this.jing && ok(base)) events.push({ at: base, kind: 'jing', sound: -1 });
      if (sounds) active.curves.forEach((c, i) => { const at = base + c.start; if (ok(at)) events.push({ at, kind: 'jeongju', sound: sounds[i] }); });
    }
  }
  tick() {
    if (!this.ctx || this.ctx.state !== 'running' || !this.buffer) return;
    this.sync();
    const now = performance.now() / 1000, events = this.plan(now, now + lookahead);
    const same = (a, b) => a.kind === b.kind && a.sound === b.sound && Math.abs(a.at - b.at) < tolerance;
    // Cancel strikes that have not started and that the picture no longer calls for (a new curve
    // took the front, or the sound was switched OFF). Started strikes always ring to the end.
    this.scheduled = this.scheduled.filter(s => {
      if (s.at < now - .5) return false;
      if (s.at > now + .005 && !events.some(e => same(e, s))) { try { s.source.stop(); } catch { /* already stopped */ } return false; }
      return true;
    });
    for (const e of events) {
      if (this.scheduled.some(s => same(s, e))) continue;
      const buffer = e.kind === 'jing' ? this.buffer : this.jeongjuBuffers[e.sound];
      if (!buffer) continue;
      const target = e.at - this.offset, when = Math.max(this.ctx.currentTime, target), skip = when - target;
      if (skip >= buffer.duration - .01) continue;
      const source = this.ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(e.kind === 'jing' ? this.gain : this.jeongjuGain);
      source.onended = () => source.disconnect();
      source.start(when, skip); // no stop(): the whole file plays
      this.started++;
      this.scheduled.push({ ...e, source, length: buffer.duration });
    }
  }
  // e.g. "rub / bowl / bowl6s" for a three-interval rhythm on screen now.
  frontNames(now = performance.now() / 1000) {
    const d = this.display(now);
    if (!this.available.length || d?.empty || !d?.active) return '';
    return this.soundsFor(d).map(s => jeongjuShort[s]).join(' / ');
  }
  dispose() {
    clearInterval(this.timer);
    if (this.wake) document.removeEventListener('visibilitychange', this.wake);
    this.ctx?.close();
  }
}
