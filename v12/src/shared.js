import { galleryLoop, emptyGallery, appendTrace, clearGallery } from './shared-model.js';

const queueKey = 'rhythm-gallery-pending-v1', viewKey = 'rhythm-view-last-v1';

// 1.7.0: the last panel values seen or chosen on this browser, for an offline start.
export function localView() { try { return JSON.parse(localStorage.getItem(viewKey) || 'null'); } catch { return null; } }
export function rememberView(view) { try { localStorage.setItem(viewKey, JSON.stringify(view)); } catch { /* private mode */ } }

// The meter chosen last by any visitor; a new visit starts on it.
export const lastMeter = gallery => gallery?.lastMeter ?? gallery?.figures?.[0]?.meter ?? gallery?.figures?.[0]?.traces?.[0]?.settings?.meter;

// First read of the shared history, before anything is drawn. Gives up after a few seconds
// so an offline exhibition still starts with the local loop.
export async function preloadGallery(timeout = 4000) {
  const controller = new AbortController(), timer = setTimeout(() => controller.abort(), timeout);
  try {
    const sent = Date.now(), response = await fetch('/api/traces', { signal: controller.signal });
    if (!response.ok) throw new Error();
    const gallery = await response.json(), received = Date.now();
    if (!gallery || gallery.version !== 1) throw new Error();
    return { gallery, loaded: true, response: { headers: response.headers, sent, received } };
  } catch { return { gallery: emptyGallery(), loaded: false }; }
  finally { clearTimeout(timer); }
}
const validTrace = t => t && typeof t.id === 'string' && t.settings && typeof t.settings === 'object';
// The server will never accept these, so retrying them would block every later save.
const permanent = status => status >= 400 && status < 500 && status !== 408 && status !== 429;

export class SharedGallery {
  constructor(loop, status, onRestore = () => {}, initial = null) {
    this.loop = loop;
    this.status = status;
    this.onRestore = onRestore;
    this.gallery = emptyGallery();
    this.cache = new Map();
    this.ownedIds = new Set();
    this.clockOffset = 0;
    this.clockRtt = Infinity;
    this.loaded = false;
    this.anchors = new Map();
    // While a remote curve is in front, the local loop takes its boundaries from it.
    this.remote = null;
    loop.clock = () => this.remote;
    if (initial?.loaded) {
      this.gallery = initial.gallery;
      this.loaded = true;
      if (initial.response) this.clock({ headers: initial.response.headers }, initial.response.sent, initial.response.received);
    }
    try {
      const stored = JSON.parse(localStorage.getItem(queueKey) || '[]');
      this.queue = Array.isArray(stored) ? stored.filter(validTrace) : [];
    } catch { this.queue = []; }
    loop.onPublish = settings => this.publish(settings);
    this.timer = setInterval(() => this.sync(), 5000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) this.sync(); });
    this.sync();
  }
  remember() {
    try { localStorage.setItem(queueKey, JSON.stringify(this.queue)); } catch { /* Retry in memory. */ }
  }
  publish(settings) {
    // createdAt is only used for the optimistic view; the server stamps its own time.
    // 1.7.0: the curve is archived together with the panel values it is drawn with.
    const view = this.currentView?.();
    const trace = { id: crypto.randomUUID(), createdAt: Date.now() + this.clockOffset, settings: { ...settings }, ...(view ? { view } : {}) };
    this.ownedIds.add(trace.id);
    this.loop.sharedTraceId = trace.id;
    this.queue.push(trace);
    this.remember();
    if (this.busy) this.again = true;
    else this.sync();
  }
  // Server clock offset from fresh responses only. A CDN-cached GET (x-vercel-cache HIT/STALE,
  // Age > 0) carries the time it was first made, with its age rounded to whole seconds, so it
  // can be a second or more off: it is never used. The server sends the time the request
  // arrived (X-Server-Time) and how long it took (X-Server-Elapsed, e.g. a slow Blob read), so
  // only the network part of the round trip is split in two. Lowest network latency wins.
  clock(response, sent, received) {
    const serverTime = Number(response.headers.get('x-server-time'));
    if (!Number.isFinite(serverTime) || serverTime <= 0) return;
    const cache = (response.headers.get('x-vercel-cache') || '').toUpperCase();
    if (cache === 'HIT' || cache === 'STALE' || Number(response.headers.get('age')) > 0) return;
    const elapsed = Math.max(0, Number(response.headers.get('x-server-elapsed')) || 0);
    const rtt = Math.max(0, received - sent - elapsed);
    this.clockRtt *= 1.05; // Let an old best sample expire slowly.
    if (rtt > this.clockRtt) return;
    this.clockRtt = rtt;
    this.clockOffset = serverTime + elapsed + rtt / 2 - received;
  }
  accept(gallery) {
    if (!gallery || gallery.version !== 1 || gallery.sequence < this.gallery.sequence) return;
    this.loaded = true;
    const firstRestore = this.gallery.sequence === 0 && gallery.sequence > 0;
    // Another screen pressed All clear since the last read.
    if ((gallery.clears ?? 0) > (this.gallery.clears ?? 0) && this.gallery.sequence > 0) this.onClear?.();
    this.gallery = gallery;
    if (firstRestore) this.onRestore();
  }
  // 1.7.0: panel values to keep for the next visit (last save wins on the server).
  // changedAt: when the visitor made the change, in server time; the latest change wins.
  saveView(view, changedAt = Date.now() + this.clockOffset) {
    this.pendingView = view;
    this.pendingViewAt = changedAt;
    if (this.busy) this.again = true;
    else this.sync();
  }
  async flushView() {
    const view = this.pendingView;
    if (!view) return;
    const sent = Date.now();
    let response;
    try {
      response = await fetch('/api/traces', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'view', view, changedAt: this.pendingViewAt }) });
    } catch { throw new Error('Save pending · offline · retrying'); }
    if (permanent(response.status)) { if (this.pendingView === view) this.pendingView = null; return; }
    if (!response.ok) throw new Error('Save pending · retrying');
    this.clock(response, sent, Date.now());
    this.accept(await response.json());
    if (this.pendingView === view) this.pendingView = null;
  }
  async flush() {
    // A delayed panel-value save never holds back the curves.
    let viewError = null;
    await this.flushClear(); // curves drawn after All clear must reach the server after it
    try { await this.flushView(); } catch (error) { viewError = error; }
    while (this.queue.length) {
      const trace = this.queue[0];
      const sent = Date.now();
      let response;
      try {
        response = await fetch('/api/traces', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(trace) });
      } catch { throw new Error('Save pending · offline · retrying'); }
      if (permanent(response.status)) {
        // Drop a rejected trace instead of retrying it forever.
        this.queue.shift();
        this.remember();
        this.ownedIds.delete(trace.id);
        this.rejected = true;
        continue;
      }
      if (!response.ok) throw new Error('Save pending · retrying');
      this.clock(response, sent, Date.now());
      this.accept(await response.json());
      this.queue.shift();
      this.remember();
    }
    if (viewError) throw viewError;
  }
  async sync() {
    if (this.busy || document.hidden) return;
    this.busy = true;
    let saveError = null;
    try {
      do {
        this.again = false;
        try { await this.flush(); } catch (error) { saveError = error; }
      } while ((this.again || this.pendingView || this.pendingClear) && !saveError);
      // Always read the gallery, even while a save is still pending.
      const sent = Date.now();
      const response = await fetch('/api/traces');
      if (!response.ok) throw new Error('Shared gallery offline · retrying');
      this.clock(response, sent, Date.now());
      this.accept(await response.json());
      const note = this.rejected ? ' · one invalid record skipped' : '';
      const shown = this.gallery.figures.reduce((n, f) => n + f.traces.length, 0);
      this.status(saveError ? saveError.message : `Shared gallery · ${shown} curves shown · 8 × 8 view${note}`);
    } catch (error) { this.status(saveError ? saveError.message : error.message); }
    finally {
      this.busy = false;
      // A trace published during the read is sent right away, not on the next tick.
      if (this.again && !saveError) { this.again = false; setTimeout(() => this.sync(), 0); }
    }
  }
  // The shared gallery plus this visitor's unsaved traces, as the server will store them.
  // Showing it while a save is pending keeps the same scene before and after the save,
  // instead of switching to the local-only loop and back.
  optimistic() {
    if (!this.queue.length) return this.gallery;
    const key = `${this.gallery.sequence}|${this.queue.map(t => t.id).join(',')}`;
    if (this.optimisticKey !== key) {
      this.optimisticKey = key;
      this.optimisticGallery = this.queue.reduce((g, t) => appendTrace(g, { ...t, createdAt: t.createdAt ?? Date.now() + this.clockOffset }), this.gallery);
    }
    return this.optimisticGallery;
  }
  display(now) {
    const gallery = this.optimistic();
    // A loaded but empty gallery (nothing saved yet, or after All clear) shows an empty scene.
    // Only an unreachable gallery falls back to the local loop.
    if (!gallery.figures.length) { this.remote = null; return this.loaded ? this.empty() : this.loop; }
    const display = galleryLoop(this.loop, gallery, now, this.ownedIds, this.cache, this.clockOffset, this.anchors);
    this.remote = display.remote ? { epoch: display.epoch, duration: display.duration } : null;
    return display;
  }
  empty() {
    const view = Object.create(this.loop);
    Object.assign(view, { empty: true, figures: [], history: [], revision: -this.gallery.sequence, figureId: 0, layoutRevision: this.gallery.sequence, lastBoundary: -1e30, layoutAt: -1e30 });
    return view;
  }
  // Empty the shared view on every screen. Unsaved traces from before the clear are dropped.
  // 1.8.3: All clear empties this screen at once; the server is told in the background (retried
  // until it succeeds) and every other screen follows when it reads the cleared gallery.
  clearAll() {
    this.gallery = clearGallery(this.gallery);
    this.queue = [];
    this.remember();
    this.pendingClear = true;
    this.status('Shared gallery · clearing every screen…');
    if (this.busy) this.again = true;
    else this.sync();
  }
  async flushClear() {
    if (!this.pendingClear) return;
    let response;
    try { response = await fetch('/api/traces', { method: 'DELETE' }); } catch { throw new Error('All clear pending · offline · retrying'); }
    if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error || 'All clear pending · retrying');
    this.pendingClear = false;
    this.accept(await response.json());
    this.status(`Shared gallery · cleared · ${this.gallery.sequence} changes`);
  }
}
