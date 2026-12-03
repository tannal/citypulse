/**
 * CityPulse HTTP Server
 * Zero-dependency Node.js server backed directly by the Markdown + Git filesystem engine.
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');
const store = require('./store');
const { parseAtlasMarkdown } = require('./atlasParser');

const PORT = Number(process.env.PORT || 3717);
const PUBLIC_DIR = path.resolve(__dirname, '..', 'public');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.md': 'text/markdown; charset=utf-8',
};

function sendJson(res, status, data) {
  const body = JSON.stringify(data, null, 2);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let buf = '';
    req.on('data', (chunk) => {
      buf += chunk;
      if (buf.length > 2 * 1024 * 1024) {
        reject(new Error('Payload too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!buf) return resolve({});
      try {
        resolve(JSON.parse(buf));
      } catch (err) {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function serveStatic(res, reqPath) {
  const safePath = reqPath === '/' ? '/index.html' : reqPath;
  const fullPath = path.join(PUBLIC_DIR, path.normalize(safePath));
  if (!fullPath.startsWith(PUBLIC_DIR) || !fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
    const indexFallback = path.join(PUBLIC_DIR, 'index.html');
    if (fs.existsSync(indexFallback)) {
      res.writeHead(200, { 'Content-Type': MIME['.html'] });
      fs.createReadStream(indexFallback).pipe(res);
      return;
    }
    res.writeHead(404);
    res.end('Not found');
    return;
  }
  const ext = path.extname(fullPath);
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
  fs.createReadStream(fullPath).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = parsedUrl.pathname;

  try {
    // GET /api/cities
    if (req.method === 'GET' && pathname === '/api/cities') {
      return sendJson(res, 200, {
        cities: store.listCities(),
        roadmap_total_cities: 693,
      });
    }

    // GET /api/cities/:cityId
    const cityMatch = pathname.match(/^\/api\/cities\/([a-z0-9_-]+)$/);
    if (req.method === 'GET' && cityMatch) {
      const city = store.loadCity(cityMatch[1]);
      if (!city) return sendJson(res, 404, { error: 'City not found' });
      return sendJson(res, 200, city);
    }

    // POST /api/cities/:cityId/:kind (jobs | housing | life)
    const postMatch = pathname.match(/^\/api\/cities\/([a-z0-9_-]+)\/(jobs|housing|life)$/);
    if (req.method === 'POST' && postMatch) {
      const body = await readJsonBody(req);
      const result = store.createPost({
        cityId: postMatch[1],
        zoneId: body.zoneId,
        kind: postMatch[2],
        payload: body,
      });
      return sendJson(res, 201, result);
    }

    // POST /api/ingest/preview
    if (req.method === 'POST' && pathname === '/api/ingest/preview') {
      const body = await readJsonBody(req);
      const parsed = parseAtlasMarkdown(body.rawMarkdown || '');
      return sendJson(res, 200, parsed);
    }

    // POST /api/ingest
    if (req.method === 'POST' && pathname === '/api/ingest') {
      const body = await readJsonBody(req);
      if (!body.cityId || !body.rawMarkdown) {
        return sendJson(res, 400, { error: 'cityId and rawMarkdown are required' });
      }
      const result = store.ingestZoneMarkdown(body);
      return sendJson(res, 201, result);
    }

    // GET /api/git/history
    if (req.method === 'GET' && pathname === '/api/git/history') {
      const limit = Number(parsedUrl.searchParams.get('limit') || 15);
      return sendJson(res, 200, { commits: store.getGitHistory(limit) });
    }

    // Static assets
    if (req.method === 'GET') {
      return serveStatic(res, pathname);
    }

    sendJson(res, 404, { error: 'Route not found' });
  } catch (err) {
    sendJson(res, 500, { error: err.message || 'Internal Server Error' });
  }
});

if (require.main === module) {
  server.listen(PORT, '127.0.0.1', () => {
    console.log(`CityPulse running at http://127.0.0.1:${PORT}`);
    console.log(`Storage engine: ${store.DATA_DIR} (Markdown + Git)`);
  });
}

module.exports = server;
