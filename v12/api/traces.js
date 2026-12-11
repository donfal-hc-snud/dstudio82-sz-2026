import { meters } from '../src/model.js';
import { normalizeRhythm, normalizeView } from '../src/shared-model.js';
import { clearShared, readGallery, saveTrace, saveView } from '../server/gallery-store.js';

const traceId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function validate(body) {
  if (!body || typeof body.id !== 'string' || !traceId.test(body.id)) throw new Error('Invalid trace ID.');
  const s = body.settings;
  // v12 has flat curves only; helix is accepted from older pages and stored as false.
  if (!s || !Number.isInteger(s.meter) || !meters[s.meter] || (s.helix !== undefined && typeof s.helix !== 'boolean') || typeof s.startRight !== 'boolean') throw new Error('Invalid curve settings.');
  // 1.7.0: each curve is archived with the panel values it was drawn with.
  const view = normalizeView(body.view);
  return { id: body.id, createdAt: Date.now(), settings: {
    meter: s.meter, rhythm: normalizeRhythm(s.rhythm ?? '', s.meter), helix: false, startRight: s.startRight
  }, ...(view ? { view } : {}) };
}

function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return false; // Browsers always send Origin on a cross-document POST.
  try { return new URL(origin).host === req.headers.host; } catch { return false; }
}

// Best effort: each function instance keeps its own window. It slows scripted
// floods; it is not a security boundary.
const windowMs = 60_000, maxPerWindow = 120, hits = new Map();
function limited(req) {
  const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').split(',')[0].trim() || 'unknown';
  const at = Date.now();
  const recent = (hits.get(ip) || []).filter(t => at - t < windowMs);
  recent.push(at);
  hits.set(ip, recent);
  if (hits.size > 5000) for (const [key, list] of hits) if (at - list.at(-1) >= windowMs) hits.delete(key);
  return recent.length > maxPerWindow;
}

export default async function handler(req, res) {
  // X-Server-Time: when the request arrived. X-Server-Elapsed: how long it took to answer (a Blob
  // read can take over a second), so the browser can work out the clock offset precisely.
  const arrived = Date.now();
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Server-Time', String(arrived));
  const stamp = () => res.setHeader('X-Server-Elapsed', String(Date.now() - arrived));
  if (req.method === 'GET') {
    try {
      const gallery = await readGallery();
      stamp();
      res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=3');
      return res.status(200).json(gallery);
    } catch { return res.status(503).json({ error: 'Shared gallery temporarily unavailable.' }); }
  }
  if (req.method !== 'POST' && req.method !== 'DELETE') {
    res.setHeader('Allow', 'GET, POST, DELETE');
    return res.status(405).json({ error: 'Method not allowed.' });
  }
  if (!sameOrigin(req)) return res.status(403).json({ error: 'Invalid origin.' });
  if (limited(req)) {
    res.setHeader('Retry-After', '60');
    return res.status(429).json({ error: 'Too many records. Your browser will retry.' });
  }
  if (req.method === 'DELETE') {
    // All clear: empty the shared view for every screen; archives stay.
    try {
      const gallery = await clearShared();
      stamp();
      return res.status(200).json(gallery);
    } catch { return res.status(503).json({ error: 'All clear delayed. Try again.' }); }
  }
  let trace, body;
  try {
    if (Number(req.headers['content-length']) > 12000) throw new Error('Input too large.');
    body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
    if (body && body.kind === 'view') {
      // 1.7.0: the panel values chosen last; archived, and opened by the next visit.
      const view = normalizeView(body.view);
      if (!view) throw new Error('Invalid panel values.');
      try {
        const gallery = await saveView(view, body.changedAt);
        stamp();
        return res.status(200).json(gallery);
      } catch { return res.status(503).json({ error: 'Saving delayed. Your browser will retry.' }); }
    }
    trace = validate(body);
  } catch (error) { return res.status(400).json({ error: error.message }); }
  try {
    const gallery = await saveTrace(trace);
    stamp();
    return res.status(200).json(gallery);
  } catch { return res.status(503).json({ error: 'Saving delayed. Your browser will retry.' }); }
}
