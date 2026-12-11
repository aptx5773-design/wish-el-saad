'use strict';

const http = require('node:http');
const https = require('node:https');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname);
const publicImages = path.join(root, 'public', 'images');
const port = 8080;
const bindHost = process.env.WESH_BIND_HOST || '0.0.0.0';
const allowedHosts = new Set((process.env.WESH_ALLOWED_HOSTS || 'localhost,127.0.0.1,::1,192.168.100.21')
  .split(',').map(host => host.trim().toLowerCase().replace(/^\[|\]$/g, '')).filter(Boolean));
const allowedRootFiles = new Set(['/index.html', '/style.css', '/menu.js', '/image-credits.html']);
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon'
};
const rateWindowMs = 60_000;
const maxRequestsPerWindow = 180;
const rateLimits = new Map();
let lastRateCleanup = 0;

function setSecurityHeaders(req, res) {
  res.setHeader('Content-Security-Policy', "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self'; font-src 'self'");
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
  if (req.socket.encrypted && process.env.WESH_HSTS_ENABLED === '1') res.setHeader('Strict-Transport-Security', 'max-age=31536000');
}

function isAllowedHost(header) {
  if (typeof header !== 'string' || !header || header.length > 255 || /[\s,@\\/]/.test(header)) return false;
  let parsed;
  try { parsed = new URL(`http://${header}`); } catch { return false; }
  if (parsed.username || parsed.password || parsed.pathname !== '/' || parsed.search || parsed.hash) return false;
  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  return allowedHosts.has(hostname);
}

function send(res, status, message, extraHeaders = {}) {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', ...extraHeaders });
  res.end(message);
}

function isRateLimited(req, now) {
  if (now - lastRateCleanup >= rateWindowMs) {
    for (const [address, entry] of rateLimits) {
      if (now - entry.start >= rateWindowMs) rateLimits.delete(address);
    }
    lastRateCleanup = now;
  }

  const key = req.socket.remoteAddress || 'unknown';
  let record = rateLimits.get(key);
  if (!record) {
    if (rateLimits.size >= 4096) return true;
    record = { start: now, count: 0 };
    rateLimits.set(key, record);
  } else if (now - record.start >= rateWindowMs) {
    record = { start: now, count: 0 };
    rateLimits.set(key, record);
  }
  record.count += 1;
  if (record.count === maxRequestsPerWindow + 1) console.warn('Rate limit exceeded for a client.');
  return record.count > maxRequestsPerWindow;
}

function hasRequestBody(req) {
  if (req.headers['transfer-encoding']) return true;
  if (req.headers['content-length'] === undefined) return false;
  const length = Number(req.headers['content-length']);
  return !Number.isSafeInteger(length) || length !== 0;
}

function handleRequest(req, res) {
  setSecurityHeaders(req, res);

  if (isRateLimited(req, Date.now())) {
    return send(res, 429, 'Too many requests', { 'Retry-After': '60', Connection: 'close' });
  }
  if (hasRequestBody(req)) return send(res, 413, 'Request body not supported', { Connection: 'close' });
  if (!isAllowedHost(req.headers.host)) {
    if (rateLimits.get(req.socket.remoteAddress)?.count === 1) console.warn('Rejected request with an unapproved Host header.');
    return send(res, 400, 'Bad request', { Connection: 'close' });
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return send(res, 405, 'Method not allowed', { Allow: 'GET, HEAD' });
  }

  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  } catch {
    return send(res, 400, 'Bad request');
  }
  if (pathname === '/') pathname = '/index.html';
  if (pathname.includes('\0') || pathname.split('/').some(part => part.startsWith('.'))) {
    return send(res, 404, 'Not found');
  }

  let target;
  let containmentRoot;
  if (pathname.startsWith('/images/')) {
    const relative = pathname.slice('/images/'.length);
    target = path.resolve(publicImages, relative);
    containmentRoot = publicImages;
    if (!target.startsWith(publicImages + path.sep)) return send(res, 404, 'Not found');
  } else {
    if (!allowedRootFiles.has(pathname)) return send(res, 404, 'Not found');
    containmentRoot = root;
    target = path.resolve(root, `.${pathname}`);
  }

  fs.realpath(target, (realpathError, realTarget) => {
    if (realpathError || !realTarget.startsWith(containmentRoot + path.sep)) return send(res, 404, 'Not found');
    fs.stat(realTarget, (error, info) => {
      if (error || !info.isFile()) return send(res, 404, 'Not found');
      const contentType = mime[path.extname(realTarget).toLowerCase()];
      if (!contentType) return send(res, 404, 'Not found');
      res.writeHead(200, {
        'Content-Type': contentType,
        'Content-Length': info.size,
        'Cache-Control': 'no-cache'
      });
      if (req.method === 'HEAD') return res.end();
      const stream = fs.createReadStream(realTarget);
      stream.on('error', () => {
        if (!res.headersSent) send(res, 500, 'Internal server error');
        else res.destroy();
      });
      stream.pipe(res);
    });
  });
}

const tlsKeyPath = process.env.WESH_TLS_KEY_PATH;
const tlsCertPath = process.env.WESH_TLS_CERT_PATH;
if (Boolean(tlsKeyPath) !== Boolean(tlsCertPath)) {
  console.error('لـ HTTPS، اضبط WESH_TLS_KEY_PATH وWESH_TLS_CERT_PATH معاً.');
  process.exit(1);
}
if (process.env.WESH_HSTS_ENABLED === '1' && !tlsKeyPath) {
  console.error('لا يمكن تفعيل HSTS قبل إعداد HTTPS بشهادة.');
  process.exit(1);
}
const server = tlsKeyPath
  ? https.createServer({ minVersion: 'TLSv1.2', key: fs.readFileSync(path.resolve(tlsKeyPath)), cert: fs.readFileSync(path.resolve(tlsCertPath)) }, handleRequest)
  : http.createServer(handleRequest);
server.requestTimeout = 30_000;
server.headersTimeout = 10_000;
server.keepAliveTimeout = 5_000;
server.maxRequestsPerSocket = 100;

server.on('checkContinue', (req, res) => {
  setSecurityHeaders(req, res);
  if (isRateLimited(req, Date.now())) return send(res, 429, 'Too many requests', { 'Retry-After': '60', Connection: 'close' });
  return send(res, 413, 'Request body not supported', { Connection: 'close' });
});

server.on('error', error => {
  if (error.code === 'EADDRINUSE') console.error('المنفذ 8080 مستخدم بالفعل. أوقف الخادم الآخر ثم أعد npm start.');
  else console.error('تعذر تشغيل الخادم.');
  process.exitCode = 1;
});

server.listen(port, bindHost, () => {
  const protocol = tlsKeyPath ? 'https' : 'http';
  console.log(`وش السعد يعمل على ${protocol}://${bindHost}:${port}`);
});
