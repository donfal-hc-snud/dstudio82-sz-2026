import { generate, parseRhythm, meters } from './model.js';

// 1.7.0: the panel values chosen last by any visitor (no defaults on a new visit).
// Spectrum resolution and P.y are fixed and not stored. Sound volumes stay per listener.
export const viewRanges = { brightness: [0, 3], opacity: [0, 1], spread: [0, 1200], softness: [0, 1], px: [0, 40], pz: [0, 20] };
export const viewFlags = ['history', 'random', 'invert', 'ortho'];
export function normalizeView(input) {
  if (!input || typeof input !== 'object') return null;
  const view = {};
  for (const [key, [min, max]] of Object.entries(viewRanges)) {
    const value = Number(input[key]);
    if (input[key] !== undefined && input[key] !== null && Number.isFinite(value)) view[key] = Math.min(max, Math.max(min, value));
  }
  for (const key of viewFlags) if (typeof input[key] === 'boolean') view[key] = input[key];
  if (Number.isInteger(input.colorSeed) && input.colorSeed >= 0 && input.colorSeed < 2 ** 32) view.colorSeed = input.colorSeed;
  return Object.keys(view).length ? view : null;
}
// The latest change wins (when the visitor made it, in server time), whatever order the saves arrive in.
export function setView(gallery, view, at) {
  if (!view || (gallery.view?.at ?? -Infinity) > at) return gallery;
  return { ...structuredClone(gallery), view: { ...view, at } };
}

export const emptyGallery = () => ({ version: 1, sequence: 0, figures: [], recentIds: [] });

// One canonical spelling per rhythm, so stored text never carries extra whitespace.
export function normalizeRhythm(text, meter) {
  if (typeof text !== 'string' || !text.trim()) return '';
  return parseRhythm(text, meters[meter]).join(' ');
}

// A figure keeps the sequence of its first trace for life. Older indexes had no
// id, so their oldest visible trace stands in until the figure next changes.
export const figureId = figure => figure.id ?? figure.traces.at(-1)?.sequence ?? 0;

// Archive entries are permanent. Only this small presentation index is bounded.
export function appendTrace(gallery, trace) {
  if (gallery.recentIds.includes(trace.id)) return gallery;
  const next = structuredClone(gallery);
  next.sequence++;
  if (next.figures[0]?.meter !== trace.settings.meter) {
    next.figures.unshift({ id: next.sequence, meter: trace.settings.meter, traces: [] });
  } else if (next.figures[0].id == null) {
    next.figures[0].id = figureId(next.figures[0]);
  }
  next.figures[0].traces.unshift({ ...trace, sequence: next.sequence });
  next.figures[0].traces = next.figures[0].traces.slice(0, 8);
  next.figures = next.figures.slice(0, 8);
  next.recentIds = [trace.id, ...next.recentIds].slice(0, 512);
  next.lastMeter = trace.settings.meter;
  return next;
}

// All clear empties the shared view for every screen. The permanent archive is untouched;
// recentIds stay so a retried pre-clear save is not shown again, and lastMeter survives so the
// next visit still opens on the meter chosen last.
export function clearGallery(gallery) {
  const next = structuredClone(gallery);
  next.sequence++;
  next.lastMeter = gallery.lastMeter ?? gallery.figures[0]?.meter;
  next.figures = [];
  // The panel values (gallery.view) are kept: the next visit opens with them.
  next.clears = (gallery.clears ?? 0) + 1;
  return next;
}

// clockOffset: estimated server Date.now() minus this browser's Date.now(), in ms.
// anchors (optional Map): the start time chosen for each remote front curve. It is fixed the first
// time the curve is shown in front and never moved afterwards, so the ripple and the jing can never
// jump, whatever later clock-offset estimates say.
export function galleryLoop(local, gallery, now, ownedIds, cache, clockOffset = 0, anchors = null) {
  if (!gallery.figures.length) return local;
  const geometry = trace => {
    if (!cache.has(trace.id)) cache.set(trace.id, generate(trace.settings));
    return cache.get(trace.id);
  };
  const figure = item => ({
    id: figureId(item),
    active: geometry(item.traces[0]),
    revision: item.traces[0].sequence,
    history: item.traces.slice(1).map(t => ({ geometry: geometry(t), id: t.sequence }))
  });
  const newest = gallery.figures[0].traces[0];
  const display = Object.create(local);
  Object.assign(display, figure(gallery.figures[0]));
  display.figureId = display.id;
  display.figures = gallery.figures.slice(1).map(figure);
  display.layoutRevision = gallery.sequence;
  display.layoutAt = -1e30;
  const owned = ownedIds.has(newest.id) && newest.id === local.sharedTraceId;
  if (owned) {
    // The visitor's own curve keeps the local clock that also drives its sound,
    // so a confirmed save never restarts the drawing.
    display.epoch = local.epoch;
    display.revealEpoch = local.revealEpoch;
    display.lastBoundary = local.lastBoundary;
  } else {
    // Another screen's curve (or an earlier visit's): drawn and looped like the visitor's own,
    // timed from when it was saved. The start is anchored once per curve and kept for as long
    // as the curve stays in front: refining the server clock offset never moves it.
    let epoch = anchors?.get(newest.id);
    if (epoch === undefined) {
      const age = Math.max(0, (Date.now() + clockOffset - newest.createdAt) / 1000);
      epoch = now - age;
      anchors?.set(newest.id, epoch);
    }
    display.epoch = display.revealEpoch = epoch;
    display.lastBoundary = -1e30;
    display.remote = true;
  }
  const visibleIds = new Set(gallery.figures.flatMap(f => f.traces.map(t => t.id)));
  for (const id of cache.keys()) if (!visibleIds.has(id)) cache.delete(id);
  if (anchors) for (const id of anchors.keys()) if (id !== newest.id) anchors.delete(id);
  return display;
}
