// Verified Interviews: booking links (like Calendly) for interviews where joining the call needs a location check.
// Recruiters sign up with Google and share their booking link. Candidates book, get a normal calendar invite, and when
// they join, scan a QR code with their phone: Octet checks the phone and the computer, and only if both are in an
// allowed country, in the same one, the computer goes straight into the Google Meet call. A VPN doesn't fail the check:
// Octet's VPN flag is shown to the recruiter, who can ask the candidate to turn it off.
//
//   Locally: ./local.sh (see README). On a server: deploy/setup.sh.
//   Env: PORT, PUBLIC_URL, OCTET_EDGE_URL, OCTET_READ_TOKEN, COLLECTOR_DIR, DATA_FILE, GOOGLE_CLIENT_FILE,
//        GOOGLE_REDIRECT_URI, SESSION_SECRET, HOSTED=1 (public server), MOCK_OCTET=1 (rehearsal), EDGE_PROXY=1 (tunnel),
//        CSP_ENFORCE=1 (enforce the Content-Security-Policy; otherwise report only)
import { randomBytes } from 'node:crypto';
import { createReadStream, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { createServer } from 'node:http';
import QRCode from 'qrcode';
import { sessions } from './lib/auth.mjs';
import { google as googleApp, ics } from './lib/google.mjs';
import { mockOctet, realOctet, sessionRefFor } from './lib/octet.mjs';
import { lfaFromEnv, lfaProblem } from './lib/lfa.mjs';
import { countryName, evaluate, precheckComputer, SANCTIONED } from './lib/rules.mjs';
import { freeSlots } from './lib/slots.mjs';
import { newRecruiter, openStore, token } from './lib/store.mjs';
import * as ui from './lib/ui.mjs';

const env = process.env;
const PORT = Number(env.PORT ?? 3001);
const PUBLIC_URL = (env.PUBLIC_URL ?? `http://localhost:${PORT}`).replace(/\/$/, '');
const HOSTED = Boolean(env.HOSTED);
const MOCK = Boolean(env.MOCK_OCTET);
const EDGE = env.OCTET_EDGE_URL ?? '';
if (!MOCK && !EDGE) throw new Error('OCTET_EDGE_URL is not set (or run with MOCK_OCTET=1)');
// EDGE_PROXY=1: browsers reach Octet's edge through this app at /edge, so one tunnel address serves both (local only).
const EDGE_PROXY = Boolean(env.EDGE_PROXY);
const EDGE_FOR_BROWSERS = EDGE_PROXY ? `${PUBLIC_URL}/edge` : EDGE;

// Content-Security-Policy for every page. Scripts run only from this site or with the page's nonce. Octet's collector
// talks to the edge (https and wss), times round trips to Octet's regional servers (lon1, a.chs1, … under
// octetproof.com; the collector picks them, so the list can grow) and runs a worker from a blob. CSP_ENFORCE=1 enforces it; otherwise browsers only
// report what it would block, to /csp-report, which logs it (journalctl -u verified-interviews | grep csp:).
const CSP_ENFORCE = env.CSP_ENFORCE === '1';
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
const octet = MOCK ? mockOctet() : realOctet(env.OCTET_READ_TOKEN);
const collector = MOCK ? null : readFileSync(`${env.COLLECTOR_DIR}/octet-collector.js`);
const sri = MOCK ? null : readFileSync(`${env.COLLECTOR_DIR}/octet-collector.js.sri`, 'utf8').trim();
const collectorTag = MOCK ? '' : `<script src="/octet-collector.js" integrity="${ui.esc(sri)}" crossorigin="anonymous"></script>`;
const store = openStore(env.DATA_FILE ?? new URL('./.local/data.json', import.meta.url).pathname);
// Google's OAuth client: GOOGLE_CLIENT_ID + GOOGLE_CLIENT_SECRET, or the JSON file downloaded from Google Cloud.
const GOOGLE_CLIENT =
  env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
    ? { web: { client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET } }
    : env.GOOGLE_CLIENT_FILE
      ? JSON.parse(readFileSync(env.GOOGLE_CLIENT_FILE, 'utf8'))
      : null;
// Locally, Google sign-in always comes back to localhost: Google only accepts redirect addresses registered in advance,
// and a tunnel's address changes every run.
const google = googleApp({ store, publicUrl: PUBLIC_URL, client: GOOGLE_CLIENT, redirectUri: env.GOOGLE_REDIRECT_URI ?? `http://localhost:${PORT}/auth/google/callback` });
const auth = sessions(env.SESSION_SECRET || store.data.secret, { secure: HOSTED });
// Without Google (local rehearsals), recruiters sign in with just a name and email. Never on a public server.
const LOCAL_SIGNIN = !HOSTED && (!google.configured || Boolean(env.DEV_LOGIN));
// The phone check is Octet Browser on the phone (scan a QR code, no app). Recruiters can also require Octet LFA, the
// Octet Location app (hardware-attested), when its client is configured: needsApp(recruiter).
// The candidate id key: LFA_USER_KEY on a server (setup.sh), else the session secret (local runs keep it in data.json).
const LFA = lfaFromEnv({ ...env, LFA_USER_KEY: env.LFA_USER_KEY || env.SESSION_SECRET || store.data.secret }, PUBLIC_URL);
const lfaLogins = new Map(); // LFA state -> { visitId, nonce, verifier, country, laptop, created }
const site = { hosted: HOSTED, mock: MOCK, googleSignIn: google.configured, localSignIn: LOCAL_SIGNIN, lfa: Boolean(LFA) };
/** This recruiter's interviews need the Octet Location app (LFA) for the phone check. */
const needsApp = (r) => Boolean(LFA && r?.requireApp);

const QR_SECONDS = 60;
const EARLY_MIN = 15; // candidates can join from 15 minutes before the start...
const LATE_MIN = 10; // ...to 10 minutes after it

// Join attempts live in memory: a visit = one open join page (its computer check); an attempt = one QR code (its phone check).
const visits = new Map();
const attempts = new Map();
setInterval(() => {
  const old = Date.now() - 30 * 60e3;
  for (const [id, v] of visits) if (v.created < old) visits.delete(id);
  for (const [id, a] of attempts) if (a.created < old) attempts.delete(id);
  for (const [id, l] of lfaLogins) if (l.created < old) lfaLogins.delete(id);
}, 60e3).unref();

// Retention: bookings (with their checks and Octet's signed verdicts) and outbox messages are deleted this many days
// after the interview, as the privacy page says. Runs at startup and every 6 hours.
const RETENTION_DAYS = Number(env.RETENTION_DAYS ?? 90);
function purgeOld() {
  const cutoff = Date.now() - RETENTION_DAYS * 864e5;
  const before = { bookings: store.data.bookings.length, outbox: store.data.outbox.length };
  store.data.bookings = store.data.bookings.filter((b) => Date.parse(b.end) >= cutoff);
  store.data.outbox = store.data.outbox.filter((m) => Date.parse(m.at) >= cutoff);
  const gone = { bookings: before.bookings - store.data.bookings.length, outbox: before.outbox - store.data.outbox.length };
  if (gone.bookings || gone.outbox) {
    store.save();
    console.log(`retention: deleted ${gone.bookings} bookings and ${gone.outbox} outbox messages older than ${RETENTION_DAYS} days`);
  }
}
purgeOld();
setInterval(purgeOld, 6 * 3600e3).unref();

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

const ownerOf = (b) => store.recruiter((r) => r.id === b.recruiterId);
const slotsFor = async (r) =>
  freeSlots(r, store.bookingsOf(r), { busy: await google.for(r).busy(Date.now(), Date.now() + 15 * 864e5) });

function joinWindow(b) {
  if (b.cancelled) return { ok: false, message: 'This interview was cancelled.' };
  const start = Date.parse(b.start);
  const opens = start - EARLY_MIN * 60e3;
  const closes = start + LATE_MIN * 60e3;
  if (b.openNow || (Date.now() >= opens && Date.now() <= closes)) return { ok: true };
  if (Date.now() < opens) return { ok: false, message: `You can join from ${EARLY_MIN} minutes before the start.`, opens };
  return { ok: false, message: 'The time to join this interview has passed. Contact the recruiter.' };
}

const brief = (v) => v && { country: v.country, geofence: v.geofence, claimedRegion: v.claimedRegion, confidence: v.confidence, alarm: v.alarm, deviceKey: v.deviceKey, kid: v.kid, at: v.at, method: v.method };

/** Record a check's outcome on the booking (with the signed verdicts), notify on failure, and return it. */
function recordCheck(visit, { phone, laptop, result, tokens }) {
  const b = store.booking((x) => x.id === visit.bookingId);
  const r = ownerOf(b);
  const record = { at: new Date().toISOString(), mode: visit.mode, ...result, policy: r.policy, phone: brief(phone), laptop: brief(laptop), tokens };
  (b.checks ??= []).push(record);
  if (visit.mode === 'join') {
    if (result.pass) b.status = 'verified';
    else if (b.status !== 'verified') b.status = 'failed';
    if (!result.pass) {
      store.send({
        recruiterId: r.id,
        to: r.email,
        subject: `Location check failed: ${b.name}`,
        body: `${b.name} tried to join and the location check failed: ${result.detail}\n\nDetails: ${PUBLIC_URL}/app/interviews/${b.id}`,
      });
    }
  }
  store.save();
  visit.result = result;
  visit.country = result.pass ? phone?.country ?? laptop?.country : undefined;
  visit.state = result.pass ? 'pass' : 'fail';
  console.log(`check ${b.id} (${visit.mode}): ${result.pass ? 'PASS' : `FAIL ${result.reason}`} phone=${phone?.country}/${phone?.alarm}${phone?.method === 'lfa' ? '/lfa' : ''} computer=${laptop?.country}/${laptop?.alarm}`);
  return result;
}

const safe = (p) => p.catch((err) => (console.error('octet:', err.message), null));

/** Octet Browser on both devices: phone and computer verdicts → pass or fail. */
async function check(visit, attempt) {
  const r = ownerOf(store.booking((x) => x.id === visit.bookingId));
  const [phone, laptop] = await Promise.all([safe(octet.verdict(attempt.sessionRef)), safe(octet.verdict(visit.laptopRef))]);
  return recordCheck(visit, { phone, laptop, result: evaluate(phone, laptop, r.policy), tokens: { phone: phone?.token ?? null, laptop: laptop?.token ?? null } });
}

// ---------------------------------------------------------------- HTTP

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
};
const json = (res, body, status = 200) => send(res, status, JSON.stringify(body), 'application/json');
const redirect = (res, to) => send(res, 303, '', 'text/plain', { location: to });
const notFound = (res, text = "There's nothing here.") => send(res, 404, ui.messagePage('Not found', text, site));
const form = (req) =>
  new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (c) => {
      raw += c;
      if (raw.length > 1e5) reject(new Error('too large'));
    });
    req.on('end', () => resolve(new URLSearchParams(raw)));
  });
const ZONES = ['UTC', ...(Intl.supportedValuesOf?.('timeZone') ?? [])];

// public/: the front end that isn't code: the landing page (index.html), app.css, images, video, fonts.
const PUBLIC = new URL('./public/', import.meta.url).pathname;
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.ico': 'image/x-icon',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.woff2': 'font/woff2', '.woff': 'font/woff', '.txt': 'text/plain; charset=utf-8', '.pdf': 'application/pdf',
};
/** Serve a file from public/, with byte ranges (Safari needs them to play video). Returns false if there's no such file. */
function serveStatic(req, res, rel) {
  const file = normalize(join(PUBLIC, rel));
  if (!file.startsWith(PUBLIC) || rel.split('/').some((x) => x.startsWith('.'))) return false;
  let st;
  try {
    st = statSync(file);
  } catch {
    return false;
  }
  if (!st.isFile()) return false;
  const type = TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream';
  const headers = { 'content-type': type, 'accept-ranges': 'bytes', 'x-content-type-options': 'nosniff', 'cache-control': !HOSTED || type.startsWith('text/html') ? 'no-cache' : 'public, max-age=300', ...(HOSTED ? { 'strict-transport-security': 'max-age=31536000' } : {}) };
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
  if (range) {
    const start = range[1] ? Number(range[1]) : Math.max(0, st.size - Number(range[2]));
    const end = range[1] && range[2] ? Math.min(Number(range[2]), st.size - 1) : st.size - 1;
    if (start > end || start >= st.size) {
      res.writeHead(416, { 'content-range': `bytes */${st.size}` });
      return res.end(), true;
    }
    res.writeHead(206, { ...headers, 'content-range': `bytes ${start}-${end}/${st.size}`, 'content-length': end - start + 1 });
    if (req.method === 'HEAD') return res.end(), true;
    createReadStream(file, { start, end }).pipe(res);
    return true;
  }
  res.writeHead(200, { ...headers, 'content-length': st.size });
  if (req.method === 'HEAD') return res.end(), true;
  createReadStream(file).pipe(res);
  return true;
}

/** Pass a browser's request to Octet's edge unchanged (EDGE_PROXY mode). */
async function proxyToEdge(req, res, rest) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const headers = { ...req.headers };
  for (const h of ['host', 'connection', 'content-length', 'accept-encoding']) delete headers[h];
  const up = await fetch(EDGE + rest, { method: req.method, headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks), signal: AbortSignal.timeout(30000) });
  const out = {};
  up.headers.forEach((v, k) => {
    if (!['content-encoding', 'content-length', 'transfer-encoding', 'connection'].includes(k)) out[k] = v;
  });
  res.writeHead(up.status, out);
  res.end(Buffer.from(await up.arrayBuffer()));
}

/** Sign a Google account in, creating the recruiter on first sign-in (that is the sign-up). */
function signInRecruiter(res, { sub, email, name, picture, refreshToken }) {
  let r = store.recruiter((x) => (sub && x.sub === sub) || x.email.toLowerCase() === email.toLowerCase());
  if (!r) {
    r = newRecruiter({ sub, email, name, picture, tz: 'America/New_York' });
    r.slug = store.uniqueSlug(r.name);
    store.data.recruiters.push(r);
  }
  Object.assign(r, { sub: sub ?? r.sub, email, picture: picture ?? r.picture });
  if (refreshToken) r.google = { refreshToken, problem: null };
  store.save();
  auth.signIn(res, r.id);
  return r;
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

// The sign-in page shows only these messages, chosen by code, never text taken from the address.
const SIGNIN_ERRORS = {
  cancelled: 'Google sign-in was cancelled.',
  expired: 'That sign-in expired. Try again.',
  google: "Google sign-in didn't finish. Try again.",
  scopes: "Google didn't grant every permission the app needs (calendar events, free/busy, Meet rooms). Sign in again and leave every box ticked.",
  'no-calendar': "Google didn't return calendar access. Remove Verified Interviews from your Google account's third-party access, then sign in again.",
  email: 'Enter an email address.',
};
const signinError = (code) => `/signin?error=${code}`;

async function handle(req, res) {
  const url = new URL(req.url, 'http://x');
  if (EDGE_PROXY && (url.pathname === '/edge' || url.pathname.startsWith('/edge/'))) {
    return proxyToEdge(req, res, url.pathname.slice('/edge'.length) + url.search);
  }
  const path = url.pathname;
  const q = url.searchParams;
  const me = (() => {
    const id = auth.who(req);
    return id ? store.recruiter((r) => r.id === id) : null;
  })();
  const m = (re) => re.exec(path);
  let p;

  // ---- recruiter area: signed in only
  if (path.startsWith('/app') && !me) return redirect(res, `/signin?next=${encodeURIComponent(path)}`);

  if (req.method === 'GET' || req.method === 'HEAD') {
    if (path === '/') {
      // The landing page is a static file; its inline scripts get this response's nonce.
      try {
        return send(res, 200, readFileSync(join(PUBLIC, 'index.html'), 'utf8').replace(/<script(?=[\s>])/g, '<script nonce="__CSP_NONCE__"'), 'text/html; charset=utf-8', { 'cache-control': 'no-cache' });
      } catch {}
    }
    if (path.startsWith('/static/') && serveStatic(req, res, decodeURIComponent(path.slice('/static/'.length)))) return;
    if (path === '/privacy') return send(res, 200, ui.privacyPage(site));
    if (path === '/terms') return send(res, 200, ui.termsPage(site));
    if (path === '/octet-collector.js' && collector) return send(res, 200, collector, 'text/javascript', { 'cache-control': 'public, max-age=3600' });
    if (path === '/signin') {
      if (me) return redirect(res, me.setUp ? '/app' : '/app/setup');
      return send(res, 200, ui.signInPage({ site, error: SIGNIN_ERRORS[q.get('error')] ?? null }));
    }
    if (path === '/auth/google') {
      if (!google.configured) return redirect(res, '/signin');
      const state = token(16);
      auth.setState(res, state);
      return redirect(res, google.authUrl(state));
    }
    if (path === '/auth/google/callback') {
      if (q.get('error')) return redirect(res, signinError('cancelled'));
      if (!auth.checkState(req, q.get('state') ?? '')) return redirect(res, signinError('expired'));
      let who;
      try {
        who = await google.finishAuth(q.get('code'));
      } catch (err) {
        console.error(err.message);
        return redirect(res, signinError(/didn't grant/.test(err.message) ? 'scopes' : 'google'));
      }
      const existing = store.recruiter((x) => (who.sub && x.sub === who.sub) || x.email.toLowerCase() === who.email.toLowerCase());
      if (!who.refreshToken && !existing?.google?.refreshToken) {
        return redirect(res, signinError('no-calendar'));
      }
      const r = signInRecruiter(res, who);
      google.remember(r, who.accessToken, who.expiresIn);
      return redirect(res, r.setUp ? '/app' : '/app/setup');
    }

    // recruiter app
    if (path === '/app') {
      const list = store.bookingsOf(me);
      return send(res, 200, ui.dashboardPage({ me, bookings: list, publicUrl: PUBLIC_URL, connected: google.for(me).connected, site }));
    }
    if (path === '/app/setup') return send(res, 200, ui.setupPage({ me, zones: ZONES, publicUrl: PUBLIC_URL, site, sanctioned: SANCTIONED }));
    if (path === '/app/outbox') return send(res, 200, ui.outboxPage({ me, mail: store.data.outbox.filter((x) => x.recruiterId === me.id), site }));
    if ((p = m(/^\/app\/interviews\/([\w-]+)$/))) {
      const b = store.booking((x) => x.id === p[1] && x.recruiterId === me.id);
      if (!b) return notFound(res);
      const participants = await google.for(me).participants(b);
      return send(res, 200, ui.interviewPage({ me, b, participants, publicUrl: PUBLIC_URL, site }));
    }
    if ((p = m(/^\/host\/([\w-]+)$/))) {
      const b = store.booking((x) => x.hostToken === p[1]);
      if (!b) return notFound(res);
      if (!me || me.id !== b.recruiterId) return redirect(res, `/signin?next=${encodeURIComponent(path)}`);
      b.room ??= await google.for(me).createRoom(b);
      store.save();
      return redirect(res, b.room.url);
    }

    // candidates
    if ((p = m(/^\/book\/([\w-]+)$/))) {
      const r = store.recruiter((x) => x.slug === p[1] && x.setUp);
      if (!r) return notFound(res, 'This booking link is not valid.');
      return send(res, 200, ui.bookPage({ r, slots: await slotsFor(r), site }));
    }
    if ((p = m(/^\/booked\/([\w-]+)$/))) {
      const b = store.booking((x) => x.token === p[1]);
      if (!b) return notFound(res);
      return send(res, 200, ui.bookedPage({ b, r: ownerOf(b), publicUrl: PUBLIC_URL, site, app: needsApp(ownerOf(b)) }));
    }
    if ((p = m(/^\/invite\/([\w-]+)\.ics$/))) {
      const b = store.booking((x) => x.token === p[1]);
      if (!b) return send(res, 404, 'not found', 'text/plain');
      return send(res, 200, ics(b, ownerOf(b), `${PUBLIC_URL}/j/${b.token}`), 'text/calendar; charset=utf-8', { 'content-disposition': 'attachment; filename="interview.ics"' });
    }
    if ((p = m(/^\/([jt])\/([\w-]+)$/))) {
      const b = store.booking((x) => x.token === p[2]);
      if (!b) return notFound(res, 'This join link is not valid.');
      const done = visits.get(q.get('visit') ?? '');
      const outcome = done && done.bookingId === b.id && ['pass', 'fail'].includes(done.state) ? { pass: done.state === 'pass', detail: done.result?.detail, country: done.country, visit: done.id } : null;
      return send(res, 200, ui.joinPage({ b, r: ownerOf(b), mode: p[1] === 'j' ? 'join' : 'test', edge: EDGE_FOR_BROWSERS, collectorTag, site, outcome, app: needsApp(ownerOf(b)) }));
    }
    if ((p = m(/^\/p\/([\w-]+)\/([\w-]+)$/))) {
      const a = attempts.get(p[1]);
      const bad = (message) => send(res, 200, ui.phonePage({ ok: false, message, site }));
      if (!a || a.secret !== p[2]) return bad('This code is not valid. Scan the code on your computer again.');
      if (a.claimed) return bad('This code was already used. Scan the new code on your computer.');
      if (Date.now() > a.expiresAt) return bad('This code expired. Scan the new code on your computer.');
      a.claimed = true;
      const v = visits.get(a.visitId);
      if (v && v.state === 'waiting') Object.assign(v, { state: 'scanned', scannedAt: Date.now() });
      const b = v && store.booking((x) => x.id === v.bookingId);
      return send(res, 200, ui.phonePage({ ok: true, attempt: { path: `${a.id}/${a.secret}`, sessionRef: a.sessionRef, challenge: a.challenge }, b, r: b && ownerOf(b), edge: EDGE_FOR_BROWSERS, collectorTag, site }));
    }
    if ((p = m(/^\/api\/visit\/([\w-]+)$/))) {
      const v = visits.get(p[1]);
      if (!v) return json(res, { state: 'fail', detail: 'This page expired. Reload it.' });
      // Scanned but the phone never finished (page closed, no signal): back to showing a fresh code.
      if (v.state === 'scanned' && Date.now() - v.scannedAt > QR_SECONDS * 1000) v.state = 'waiting';
      return json(res, { state: v.state, detail: v.result?.detail, country: v.country });
    }
    if (path === '/auth/lfa/callback') {
      const l = lfaLogins.get(q.get('state') ?? '');
      lfaLogins.delete(q.get('state') ?? '');
      const v = l && visits.get(l.visitId);
      if (!v) return send(res, 400, ui.messagePage('That check expired', 'Go back to your join link and start again.', site));
      const b = store.booking((x) => x.id === v.bookingId);
      const back = `/${v.mode === 'join' ? 'j' : 't'}/${b.token}?visit=${v.id}`;
      // The callback's address passes through the candidate's browser, so only a well-formed error code is kept for the
      // recruiter. The description goes to the server log.
      if (q.get('error')) console.error(`lfa callback: ${q.get('error')} ${q.get('error_description') ?? ''}`.slice(0, 400));
      const errorCode = /^[a-z_]{1,40}$/.test(q.get('error') ?? '') ? q.get('error') : 'an error';
      const fail = (result) => {
        result.debug ??= q.get('error') ? `LFA returned ${errorCode}` : undefined;
        recordCheck(v, { phone: null, laptop: l.laptop, result, tokens: { phone: null, laptop: l.laptop?.token ?? null } });
        return redirect(res, back);
      };
      if (q.get('error')) {
        return fail({
          pass: false,
          reason: q.get('error') === 'access_denied' ? 'phone-denied' : 'phone-error',
          detail: q.get('error') === 'access_denied'
            ? `Your phone couldn't confirm you're in ${countryName(l.country)}. Make sure your phone is with you, with location on, and try again.`
            : "The phone check didn't go through. Try again.",
        });
      }
      let out;
      try {
        out = await LFA.finish({ code: q.get('code'), verifier: l.verifier, nonce: l.nonce, userId: LFA.userIdFor(b.email), country: l.country });
      } catch (err) {
        console.error(err.message);
        const debug = err.message.slice(0, 400);
        if (/decision is/.test(err.message)) {
          return fail({ pass: false, reason: 'phone-denied', debug, detail: `Your phone couldn't confirm you're in ${countryName(l.country)}. Make sure your phone is with you, with location on, and try again.` });
        }
        if (/location result/.test(err.message)) return fail({ pass: false, reason: 'phone-result-invalid', debug, detail: "The phone check didn't match this computer's check. Start again from this page." });
        return fail({ pass: false, reason: 'phone-error', debug, detail: lfaProblem(err) });
      }
      // The country checked is the geofence Octet signed (it equals the country we sent); the phone's own claim is shown too.
      const phone = { country: out.geofence, geofence: out.geofence, claimedRegion: out.claimedRegion, confidence: 1, alarm: 'none', method: 'lfa', kid: JSON.parse(Buffer.from(out.result.split('.')[0], 'base64url')).kid, at: out.resultClaims.iat ?? out.claims.auth_time };
      const r = ownerOf(b);
      const result = evaluate(phone, l.laptop, r.policy);
      recordCheck(v, { phone, laptop: l.laptop, result, tokens: { phone: out.result, phoneIdToken: out.idToken, phoneAssertion: out.assertion, laptop: l.laptop?.token ?? null } });
      // Back to the join page either way: on a pass it shows the signed moment, then goes into the call (/go).
      return redirect(res, back);
    }
    if ((p = m(/^\/meet\/([\w-]+)$/))) {
      const b = store.booking((x) => x.id === p[1]);
      if (!b) return notFound(res);
      return send(res, 200, ui.meetPage({ b, r: ownerOf(b), site }));
    }
  }

  if (req.method === 'POST' && path === '/csp-report') {
    // Browsers send these without an Origin we can rely on, so they come before the check below. Logged, never stored.
    if (limited(req, 'csp', 60)) return send(res, 204, '', 'text/plain');
    let raw = '';
    for await (const c of req) if ((raw += c).length > 1e4) break;
    try {
      const r = JSON.parse(raw)['csp-report'] ?? {};
      const page = (() => { try { return new URL(r['document-uri']).pathname.replace(/\/[\w-]{12,}/g, '/…'); } catch { return '?'; } })();
      console.log(`csp: ${r['effective-directive'] ?? r['violated-directive'] ?? '?'} blocked ${String(r['blocked-uri'] ?? '?').slice(0, 120)} on ${page}`);
    } catch {}
    return send(res, 204, '', 'text/plain');
  }
  if (req.method === 'POST') {
    if (!fromOwnPage(req)) return send(res, 403, ui.messagePage('Not allowed', 'This form came from another site. Go back to the app and try again.', site));
    if (path === '/auth/local') {
      if (!LOCAL_SIGNIN) return notFound(res);
      const f = await form(req);
      const email = f.get('email')?.trim();
      if (!/^[^\s@]+@[^\s@]+$/.test(email ?? '')) return redirect(res, signinError('email'));
      const r = signInRecruiter(res, { email, name: f.get('name')?.trim() });
      return redirect(res, r.setUp ? '/app' : '/app/setup');
    }
    if (path === '/signout') {
      auth.signOut(res);
      return redirect(res, '/');
    }
    if (path === '/app/setup') {
      const f = await form(req);
      const hhmm = (v, d) => (/^\d{2}:\d{2}$/.test(v ?? '') ? v : d);
      const wantSlug = f.get('slug')?.trim();
      Object.assign(me, {
        name: f.get('name')?.trim().slice(0, 80) || me.name,
        company: (f.get('company') ?? me.company).trim().slice(0, 80),
        title: f.get('title')?.trim().slice(0, 80) || me.title,
        duration: [15, 20, 30, 45, 60].includes(Number(f.get('duration'))) ? Number(f.get('duration')) : me.duration,
        tz: ZONES.includes(f.get('tz')) ? f.get('tz') : me.tz,
        days: f.getAll('days').map(Number).filter((d) => d >= 0 && d <= 6),
        start: hhmm(f.get('start'), me.start),
        end: hhmm(f.get('end'), me.end),
        policy: {
          mode: f.get('mode') === 'block' ? 'block' : 'allow',
          countries: [...new Set((f.get('countries') ?? '').toUpperCase().split(/[^A-Z]+/).filter((c) => c.length === 2))],
        },
        requireApp: Boolean(LFA) && f.get('requireApp') === 'on',
        slug: wantSlug ? store.uniqueSlug(wantSlug, me) : me.slug ?? store.uniqueSlug(me.name, me),
        setUp: true,
      });
      store.save();
      return redirect(res, '/app?saved=1');
    }
    if ((p = m(/^\/app\/interviews\/([\w-]+)\/(open|cancel)$/))) {
      const b = store.booking((x) => x.id === p[1] && x.recruiterId === me.id);
      if (!b) return notFound(res);
      if (p[2] === 'open') b.openNow = !b.openNow;
      if (p[2] === 'cancel' && !b.cancelled) {
        b.cancelled = true;
        await google.for(me).cancel(b);
      }
      store.save();
      return redirect(res, q.get('back') === 'list' ? '/app' : `/app/interviews/${b.id}`);
    }
    if ((p = m(/^\/book\/([\w-]+)$/))) {
      const r = store.recruiter((x) => x.slug === p[1] && x.setUp);
      if (!r) return notFound(res, 'This booking link is not valid.');
      if (limited(req, 'book', 20)) return send(res, 429, ui.messagePage('Too many bookings', 'Too many bookings from here. Try again in a few minutes.', site));
      const f = await form(req);
      const slot = (await slotsFor(r)).find((s) => s.start === f.get('start'));
      const name = f.get('name')?.trim().slice(0, 100);
      const email = f.get('email')?.trim().slice(0, 200);
      if (!slot) return send(res, 409, ui.messagePage('That time was just taken', 'Go back and pick another time.', site));
      if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email ?? '')) return send(res, 400, ui.messagePage('Missing details', 'Go back and enter your name and email.', site));
      if (f.get('adult') !== 'on') return send(res, 400, ui.messagePage('Confirm your age', "Verified Interviews is for people 18 or older. Go back and confirm you're 18 or older.", site));
      const b = { id: token(9), recruiterId: r.id, token: token(18), hostToken: token(18), name, email, ...slot, status: 'booked', created: new Date().toISOString(), checks: [], joins: [] };
      store.data.bookings.push(b);
      store.save();
      try {
        await google.for(r).invite(b, `${PUBLIC_URL}/j/${b.token}`);
      } catch (err) {
        console.error(err.message);
        b.inviteError = `The Google Calendar invite failed (${err.message}). Send the candidate their join link: ${PUBLIC_URL}/j/${b.token}`;
      }
      store.save();
      return redirect(res, `/booked/${b.token}`);
    }
    if (path === '/api/visit') {
      const b = store.booking((x) => x.token === q.get('token'));
      if (!b) return json(res, { error: 'This join link is not valid.' });
      if (limited(req, 'visit', 60)) return json(res, { error: 'Too many attempts from here. Wait a few minutes.' });
      const mode = q.get('mode') === 'test' ? 'test' : 'join';
      const window = mode === 'test' ? (b.cancelled ? { ok: false, message: 'This interview was cancelled.' } : { ok: true }) : joinWindow(b);
      if (!window.ok) return json(res, { window });
      const v = { id: token(12), bookingId: b.id, mode, created: Date.now(), state: 'waiting', attempts: 0 };
      v.laptopRef = sessionRefFor(b.id, v.id, 'computer');
      if (MOCK) octet.pretend(v.laptopRef, q.get('pretend'));
      visits.set(v.id, v);
      return json(res, { id: v.id, window, laptop: { sessionRef: v.laptopRef, challenge: await octet.challenge(v.laptopRef) } });
    }
    if ((p = m(/^\/api\/visit\/([\w-]+)\/(attempt|pretend|go|lfa)$/))) {
      const v = visits.get(p[1]);
      if (!v) return json(res, { error: 'This page expired. Reload it.' });
      if (p[2] === 'lfa') {
        // LFA: check the computer first; the phone must then prove the computer's country (octet_country).
        if (v.state !== 'waiting') return json(res, { error: 'Reload this page to try again.' });
        const b = store.booking((x) => x.id === v.bookingId);
        const r = ownerOf(b);
        if (!needsApp(r)) return json(res, { error: "This interview doesn't use the Octet Location app. Reload this page." });
        v.state = 'checking';
        const laptop = await safe(octet.verdict(v.laptopRef));
        const result = precheckComputer(laptop, r.policy);
        if (!result.pass) {
          recordCheck(v, { phone: null, laptop, result, tokens: { phone: null, laptop: laptop?.token ?? null } });
          return json(res, { error: result.detail, failed: true });
        }
        let login;
        try {
          login = await LFA.start({ country: laptop.country, loginHint: b.id });
        } catch (err) {
          console.error(err.message);
          v.state = 'waiting';
          return json(res, { error: "The phone check couldn't start. Try again in a moment." });
        }
        lfaLogins.set(login.state, { visitId: v.id, nonce: login.nonce, verifier: login.verifier, country: laptop.country, laptop, created: Date.now() });
        v.state = 'phone';
        return json(res, { url: login.url });
      }
      if (p[2] === 'pretend') {
        if (MOCK) octet.pretend(v.laptopRef, q.get('value'));
        return json(res, { ok: true });
      }
      if (p[2] === 'go') {
        const b = store.booking((x) => x.id === v.bookingId);
        if (v.state !== 'pass' || v.mode !== 'join') return json(res, { error: 'Not verified.' });
        b.room ??= await google.for(ownerOf(b)).createRoom(b); // the room exists only once someone has passed
        (b.joins ??= []).push({ at: new Date().toISOString() }); // when we sent them into the call
        store.save();
        return json(res, { url: b.room.url });
      }
      if (v.state !== 'waiting') return json(res, { error: 'Reload this page to try again.' });
      // A recruiter who requires the Octet Location app gets no browser-only phone check.
      if (needsApp(ownerOf(store.booking((x) => x.id === v.bookingId)))) return json(res, { error: 'This interview needs the Octet Location app. Reload this page.' });
      if (++v.attempts > 30) return json(res, { error: 'Too many codes. Reload this page.' });
      const a = { id: token(12), secret: token(12), visitId: v.id, created: Date.now(), expiresAt: Date.now() + QR_SECONDS * 1000 };
      a.sessionRef = sessionRefFor(v.bookingId, a.id, 'phone');
      a.challenge = await octet.challenge(a.sessionRef);
      attempts.set(a.id, a);
      const phoneUrl = `${PUBLIC_URL}/p/${a.id}/${a.secret}`;
      const qrSvg = await QRCode.toString(phoneUrl, { type: 'svg', margin: 0, errorCorrectionLevel: 'M', color: { dark: '#0b1220', light: '#ffffff' } });
      return json(res, { phoneUrl, qrSvg, expiresAt: a.expiresAt });
    }
    if ((p = m(/^\/api\/phone\/([\w-]+)\/([\w-]+)\/done$/))) {
      const a = attempts.get(p[1]);
      if (!a || a.secret !== p[2] || !a.claimed || a.done) return json(res, { error: 'This code is no longer valid. Scan the new one.' });
      a.done = true;
      const v = visits.get(a.visitId);
      if (!v) return json(res, { error: 'The page on your computer expired. Reload it and scan again.' });
      if (MOCK) octet.pretend(a.sessionRef, q.get('pretend'));
      v.state = 'checking';
      const result = await check(v, a);
      return json(res, { pass: result.pass, detail: result.detail });
    }
  }
  notFound(res);
}

createServer((req, res) =>
  handle(req, res).catch((err) => {
    console.error(err);
    if (!res.headersSent) json(res, { error: 'Something went wrong. Try again.' }, 500);
  }),
).listen(PORT, () => console.log(`Verified Interviews on ${PUBLIC_URL}${MOCK ? ' (MOCK OCTET)' : ''}${HOSTED ? ' (hosted)' : ''}${LFA ? ', Octet LFA available to recruiters' : ''}`));
