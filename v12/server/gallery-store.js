import { get, put, BlobPreconditionFailedError } from '@vercel/blob';
import { appendTrace, clearGallery, emptyGallery, setView } from '../src/shared-model.js';

const prefix = process.env.VERCEL_ENV === 'preview' ? 'preview/' : '';
const indexPath = `${prefix}gallery/index.json`;
const options = { access: 'private', addRandomSuffix: false, contentType: 'application/json' };

export async function readJson(path) {
  const result = await get(path, { access: 'private', useCache: false });
  if (!result) return null;
  return { value: await new Response(result.stream).json(), etag: result.blob.etag.replace(/^W\//, '') };
}

export async function readGallery() {
  return (await readJson(indexPath))?.value ?? emptyGallery();
}

// Rewrite the index with the same optimistic-concurrency loop as saveTrace.
async function updateIndex(change) {
  for (let attempt = 0; attempt < 12; attempt++) {
    const current = await readJson(indexPath);
    const gallery = current?.value ?? emptyGallery();
    const next = change(gallery);
    if (next === gallery) return gallery;
    try {
      await put(indexPath, JSON.stringify(next), { ...options, ...(current ? { ifMatch: current.etag } : {}) });
      return next;
    } catch (error) {
      const conflict = error instanceof BlobPreconditionFailedError || /already exists|rate.?limit/i.test(error.message);
      if (!conflict) throw error;
      await new Promise(resolve => setTimeout(resolve, 150 + Math.random() * 350));
    }
  }
  throw new Error('Gallery is busy. Retry.');
}

export async function clearShared() {
  return updateIndex(clearGallery);
}

// 1.7.0: panel values. Every save is archived for good (archive/views/), and the index keeps the
// latest change for the next visit. Concurrent visitors retry against the new index like saveTrace.
export async function saveView(view, changedAt) {
  // When the visitor changed it (server time, sent by the browser), never later than now.
  const at = Number.isFinite(changedAt) ? Math.min(changedAt, Date.now()) : Date.now();
  await put(`${prefix}archive/views/${at}-${Math.random().toString(36).slice(2, 10)}.json`, JSON.stringify({ at, view }), options);
  return updateIndex(gallery => setView(gallery, view, at));
}

export async function saveTrace(input) {
  const archivePath = `${prefix}archive/${input.id}.json`;
  let archived = await readJson(archivePath);
  if (!archived) {
    try {
      await put(archivePath, JSON.stringify(input), options);
      archived = { value: input };
    } catch (error) {
      archived = await readJson(archivePath);
      if (!archived) throw error;
    }
  }
  const trace = archived.value;
  // Concurrent visitors retry against the new index, never overwrite it.
  return updateIndex(gallery => appendTrace(gallery, trace));
}
