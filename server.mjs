// Verified Interviews: booking links (like Calendly) for interviews where joining the call needs a location check.
// Recruiters sign up with Google and share their booking link. Candidates book, get a normal calendar invite, and when
// they join, scan a QR code with their phone: Octet checks the phone and the computer, and only if both are in an
// allowed country, in the same one, the computer goes straight into the Google Meet call. A VPN doesn't fail the check:
// Octet's VPN flag is shown to the recruiter, who can ask the candidate to turn it off.
//
//   Locally: ./local.sh (see README). On a server: deploy/setup.sh.
//   Env: PORT, PUBLIC_URL, OCTET_EDGE_URL, OCTET_READ_TOKEN, COLLECTOR_DIR, DATA_FILE, GOOGLE_CLIENT_FILE,
//        GOOGLE_REDIRECT_URI, SESSION_SECRET, HOSTED=1 (public server), MOCK_OCTET=1 (rehearsal), EDGE_PROXY=1 (tunnel),
//        CSP_ENFORCE=1 (enforce Content Security Policy, the hosted default) or 0 (report only)
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { sessions } from './lib/auth.mjs';
import { google as googleApp } from './lib/google.mjs';
import { http } from './lib/http.mjs';
import { joins } from './lib/joins.mjs';
import { lfaFromEnv } from './lib/lfa.mjs';
import { mockOctet, realOctet } from './lib/octet.mjs';
import { pageLoads } from './lib/pageloads.mjs';
import { apiRoutes } from './lib/routes/api.mjs';
import { candidateRoutes } from './lib/routes/candidate.mjs';
import { publicRoutes } from './lib/routes/public.mjs';
import { recruiterRoutes } from './lib/routes/recruiter.mjs';
import { openStore } from './lib/store.mjs';
import * as ui from './lib/ui.mjs';

const env = process.env;
const PORT = Number(env.PORT ?? 3001);
const PUBLIC_URL = (env.PUBLIC_URL ?? `http://localhost:${PORT}`).replace(/\/$/, '');
const flag = (name) => {
  if (!['0', '1', '', undefined].includes(env[name])) throw new Error(`Invalid ${name}: use 0 or 1`);
  return env[name] === '1';
};
const HOSTED = flag('HOSTED');
const MOCK = flag('MOCK_OCTET');
const EDGE_PROXY = flag('EDGE_PROXY');
const DEV_LOGIN = flag('DEV_LOGIN');
if (HOSTED && (MOCK || DEV_LOGIN || EDGE_PROXY || env.GOOGLE_TEST_BASE))
  throw new Error('Local test settings are enabled on a hosted server');
if (HOSTED && new URL(PUBLIC_URL).protocol !== 'https:') throw new Error('Hosted PUBLIC_URL must use HTTPS');
const EDGE = env.OCTET_EDGE_URL ?? '';
if (!MOCK && !EDGE) throw new Error('OCTET_EDGE_URL is not set (or run with MOCK_OCTET=1)');
// EDGE_PROXY=1: browsers reach Octet's edge through this app at /edge, so one tunnel address serves both (local only).
const EDGE_FOR_BROWSERS = EDGE_PROXY ? `${PUBLIC_URL}/edge` : EDGE;

const octet = MOCK ? mockOctet() : realOctet(env.OCTET_READ_TOKEN);
const collector = MOCK ? null : readFileSync(`${env.COLLECTOR_DIR}/octet-collector.js`);
const sri = MOCK ? null : readFileSync(`${env.COLLECTOR_DIR}/octet-collector.js.sri`, 'utf8').trim();
const collectorTag = MOCK
  ? ''
  : `<script src="/octet-collector.js" integrity="${ui.esc(sri)}" crossorigin="anonymous"></script>`;
const DATA_FILE = env.DATA_FILE ?? new URL('./.local/data.json', import.meta.url).pathname;
const store = openStore(DATA_FILE);
const loads = pageLoads(join(dirname(DATA_FILE), 'pageloads.json'), { ownHost: new URL(PUBLIC_URL).hostname });
// Google's OAuth client: GOOGLE_CLIENT_ID + GOOGLE_CLIENT_SECRET, or the JSON file downloaded from Google Cloud.
const GOOGLE_CLIENT =
  env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET
    ? { web: { client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET } }
    : env.GOOGLE_CLIENT_FILE
      ? JSON.parse(readFileSync(env.GOOGLE_CLIENT_FILE, 'utf8'))
      : null;
// Locally, Google sign-in always comes back to localhost: Google only accepts redirect addresses registered in advance,
// and a tunnel's address changes every run.
const google = googleApp({
  store,
  publicUrl: PUBLIC_URL,
  client: GOOGLE_CLIENT,
  redirectUri: env.GOOGLE_REDIRECT_URI ?? `http://localhost:${PORT}/auth/google/callback`,
});
const auth = sessions(env.SESSION_SECRET || store.data.secret, { secure: HOSTED });
// Without Google (local rehearsals), recruiters sign in with just a name and email. Never on a public server.
const LOCAL_SIGNIN = !HOSTED && (!google.configured || DEV_LOGIN);
// The phone check is Octet Browser on the phone (scan a QR code, no app). Recruiters can also require Octet LFA, the
// Octet Location app (hardware-attested), when its client is configured: needsApp(recruiter).
// The candidate id key: LFA_USER_KEY on a server (setup.sh), else the session secret (local runs keep it in data.json).
const LFA = lfaFromEnv(
  { ...env, LFA_USER_KEY: env.LFA_USER_KEY || env.SESSION_SECRET || store.data.secret },
  PUBLIC_URL,
);
const site = {
  hosted: HOSTED,
  mock: MOCK,
  googleSignIn: google.configured,
  localSignIn: LOCAL_SIGNIN,
  lfa: Boolean(LFA),
};
/** This recruiter's interviews need the Octet Location app (LFA) for the phone check. */
const needsApp = (r) => Boolean(r?.requireApp);

// Retention: bookings (with their checks and Octet's signed verdicts) and outbox messages are deleted this many days
// after the interview, as the privacy page says. Runs at startup and every 6 hours.
const RETENTION_DAYS = Number(env.RETENTION_DAYS ?? 90);
if (!Number.isSafeInteger(RETENTION_DAYS) || RETENTION_DAYS < 1)
  throw new Error('RETENTION_DAYS must be a positive integer');
function purgeOld() {
  const cutoff = Date.now() - RETENTION_DAYS * 864e5;
  const before = { bookings: store.data.bookings.length, outbox: store.data.outbox.length };
  store.data.bookings = store.data.bookings.filter((b) => Date.parse(b.end) >= cutoff);
  store.data.outbox = store.data.outbox.filter((m) => Date.parse(m.at) >= cutoff);
  const gone = {
    bookings: before.bookings - store.data.bookings.length,
    outbox: before.outbox - store.data.outbox.length,
  };
  if (gone.bookings || gone.outbox) {
    store.save();
    console.log(
      `retention: deleted ${gone.bookings} bookings and ${gone.outbox} outbox messages older than ${RETENTION_DAYS} days`,
    );
  }
}
purgeOld();
loads.purge();
setInterval(() => (purgeOld(), loads.purge()), 6 * 3600e3).unref();

const ZONES = ['UTC', ...(Intl.supportedValuesOf?.('timeZone') ?? [])];
const web = http({ env, HOSTED, PUBLIC_URL, PORT, EDGE, EDGE_FOR_BROWSERS, EDGE_PROXY, ui, site });
const { send, json, redirect, notFound, proxyToEdge, fromOwnPage } = web;
const ctx = {
  ...web,
  ...joins({ store, octet, google, PUBLIC_URL }),
  ...{
    store,
    google,
    auth,
    octet,
    ui,
    site,
    LFA,
    needsApp,
    PUBLIC_URL,
    EDGE_FOR_BROWSERS,
    collector,
    collectorTag,
    ZONES,
    LOCAL_SIGNIN,
    localOrigin: `http://localhost:${PORT}`,
    MOCK,
  },
};
// Each area answers the requests it knows and returns true. The first that does wins.
const areas = [publicRoutes(ctx), recruiterRoutes(ctx), candidateRoutes(ctx), apiRoutes(ctx)];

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

  if (path.startsWith('/app') && !me) return redirect(res, `/signin?next=${encodeURIComponent(path)}`);
  const get = req.method === 'GET' || req.method === 'HEAD';
  const post = req.method === 'POST';
  // Forms and API calls only from this app's own pages. CSP reports come without a usable Origin, so they're exempt.
  if (post && path !== '/csp-report' && !fromOwnPage(req)) {
    return send(
      res,
      403,
      ui.messagePage('Not allowed', 'This form came from another site. Go back to the app and try again.', site),
    );
  }
  for (const area of areas) {
    if (!(await area({ req, res, path, q, me, m, get, post }))) continue;
    // Count pages that were shown, except to signed-in recruiters.
    if (req.method === 'GET' && res.statusCode === 200 && !me) loads.count(path, req.headers);
    return;
  }
  notFound(res);
}

createServer((req, res) =>
  handle(req, res).catch((err) => {
    if (err.status === 413) return json(res, { error: 'Request body too large.' }, 413);
    console.error(err);
    if (!res.headersSent) json(res, { error: 'Something went wrong. Try again.' }, 500);
  }),
).listen(PORT, '127.0.0.1', () =>
  console.log(
    `Verified Interviews on ${PUBLIC_URL}${MOCK ? ' (MOCK OCTET)' : ''}${HOSTED ? ' (hosted)' : ''}${LFA ? ', Octet LFA available to recruiters' : ''}`,
  ),
);
