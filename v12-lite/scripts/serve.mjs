// Static dev server: `npm run dev` serves the source tree, `npm run dev -- --dist` the build.
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';

const dist = process.argv.includes('--dist');
const base = path.resolve(dist ? 'dist' : '.');
const port = Number(process.env.PORT || 5174);
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wav': 'audio/wav', '.svg': 'image/svg+xml' };

http.createServer(async (req, res) => {
  try {
    const name = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    let file = path.resolve(base, '.' + name);
    if (!file.startsWith(base + path.sep) && file !== base) throw Error();
    if ((await stat(file).catch(() => ({ isDirectory: () => false }))).isDirectory()) file += '/index.html';
    if (!dist && ['/vendor/', '/sounds/', '/shaders/', '/fonts/'].some(prefix => name.startsWith(prefix))) file = path.join(base, 'public', name);
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(body);
  } catch {
    res.writeHead(404); res.end('Not found');
  }
}).listen(port, '127.0.0.1', () => console.log(`RhythmicVisual v12-lite: http://127.0.0.1:${port}`));
