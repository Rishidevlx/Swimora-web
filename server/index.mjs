import http from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
import { createSwimoraApiMiddleware } from './apiHandler.mjs';
import { openDatabase, DEFAULT_DB_PATH } from './db/connection.mjs';
import { runMigrationsUp } from './db/migrate.mjs';
import { ensureBootstrapState } from './db/bootstrapAdmin.mjs';
import { runWorkerTick } from './worker/outboxWorker.mjs';

const HOST = process.env.HOST || '0.0.0.0';
const PORT = Number(process.env.PORT || 4174);
const DIST_DIR = resolve(process.cwd(), 'dist');
const EMBEDDED_WORKER = process.env.EMBEDDED_WORKER !== 'false';
const WORKER_INTERVAL_MS = Math.max(10_000, Number(process.env.WORKER_INTERVAL_MS || 30_000));

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
};

const db = openDatabase(DEFAULT_DB_PATH);
runMigrationsUp(db);

// Never ship default passwords; if empty, generate one-time setup token and print to server console
const bootState = ensureBootstrapState(db);
if (bootState.needsBootstrap && bootState.createdToken) {
  console.log(`[SETUP] First-time Super Admin setup token (expires ${bootState.expiresAtUtc}): ${bootState.createdToken}`);
}

const apiMiddleware = createSwimoraApiMiddleware({ db });

function applySecurityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
}

function serveStaticFile(req, res, filePath, reqPath) {
  const stat = statSync(filePath);
  const ext = extname(filePath).toLowerCase();
  const mime = MIME_TYPES[ext] || 'application/octet-stream';

  applySecurityHeaders(res);
  res.setHeader('Content-Type', mime);

  if (reqPath.startsWith('/assets/')) {
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  } else if (ext === '.html') {
    res.setHeader('Cache-Control', 'no-cache');
  } else if (ext === '.mp4' || ext === '.jpg' || ext === '.png' || ext === '.svg' || ext === '.webp') {
    res.setHeader('Cache-Control', 'public, max-age=86400');
  }

  // Support HTTP Byte-Range requests for smooth MP4 streaming across Safari/iOS/Chrome
  const range = req.headers?.range;
  if (range && ext === '.mp4') {
    const match = /^bytes=(\d*)-(\d*)$/.exec(String(range).trim());
    if (match) {
      const start = match[1] ? Number(match[1]) : 0;
      const end = match[2] ? Math.min(Number(match[2]), stat.size - 1) : stat.size - 1;
      if (Number.isFinite(start) && Number.isFinite(end) && start <= end && start < stat.size) {
        res.statusCode = 206;
        res.setHeader('Accept-Ranges', 'bytes');
        res.setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`);
        res.setHeader('Content-Length', end - start + 1);
        if (req.method === 'HEAD') {
          res.end();
          return;
        }
        createReadStream(filePath, { start, end }).pipe(res);
        return;
      }
      res.statusCode = 416;
      res.setHeader('Content-Range', `bytes */${stat.size}`);
      res.end();
      return;
    }
  }

  if (ext === '.mp4') {
    res.setHeader('Accept-Ranges', 'bytes');
  }
  res.statusCode = 200;
  res.setHeader('Content-Length', stat.size);
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  createReadStream(filePath).pipe(res);
}

const server = http.createServer((req, res) => {
  applySecurityHeaders(res);

  apiMiddleware(req, res, () => {
    const reqPath = decodeURIComponent((req.url || '/').split('?')[0]);

    // Never expose internal storage/data/server/env directories
    if (/^\/(storage|data|server|docs|deploy|\.env|\.git)/i.test(reqPath)) {
      res.statusCode = 403;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.end('Forbidden');
      return;
    }

    if (existsSync(DIST_DIR)) {
      const safeRel = normalize(reqPath).replace(/^(\.\.[/\\])+/, '').replace(/^[/\\]+/, '');
      const candidate = resolve(DIST_DIR, safeRel);
      if (
        safeRel &&
        candidate.startsWith(DIST_DIR) &&
        existsSync(candidate) &&
        statSync(candidate).isFile()
      ) {
        serveStaticFile(req, res, candidate, reqPath);
        return;
      }

      // SPA fallback for /staff/* and client routes
      const indexHtml = join(DIST_DIR, 'index.html');
      if (existsSync(indexHtml)) {
        serveStaticFile(req, res, indexHtml, '/index.html');
        return;
      }
    }

    res.statusCode = 404;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ error: 'Not found. Build frontend with npm run build first.' }));
  });
});

let workerTimer = null;
if (EMBEDDED_WORKER) {
  const runTickSafe = () => {
    void runWorkerTick(db).catch((err) => {
      console.error('[WORKER] Tick error:', err?.message || err);
    });
  };
  workerTimer = setInterval(runTickSafe, WORKER_INTERVAL_MS);
  workerTimer.unref?.();
}

server.listen(PORT, HOST, () => {
  console.log(
    `Swimora Website & Pool Operations ERP listening on http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT} (embeddedWorker=${EMBEDDED_WORKER})`
  );
});

let shuttingDown = false;
function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[SERVER] Received ${signal}, shutting down gracefully...`);
  if (workerTimer) clearInterval(workerTimer);
  server.close(() => {
    try {
      db.close();
    } catch {
      // ignore if already closed
    }
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 8000).unref?.();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
