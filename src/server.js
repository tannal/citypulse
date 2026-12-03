/**
 * CityPulse Read-Only HTTP Server
 * Pure Markdown + Git -> Web Product. Zero write endpoints; writes happen off-platform via community trust + Git.
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');
const store = require('./store');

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
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(data, null, 2));
}

function serveStatic(res, reqPath) {
  const safePath = reqPath === '/' ? '/index.html' : reqPath;
  const fullPath = path.join(PUBLIC_DIR, path.normalize(safePath));
  if (!fullPath.startsWith(PUBLIC_DIR) || !fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
    res.writeHead(200, { 'Content-Type': MIME['.html'] });
    fs.createReadStream(path.join(PUBLIC_DIR, 'index.html')).pipe(res);
    return;
  }
  const ext = path.extname(fullPath);
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
  fs.createReadStream(fullPath).pipe(res);
}

const server = http.createServer((req, res) => {
  if (req.method !== 'GET') {
    return sendJson(res, 405, { error: 'Read-only product. Writes are managed off-platform via Git.' });
  }

  const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = parsedUrl.pathname;

  try {
    if (pathname === '/api/cities' || pathname === '/api/cities.json') {
      return sendJson(res, 200, {
        mode: 'read_only',
        cities: store.listCities(),
        roadmap_total_cities: 693,
      });
    }

    const cityMatch = pathname.match(/^\/api\/cities\/([a-z0-9_-]+?)(?:\.json)?$/);
    if (cityMatch) {
      const city = store.loadCity(cityMatch[1]);
      if (!city) return sendJson(res, 404, { error: 'City not found' });
      return sendJson(res, 200, city);
    }

    if (pathname === '/api/git/history' || pathname === '/api/git-history.json') {
      const limit = Number(parsedUrl.searchParams.get('limit') || 20);
      return sendJson(res, 200, { commits: store.getGitHistory(limit) });
    }

    return serveStatic(res, pathname);
  } catch (err) {
    return sendJson(res, 500, { error: err.message || 'Internal Server Error' });
  }
});

if (require.main === module) {
  server.listen(PORT, '127.0.0.1', () => {
    console.log(`CityPulse (Read-Only) running at http://127.0.0.1:${PORT}`);
  });
}

module.exports = server;
