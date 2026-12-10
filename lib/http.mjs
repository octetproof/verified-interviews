// HTTP plumbing: responses (with the Content-Security-Policy), forms, static files, rate limits, the Origin check.
import { randomBytes } from 'node:crypto';
import { createReadStream, realpathSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { extname, join, normalize } from 'node:path';

export function http({ env, HOSTED, PUBLIC_URL, PORT, EDGE, EDGE_FOR_BROWSERS, EDGE_PROXY, ui, site }) {
  // Content-Security-Policy for every page. Scripts run only from this site or with the page's nonce. Octet's collector
  // talks to the edge (https and wss), times round trips to Octet's regional servers (lon1, a.chs1, … under
  // octetproof.com; the collector picks them, so the list can grow) and runs a worker from a blob. Hosted deployments enforce it by default. In report-only mode browsers
  // report what it would block, to /csp-report, which logs it (journalctl -u verified-interviews | grep csp:).
  const CSP_ENFORCE = env.CSP_ENFORCE === undefined ? HOSTED : env.CSP_ENFORCE === '1';
  const edgeOrigins = (() => {
    if (!EDGE_FOR_BROWSERS || EDGE_PROXY) return '';
    const o = new URL(EDGE_FOR_BROWSERS).origin;
    return ` ${o} ${o.replace(/^http/, 'ws')}`;
  })();
  const cspFor = (nonce) =>
    [
      "default-src 'self'",
      `script-src 'self' 'nonce-${nonce}'`,
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob: https://*.googleusercontent.com",
      "font-src 'self'",
      `connect-src 'self'${edgeOrigins} https://*.octetproof.com`,
      "worker-src 'self' blob:",
      "media-src 'self'",
      "object-src 'none'",
      "base-uri 'none'",
      "form-action 'self'",
      "frame-ancestors 'none'",
      'report-uri /csp-report',
    ].join('; ');
  /** A page with its CSP: a fresh nonce on its inline scripts and in the header. */
  const withCsp = (html) => {
    const nonce = randomBytes(16).toString('base64');
    return {
      body: String(html).replaceAll('__CSP_NONCE__', nonce),
      headers: { [CSP_ENFORCE ? 'content-security-policy' : 'content-security-policy-report-only']: cspFor(nonce) },
    };
  };

  // Light rate limits per client address, for the endpoints that cost an Octet challenge or send an invite.
  const hits = new Map();
  setInterval(() => hits.clear(), 10 * 60e3).unref();
  /** The client's address: the socket's, or X-Forwarded-For's last entry when a proxy on this machine (Caddy) sent it. */
  function clientIp(req) {
    const sock = req.socket.remoteAddress ?? '';
    const viaLocalProxy = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(sock);
    return (viaLocalProxy && (req.headers['x-forwarded-for'] ?? '').split(',').at(-1).trim()) || sock;
  }
  function limited(req, key, max) {
    const ip = clientIp(req);
    const k = `${key}|${ip}`;
    const n = (hits.get(k) ?? 0) + 1;
    hits.set(k, n);
    return n > max;
  }

  const send = (res, status, body, type = 'text/html; charset=utf-8', extra = {}) => {
    if (type.startsWith('text/html')) {
      const page = withCsp(body);
      body = page.body;
      extra = { ...page.headers, ...extra };
    }
    res.writeHead(status, {
      'content-type': type,
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'same-origin',
      ...(type.startsWith('text/html') ? { 'x-frame-options': 'DENY' } : {}),
      ...(HOSTED ? { 'strict-transport-security': 'max-age=31536000' } : {}),
      ...extra,
    });
    res.end(body);
    return true;
  };
  const json = (res, body, status = 200) => send(res, status, JSON.stringify(body), 'application/json');
  const redirect = (res, to) => send(res, 303, '', 'text/plain', { location: to });
  const notFound = (res, text = "There's nothing here.") => send(res, 404, ui.messagePage('Not found', text, site));
  async function bodyBytes(req, limit) {
    const chunks = [];
    let size = 0;
    for await (const chunk of req.iterator({ destroyOnReturn: false })) {
      size += chunk.length;
      if (size > limit) {
        req.resume();
        throw Object.assign(new Error('Body too large'), { status: 413 });
      }
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  }
  const form = async (req) => new URLSearchParams((await bodyBytes(req, 100_000)).toString());
  // public/: the front end that isn't code: the landing page (index.html), app.css, images, video, fonts.
  const PUBLIC = fileURLToPath(new URL('../public/', import.meta.url));
  const TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.json': 'application/json',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
    '.ico': 'image/x-icon',
    '.mp4': 'video/mp4',
    '.webm': 'video/webm',
    '.mov': 'video/quicktime',
    '.woff2': 'font/woff2',
    '.woff': 'font/woff',
    '.txt': 'text/plain; charset=utf-8',
    '.pdf': 'application/pdf',
  };
  /** Serve a file from public/, with byte ranges (Safari needs them to play video). Returns false if there's no such file. */
  function serveStatic(req, res, rel) {
    const file = normalize(join(PUBLIC, rel));
    if (!file.startsWith(PUBLIC) || rel.split('/').some((x) => x.startsWith('.'))) return false;
    let st;
    try {
      if (!realpathSync(file).startsWith(PUBLIC)) return false;
      st = statSync(file);
    } catch {
      return false;
    }
    if (!st.isFile()) return false;
    const type = TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream';
    const headers = {
      'content-type': type,
      'accept-ranges': 'bytes',
      'x-content-type-options': 'nosniff',
      'cache-control': !HOSTED || type.startsWith('text/html') ? 'no-cache' : 'public, max-age=300',
      ...(HOSTED ? { 'strict-transport-security': 'max-age=31536000' } : {}),
    };
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
    if (range) {
      const start = range[1] ? Number(range[1]) : Math.max(0, st.size - Number(range[2]));
      const end = range[1] && range[2] ? Math.min(Number(range[2]), st.size - 1) : st.size - 1;
      if (start > end || start >= st.size) {
        res.writeHead(416, { 'content-range': `bytes */${st.size}` });
        return (res.end(), true);
      }
      res.writeHead(206, {
        ...headers,
        'content-range': `bytes ${start}-${end}/${st.size}`,
        'content-length': end - start + 1,
      });
      if (req.method === 'HEAD') return (res.end(), true);
      createReadStream(file, { start, end }).pipe(res);
      return true;
    }
    res.writeHead(200, { ...headers, 'content-length': st.size });
    if (req.method === 'HEAD') return (res.end(), true);
    createReadStream(file).pipe(res);
    return true;
  }

  /** Pass a browser's request to Octet's edge unchanged (EDGE_PROXY mode). */
  async function proxyToEdge(req, res, rest) {
    const headers = {};
    // Preserve the collector's headers while keeping app credentials and proxy-only headers on this hop.
    for (const [name, value] of Object.entries(req.headers)) {
      if (
        ![
          'cookie',
          'authorization',
          'proxy-authorization',
          'host',
          'connection',
          'content-length',
          'accept-encoding',
          'transfer-encoding',
          'upgrade',
          'keep-alive',
          'expect',
          'trailer',
          'te',
          'forwarded',
          'referer',
        ].includes(name) &&
        !name.startsWith('x-forwarded-')
      )
        headers[name] = value;
    }
    const up = await fetch(EDGE + rest, {
      method: req.method,
      headers,
      body: ['GET', 'HEAD'].includes(req.method) ? undefined : await bodyBytes(req, 1024 * 1024),
      redirect: 'error',
      signal: AbortSignal.timeout(30000),
    });
    const out = {};
    up.headers.forEach((v, k) => {
      if (
        !['set-cookie', 'location', 'content-encoding', 'content-length', 'transfer-encoding', 'connection'].includes(k)
      )
        out[k] = v;
    });
    res.writeHead(up.status, out);
    res.end(Buffer.from(await up.arrayBuffer()));
    return true;
  }

  // Forms and API calls are only accepted from this app's own pages. The session cookie is SameSite=Lax, which still
  // lets any other *.octetproof.com site post forms with it.
  const OWN_ORIGINS = new Set([new URL(PUBLIC_URL).origin, ...(HOSTED ? [] : [`http://localhost:${PORT}`])]);
  function fromOwnPage(req) {
    const origin = req.headers.origin;
    if (origin) return OWN_ORIGINS.has(origin);
    try {
      return OWN_ORIGINS.has(new URL(req.headers.referer ?? '').origin);
    } catch {
      return false;
    }
  }

  return { send, json, redirect, notFound, form, serveStatic, proxyToEdge, limited, fromOwnPage, PUBLIC };
}
