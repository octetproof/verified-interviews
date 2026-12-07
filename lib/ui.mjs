// Every page of the app. Server-rendered HTML with a little script where a page is live (booking calendar, join, phone).
import { OCTET_LOCATION_APP } from './lfa.mjs';
import { countryName, policyText } from './rules.mjs';


// Static files (public/) change without a restart in dev; the version busts browser caches after a deploy.
export const ASSET_VERSION = Date.now().toString(36);
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const json = (v) => JSON.stringify(v).replace(/</g, '\\u003c');
const initials = (name) =>
  String(name ?? '?')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('');


const SIGNED_JS = String.raw`// The signed moment (Octet visual system: the bar draws itself, then the convergence loop): six streams of bars draw in
// left to right, collapse onto one line and turn Forest (proof), then the line keeps moving. Bars only. With reduced
// motion, the finished frame.
function signedMoment(cvs) {
  const G = { surface: [[100, 81, 57], [92, 166, 205]], sunset: [[228, 77, 67], [249, 207, 128]], forest: [[160, 184, 10], [78, 93, 2]] };
  const rgba = (c, a) => 'rgba(' + (c[0] | 0) + ',' + (c[1] | 0) + ',' + (c[2] | 0) + ',' + a + ')';
  const smooth = (x) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
  const lerp = (a, b, t) => a + (b - a) * t;
  let s = 7193;
  const R = () => { s = (s * 1664525 + 1013904223) & 0xffffffff; return (s >>> 0) / 4294967296; };
  const dpr = window.devicePixelRatio || 1;
  const w = cvs.clientWidth || 320, h = cvs.clientHeight || 120;
  cvs.width = w * dpr; cvs.height = h * dpr;
  const ctx = cvs.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  function bar(x, y, len, thick, angle, grad, alpha, p) {
    if (p <= 0) return;
    const a = G[grad][0], b = G[grad][1];
    ctx.save(); ctx.translate(x, y); ctx.rotate(angle);
    const g = ctx.createLinearGradient(-len / 2, 0, len / 2, 0);
    g.addColorStop(0, rgba(a, alpha)); g.addColorStop(1, rgba(b, alpha));
    ctx.fillStyle = g;
    ctx.fillRect(-len / 2, -thick / 2, len * Math.min(1, p), thick);
    ctx.restore();
  }
  const STREAMS = 6, COLS = Math.max(8, Math.min(16, Math.round(w / 26)));
  const mX = w * 0.04, cellW = (w - mX * 2) / COLS, maxDim = cellW * 0.7;
  const streams = [];
  for (let k = 0; k < STREAMS; k++) {
    const baseAngle = (R() - 0.5) * Math.PI * 0.7, drift = (R() < 0.5 ? 1 : -1) * (0.5 + R() * 2), thick = Math.min(maxDim * 0.18, 3 + R() * 3);
    const cols = [];
    for (let c = 0; c < COLS; c++) cols.push({ angle: baseAngle + drift * (c / (COLS - 1)) + (R() - 0.5) * 0.12, thick: thick * (0.6 + R() * 0.7), len: maxDim * (0.55 + R() * 0.4), start: (c / COLS) * 0.75 + R() * 0.08 });
    streams.push({ grad: k % 2 ? 'surface' : 'sunset', cols });
  }
  const unified = [];
  for (let c = 0; c < COLS; c++) { let sum = 0; for (const st of streams) sum += st.cols[c].angle; unified.push(sum / STREAMS); }
  const DRAW = 0.9, CONVERGE = 0.8;
  const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const t0 = performance.now();
  function frame(now) {
    const t = reduce ? 99 : (now - t0) / 1000;
    const drawP = Math.min(1, t / DRAW), conv = smooth((t - DRAW) / CONVERGE);
    ctx.clearRect(0, 0, w, h);
    const spread = h * 0.78, step = spread / (STREAMS - 1);
    for (let k = 0; k < STREAMS; k++) {
      const st = streams[k], y = lerp(h / 2 - spread / 2 + k * step, h / 2, conv);
      for (let c = 0; c < COLS; c++) {
        const col = st.cols[c];
        const p = smooth((drawP - col.start) / 0.25);
        // Once signed, the line keeps moving: a slow wave along it.
        const wave = conv >= 1 && !reduce ? Math.sin(t * 1.6 - c * 0.5 + k) * 0.10 : 0;
        const angle = lerp(col.angle, unified[c], conv) + wave;
        const grad = ((k * COLS + c) * 2654435761 & 0xff) / 255 < (conv - 0.5) * 2 ? 'forest' : st.grad;
        bar(mX + cellW * (c + 0.5), y, Math.min(maxDim, col.len * lerp(0.85, 1.1, conv)), col.thick * lerp(1, 1.3, conv), angle, grad, lerp(0.6, 0.9, conv), p);
      }
    }
    if (!reduce && document.body.contains(cvs)) requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  return reduce ? 400 : (DRAW + CONVERGE) * 1000 + 500; // ms until the moment has landed
}
`;

const ICON = {
  shield: (s = 22) =>
    `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 2.5 4 5.5v6.2c0 4.9 3.4 8.5 8 9.8 4.6-1.3 8-4.9 8-9.8V5.5l-8-3Z" fill="var(--brand)"/><path d="m8.5 12.2 2.4 2.4 4.8-5" stroke="var(--brand-ink)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  clock: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  video: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="6" width="13" height="12" rx="2"/><path d="m16 10 5-3v10l-5-3"/></svg>',
  pin: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 21s7-6.1 7-11.5A7 7 0 0 0 5 9.5C5 14.9 12 21 12 21Z"/><circle cx="12" cy="9.5" r="2.5"/></svg>',
  phone: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18h2"/></svg>',
  laptop: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="4" y="5" width="16" height="11" rx="1.5"/><path d="M2 19h20"/></svg>',
  check: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
  google:
    '<svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>',
};

const LOCAL_TIMES = `
const fmtOpts = { full: { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }, time: { hour: 'numeric', minute: '2-digit', second: '2-digit' },
  date: { weekday: 'long', month: 'long', day: 'numeric' }, day: { day: 'numeric' }, mon: { month: 'short' } };
for (const e of document.querySelectorAll('[data-iso]')) e.textContent = new Date(e.dataset.iso).toLocaleString([], fmtOpts[e.dataset.fmt || 'full']);
for (const f of document.querySelectorAll('form[data-confirm]')) f.addEventListener('submit', (e) => { if (!confirm(f.dataset.confirm)) e.preventDefault(); });`;

function layout(title, body, { head = '', script = '', bare = false, me = null, active = '', site = {} } = {}) {
  const top = bare
    ? ''
    : `<header class="top"><div class="wrap">
        <a class="logo" href="${me ? '/app' : '/'}" aria-label="Octet Verified Interviews"><img class="octet-logo" src="/static/brand/octet-logotype-white.svg" alt="Octet"><span class="logo-div" aria-hidden="true"></span><span>Verified Interviews</span></a>
        ${me ? `<nav class="nav"><a href="/app" class="${active === 'app' ? 'on' : ''}">Interviews</a><a href="/app/setup" class="${active === 'setup' ? 'on' : ''}">Settings</a></nav>` : ''}
        <div class="spacer"></div>
        ${
          me
            ? `<span class="avatar hide-sm" title="${esc(me.email)}">${me.picture ? `<img src="${esc(me.picture)}" alt="" referrerpolicy="no-referrer">` : esc(initials(me.name))}</span>
               <form method="post" action="/signout" style="margin:0"><button class="ghost sm">Sign out</button></form>`
            : `<a class="btn ghost sm" href="/signin">Sign in</a><a class="btn sm hide-sm" href="/signin">Get your booking link</a>`
        }
      </div></header>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<link rel="stylesheet" href="/static/fonts.css?v=${ASSET_VERSION}">
<link rel="icon" href="/static/brand/octet-icon-black.svg" media="(prefers-color-scheme: light)"><link rel="icon" href="/static/brand/octet-icon-white.svg" media="(prefers-color-scheme: dark)">
<link rel="stylesheet" href="/static/app.css?v=${ASSET_VERSION}">${head}</head><body>${top}${body}<script nonce="__CSP_NONCE__">${LOCAL_TIMES}${script}</script></body></html>`;
}

const footer = () => `<footer class="foot"><div class="wrap"><span>Verified Interviews · built on <a href="https://octetproof.com" rel="noopener">Octet</a> proof of location</span>
  <span class="spacer"></span><a href="/privacy">Privacy</a><a href="/terms">Terms</a></div></footer>`;

// ---------------------------------------------------------------- public pages

export function signInPage({ site, error }) {
  return layout(
    'Sign in',
    `<main class="page"><div class="narrow" style="max-width:440px">
      <div class="card pad center">
        <div style="margin-bottom:16px"><img src="/static/brand/octet-icon-white.svg" alt="Octet" style="height:32px"></div>
        <h1 style="font-size:24px">Sign in or create your account</h1>
        <p class="muted">Sign in with Google to get your booking link. Interviews go into your Google Calendar and run on Google Meet.</p>
        ${error ? `<div class="banner" style="margin:14px 0;text-align:left">${esc(error)}</div>` : ''}
        ${
          site.googleSignIn
            ? `<a class="btn lg block g-btn" href="/auth/google">${ICON.google} Continue with Google</a>
          <p class="small faint" style="margin:12px 0 0">Google will ask you to let the app add interviews to your calendar, see when you're busy, and create Meet rooms.</p>`
            : ''
        }
        ${
          site.localSignIn
            ? `${site.googleSignIn ? '<div class="or">or, for local testing</div>' : '<div class="banner info small" style="text-align:left;margin-top:8px">Google isn\'t set up on this copy, so sign in with a name and email. Invites go to an outbox and the call is a stand-in page.</div>'}
          <form method="post" action="/auth/local" class="stack" style="text-align:left;margin-top:16px">
            <div><label class="f" for="n">Your name</label><input id="n" name="name" required autocomplete="name"></div>
            <div><label class="f" for="e">Email</label><input id="e" name="email" type="email" required autocomplete="email"></div>
            <button class="block">Continue</button>
          </form>`
            : ''
        }
      </div>
      <p class="small faint center" style="margin-top:14px">By continuing you confirm you're 18 or older and agree to the <a href="/terms">terms</a> and <a href="/privacy">privacy policy</a>.</p>
    </div></main>`,
    { site },
  );
}

export function privacyPage(site) {
  return layout(
    'Privacy policy',
    `<main class="page wrap"><div class="prose">
      <h1>Privacy policy</h1><p class="faint">Last updated November 2026</p>
      <p>Verified Interviews lets recruiters book interviews where joining the video call requires a location check by Octet. This page explains what it collects and why.</p>
      <h2>Recruiters</h2>
      <ul><li><b>Google account:</b> your name, email address and profile picture, to sign you in.</li>
      <li><b>Google Calendar:</b> we create an event in your calendar for each booking (Google emails the invite to the candidate) and read your free/busy times so candidates only see times you're free. We don't read your events' contents.</li>
      <li><b>Google Meet:</b> we create a Meet room for each interview and read who joined it and when, to show you when the candidate joined relative to their location check.</li>
      <li><b>Your settings:</b> availability, time zone, interview details and which countries may join.</li></ul>
      <p>Google data is used only to provide these features, isn't sold or used for advertising, and is handled in line with the Google API Services User Data Policy, including its Limited Use requirements. You can disconnect the app any time from your Google account's third-party access page.</p>
      <h2>Candidates</h2>
      <ul><li><b>Booking details:</b> your name and email, to send the invite.</li>
      <li><b>Location checks:</b> when you join, Octet checks your phone and computer and returns a signed verdict: country, confidence, and whether the connection looks like a VPN or proxy. We keep these verdicts with the booking and show them to the recruiter. We don't receive your precise location, and you're never asked for location permission.</li>
      <li><b>What the check reads:</b> on the join and phone pages only, while the check runs, Octet's script and server read your connection (IP address, connection and TLS properties, network timing, browser headers) and your browser and device settings (time zone, language, screen properties, how the device draws graphics and plays audio, signs of automation or extensions). It reads no page content and no cookies. Octet keeps this data in memory for up to 2 minutes, and a hash of each check and the network's location and type, without your IP address, for up to an hour. Details: <a href="https://octetproof.com/docs/browser/concepts/privacy/" rel="noopener">Octet Browser privacy and data</a>.</li>
      <li><b>Octet Location app:</b> if the recruiter requires it, your phone's check is made by the Octet Location app, under Octet's own terms.</li></ul>
      <h2>In your browser</h2>
      <p>No analytics, advertising, tracking pixels or session recording. Fonts and scripts are served from this site. The only other services involved are Google (sign-in, Calendar and Meet) and Octet (the location check). The only cookies are a sign-in cookie for recruiters and a short-lived one during Google sign-in. On the join and phone pages, Octet's script also keeps a device key in your browser's storage for this site, so it can recognise the same device on a later check; clearing this site's data removes it.</p>
      <h2>Age</h2>
      <p>Verified Interviews is for people 18 or older. We don't knowingly collect data from anyone younger. If you believe someone under 18 has used it, contact us and we'll delete their data.</p>
      <h2>Retention and contact</h2>
      <p>Bookings and their checks are kept for 90 days after the interview, then deleted. To ask about or delete your data, contact the recruiter who invited you, or Octet through <a href="https://octetproof.com" rel="noopener">octetproof.com</a>.</p>
    </div></main>${footer()}`,
    { site },
  );
}

export function termsPage(site) {
  return layout(
    'Terms',
    `<main class="page wrap"><div class="prose">
      <h1>Terms</h1><p class="faint">Last updated November 2026</p>
      <p>Verified Interviews is a free beta app built on Octet proof of location, provided as is, without warranties.</p>
      <p>A location check reports where a device appears to be, at the country level, with a confidence. Regions within a country, such as Crimea, can't be told apart from the rest of it. It is not identity verification, and it does not prove who is using a device. Use it as one signal among others in your hiring process, in line with the laws that apply to you, including employment, privacy and anti-discrimination law.</p>
      <p>You must be 18 or older to use Verified Interviews, as a recruiter or as a candidate.</p>
      <p>Recruiters are responsible for the interviews they book and for telling candidates that joining includes a location check. Don't use the service to track people or for anything other than verifying interview joins.</p>
    </div></main>${footer()}`,
    { site },
  );
}

export const messagePage = (title, text, site = {}) =>
  layout(title, `<main class="page"><div class="narrow"><div class="card pad center"><h1 style="font-size:22px">${esc(title)}</h1><p class="muted">${esc(text)}</p><a class="btn ghost" href="/">Home</a></div></div></main>`, { site });

// ---------------------------------------------------------------- recruiter app

function statusPill(b) {
  if (b.cancelled) return '<span class="pill">Cancelled</span>';
  if (b.status === 'verified') return '<span class="pill ok"><span class="dot"></span>Verified</span>';
  if (b.status === 'failed') return '<span class="pill bad"><span class="dot"></span>Check failed</span>';
  if (Date.parse(b.end) < Date.now()) return '<span class="pill">No show</span>';
  return '<span class="pill brand"><span class="dot"></span>Booked</span>';
}

const deviceLine = (v) =>
  v?.method === 'lfa' ? `${esc(countryName(v.geofence ?? v.country))} checked · phone says ${esc(v.claimedRegion ?? 'nothing')} · Octet Location app` : v ? `${esc(countryName(v.country))} · ${Math.round((v.confidence ?? 0) * 100)}% · ${v.alarm === 'none' ? 'no VPN' : 'VPN/proxy flagged'}` : 'no verdict';

export function dashboardPage({ me, bookings, publicUrl, connected, site }) {
  const link = `${publicUrl}/book/${me.slug}`;
  const now = Date.now();
  const upcoming = bookings.filter((b) => !b.cancelled && Date.parse(b.end) >= now - 15 * 60e3).sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  const past = bookings.filter((b) => !upcoming.includes(b)).sort((a, b) => Date.parse(b.start) - Date.parse(a.start));
  const row = (b) => {
    const last = b.checks?.findLast((c) => c.mode === 'join');
    const sub = last ? (last.pass ? `Phone and computer in ${esc(countryName(last.phone?.country))}${last.vpn ? ', VPN flagged' : ''}` : esc(last.detail)) : b.cancelled ? 'Cancelled' : 'Not joined yet';
    return `<li><a class="row" href="/app/interviews/${esc(b.id)}">
      <span class="datebox"><span data-iso="${esc(b.start)}" data-fmt="mon"></span><b data-iso="${esc(b.start)}" data-fmt="day"></b></span>
      <span><b>${esc(b.name)}</b> <span class="faint small">· <span data-iso="${esc(b.start)}"></span></span><div class="small muted">${sub}</div></span>
      <span>${statusPill(b)}</span></a></li>`;
  };
  const list = (title, items, emptyText) => `<div class="card" style="margin-top:20px"><div class="pad" style="padding-bottom:12px"><h2>${title}</h2></div>
    ${items.length ? `<ul class="rows">${items.map(row).join('')}</ul>` : `<div class="empty small">${emptyText}</div>`}</div>`;
  const count = (f) => bookings.filter(f).length;
  return layout(
    'Interviews',
    `<main class="page wrap">
      ${me.google?.problem ? `<div class="banner" style="margin-bottom:16px"><span>${esc(me.google.problem)}</span><a class="btn sm" href="/auth/google">Reconnect Google</a></div>` : ''}
      ${!connected && !me.google?.problem ? `<div class="banner info" style="margin-bottom:16px"><span>Google isn't connected: invites go to your <a href="/app/outbox">outbox</a> and the call is a stand-in page.</span>${site.googleSignIn ? '<a class="btn sm" href="/auth/google">Connect Google</a>' : ''}</div>` : ''}
      ${site.mock ? '<div class="banner" style="margin-bottom:16px">Test mode, Octet isn\'t connected. On the join pages you pick where each device should pretend to be.</div>' : ''}
      <div class="head"><div><h1>Interviews</h1><p class="muted" style="margin:0">${esc(me.title)} · ${me.duration} min · ${esc(policyText(me.policy))}${site.lfa && me.requireApp ? ' · Octet Location app required' : ''}</p></div>
        <a class="btn ghost" href="/app/setup">Edit availability and policy</a></div>
      <div class="card pad"><label class="f" for="link">Your booking link</label>
        <div class="copy"><input readonly value="${esc(link)}" id="link"><button class="sm" type="button" id="copy">Copy</button><a class="btn sm ghost" href="${esc(link)}" target="_blank" rel="noopener">Preview</a></div>
        <p class="small faint" style="margin:10px 0 0">Send it to candidates. They pick a time and get a Google Calendar invite with their join link.</p></div>
      ${site.lfa && !me.requireApp
        ? `<div class="card pad" style="margin-top:20px;display:flex;gap:16px;align-items:center;justify-content:space-between;flex-wrap:wrap">
          <div style="flex:1;min-width:240px"><span class="pill brand">Stronger check</span><h3 style="margin:10px 0 4px">Require the Octet Location app</h3>
            <p class="small muted" style="margin:0">Candidates now confirm their phone's location in the browser. For high-stakes roles, require the Octet Location app. It signs the phone's country with the phone's own hardware, so spoofed GPS and emulators fail. Candidates install it once, and the invite tells them how.</p></div>
          <a class="btn" href="/app/setup#extra">Turn it on</a></div>`
        : ''}
      <div class="stats" style="margin-top:20px">
        <div class="card stat"><span class="small muted">Upcoming</span><b>${upcoming.length}</b></div>
        <div class="card stat"><span class="small muted">Verified joins</span><b>${count((b) => b.status === 'verified')}</b></div>
        <div class="card stat"><span class="small muted">Failed checks</span><b>${count((b) => b.status === 'failed')}</b></div>
      </div>
      ${list('Upcoming', upcoming, 'No upcoming interviews. Share your booking link to get some.')}
      ${past.length ? list('Past and cancelled', past.slice(0, 30), '') : ''}
    </main>`,
    {
      me,
      active: 'app',
      site,
      script: `document.getElementById('copy').onclick = (e) => { navigator.clipboard.writeText(document.getElementById('link').value); e.target.textContent = 'Copied'; setTimeout(() => (e.target.textContent = 'Copy'), 1500); };
setTimeout(() => location.reload(), 30000);`,
    },
  );
}

// Every country a recruiter can pick, by name: ISO 3166 codes the runtime can name, minus groupings, reserved and
// retired codes.
const NOT_COUNTRIES = new Set('AC CP CQ DG EA EU EZ IC QO TA UN XA XB ZZ AN BU CS DD DY FX HV NH NT RH SU TP VD YD YU ZR'.split(' '));
const COUNTRIES = (() => {
  const names = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' });
  const out = [];
  for (let a = 65; a < 91; a++)
    for (let b = 65; b < 91; b++) {
      const code = String.fromCharCode(a, b);
      if (NOT_COUNTRIES.has(code)) continue;
      let name;
      try {
        name = names.of(code);
      } catch {
        continue;
      }
      if (name && name !== code) out.push([code, name]);
    }
  return out.sort((x, y) => x[1].localeCompare(y[1]));
})();

export function setupPage({ me, zones, publicUrl, site, sanctioned }) {
  const first = !me.setUp;
  const dayChip = (i, n) => `<label><input type="checkbox" name="days" value="${i}" ${me.days.includes(i) ? 'checked' : ''}>${n}</label>`;
  const zoneName = (z) => z.replace(/_/g, ' ');
  return layout(
    first ? 'Set up your booking link' : 'Settings',
    `<main class="page wrap"><form method="post" action="/app/setup">
      <div class="head"><div><h1>${first ? 'Set up your booking link' : 'Settings'}</h1><p class="muted" style="margin:0">${first ? 'You can change this later.' : 'Changes apply to new bookings and joins.'}</p></div></div>
      <div class="card">
        <div class="section"><div><h3>Booking page</h3><p class="small muted">Candidates see this on your booking page and in the invite.</p></div>
          <div class="stack"><div class="grid2"><div><label class="f" for="nm">Name</label><input id="nm" name="name" value="${esc(me.name)}" required></div>
            <div><label class="f" for="co">Company</label><input id="co" name="company" value="${esc(me.company)}" placeholder="Acme Inc."></div></div>
            <div class="grid2"><div><label class="f" for="ti">Interview title</label><input id="ti" name="title" value="${esc(me.title)}" required></div>
            <div><label class="f" for="du">Length</label><select id="du" name="duration">${[15, 20, 30, 45, 60].map((m) => `<option value="${m}" ${me.duration === m ? 'selected' : ''}>${m} minutes</option>`).join('')}</select></div></div>
            <div><label class="f" for="sl">Booking link</label><div class="prefix"><span>${esc(publicUrl.replace(/^https?:\/\//, ''))}/book/</span><input id="sl" name="slug" value="${esc(me.slug ?? '')}" pattern="[a-zA-Z0-9\\-]+"></div></div></div></div>
        <div class="section"><div><h3>Availability</h3><p class="small muted">${site.googleSignIn ? 'Times already busy in your Google Calendar are hidden automatically.' : 'When candidates can book.'}</p></div>
          <div class="stack"><div><span class="f">Days</span><div class="chips">${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((n, i) => dayChip(i, n)).join('')}</div></div>
            <div class="grid2"><div><label class="f" for="fr">From</label><input id="fr" name="start" type="time" value="${esc(me.start)}"></div><div><label class="f" for="to">To</label><input id="to" name="end" type="time" value="${esc(me.end)}"></div></div>
            <div><span class="f">Time zone</span><p class="tzshow" style="margin:0"><span id="tzname">${esc(zoneName(me.tz))}</span> · <button type="button" class="link" id="tzchange">Change</button></p>
              <select name="tz" id="tz" aria-label="Time zone" hidden>${zones.map((z) => `<option value="${esc(z)}" ${z === me.tz ? 'selected' : ''}>${esc(zoneName(z))}</option>`).join('')}</select></div></div></div>
        <div class="section"><div><h3>Countries</h3><p class="small muted">Octet checks the candidate's phone and computer when they join. Both must be in the same country, and you must allow that country here.</p></div>
          <div class="stack"><div class="seg"><label><input type="radio" name="mode" value="allow" ${me.policy.mode === 'allow' ? 'checked' : ''}>Allow only these</label>
            <label><input type="radio" name="mode" value="block" ${me.policy.mode === 'block' ? 'checked' : ''}>Block these</label></div>
            <div><label class="f" for="cpick" id="clabel">${me.policy.mode === 'block' ? 'Blocked countries' : 'Allowed countries'}</label><div class="cpick${me.policy.mode === 'block' ? ' block' : ''}" id="cchips"><input id="cpick" list="clist" placeholder="Add a country" autocomplete="off"></div>
              <p class="small" id="csum" style="margin:8px 0 0"></p>
              <datalist id="clist">${COUNTRIES.map(([, n]) => `<option value="${esc(n)}"></option>`).join('')}</datalist>
              <input type="hidden" name="countries" id="countries" value="${esc(me.policy.countries.join(', '))}"></div>
            <div class="chips"><button type="button" class="sm ghost" data-preset="allow|US, CA">Allow only US and Canada</button>
              <button type="button" class="sm ghost" data-preset="block|${sanctioned.join(', ')}">Block ${esc(sanctioned.map(countryName).join(', '))}</button></div></div></div>
        ${site.lfa ? `<div class="section" id="extra"><div><h3>Stronger check</h3><p class="small muted">For high-stakes roles.</p></div>
          <div><label style="display:flex;gap:10px;align-items:center;font-weight:500"><input type="checkbox" name="requireApp" id="requireApp" ${me.requireApp ? 'checked' : ''}> Require the Octet Location app</label>
            <p class="small muted" style="margin:8px 0 0">Candidates install the free Octet Location app, and the invite tells them how. Spoofed GPS and emulators fail.</p></div></div>` : ''}
      </div>
      <div class="formfoot"><button class="lg">${first ? 'Create my booking link' : 'Save'}</button></div></form></main>`,
    {
      me,
      active: 'setup',
      site,
      script: `const sel = document.getElementById('tz'), show = document.getElementById('tzname');
${first ? `const z = Intl.DateTimeFormat().resolvedOptions().timeZone; if ([...sel.options].some((o) => o.value === z)) { sel.value = z; show.textContent = z.replace(/_/g, ' '); }` : ''}
document.getElementById('tzchange').onclick = (e) => { sel.hidden = false; e.target.parentNode.hidden = true; sel.focus(); };
const COUNTRIES = ${json(COUNTRIES)}, byCode = new Map(COUNTRIES), field = document.getElementById('countries'), pick = document.getElementById('cpick'), box = document.getElementById('cchips');
const codes = () => field.value.split(/[^A-Z]+/).filter((c) => c.length === 2);
const mode = () => document.querySelector('input[name=mode]:checked')?.value ?? 'allow';
const list = (xs) => (xs.length < 2 ? xs.join('') : xs.slice(0, -1).join(', ') + ' and ' + xs.at(-1));
function render() {
  const THE = new Set(['US', 'GB', 'NL', 'AE', 'PH', 'BS', 'GM', 'DO', 'CF', 'CD', 'MV', 'SB', 'MH', 'KY', 'VA', 'SC', 'KM']);
  const blocking = mode() === 'block', names = codes().map((c) => (THE.has(c) ? 'the ' : '') + (byCode.get(c) ?? c));
  box.classList.toggle('block', blocking);
  document.getElementById('clabel').textContent = blocking ? 'Blocked countries' : 'Allowed countries';
  document.getElementById('csum').textContent = blocking
    ? (names.length ? 'Candidates can join from anywhere except ' + list(names) + '.' : 'Candidates can join from anywhere.')
    : (names.length ? 'Candidates can join only from ' + list(names) + '.' : 'No one can join yet. Add at least one country.');
  for (const c of box.querySelectorAll('.cchip')) c.remove();
  for (const code of codes()) {
    const chip = document.createElement('span'), x = document.createElement('button');
    chip.className = 'cchip'; chip.textContent = byCode.get(code) ?? code;
    x.type = 'button'; x.textContent = '×'; x.setAttribute('aria-label', 'Remove ' + chip.textContent);
    x.onclick = () => { field.value = codes().filter((c) => c !== code).join(', '); render(); };
    chip.append(x); box.insertBefore(chip, pick);
  }
}
function add() {
  const v = pick.value.trim().toLowerCase(); if (!v) return;
  const hit = COUNTRIES.find(([c, n]) => n.toLowerCase() === v || c.toLowerCase() === v);
  if (!hit) return;
  if (!codes().includes(hit[0])) field.value = [...codes(), hit[0]].join(', ');
  pick.value = ''; render();
}
pick.addEventListener('change', add);
pick.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } });
render();
for (const r of document.querySelectorAll('input[name=mode]')) r.addEventListener('change', render);
for (const b of document.querySelectorAll('[data-preset]')) b.onclick = () => { const [mode, list] = b.dataset.preset.split('|');
  document.querySelector('input[name=mode][value=' + mode + ']').checked = true; field.value = list; render(); };`,
    },
  );
}

export function interviewPage({ me, b, participants, publicUrl, site }) {
  const fmtDelta = (ms) => (ms < 90e3 ? `${Math.round(ms / 1000)} seconds` : `${Math.round(ms / 60e3)} minutes`);
  const events = [{ at: b.created, html: `<span class="ic brand">${ICON.clock}</span><b>Booked</b><div class="small muted">by ${esc(b.name)} &lt;${esc(b.email)}&gt;</div>` }];
  for (const c of b.checks ?? []) {
    events.push({
      at: c.at,
      html: `<span class="ic ${c.pass ? 'ok' : 'bad'}">${c.pass ? ICON.check : '✕'}</span><b>${c.mode === 'test' ? 'Setup test' : 'Location check'}: ${c.pass ? 'passed' : 'failed'}</b>
        <div class="small muted">${c.pass ? '' : `${esc(c.detail)}<br>`}Phone: ${deviceLine(c.phone)}<br>Computer: ${deviceLine(c.laptop)}</div>`,
    });
  }
  const passes = (b.checks ?? []).filter((c) => c.pass && c.mode === 'join');
  for (const j of b.joins ?? []) events.push({ at: j.at, html: `<span class="ic brand">${ICON.video}</span><b>Sent into the call</b><div class="small muted">by a passing check</div>` });
  for (const p of participants ?? []) {
    if (p.name === me.name) {
      events.push({ at: p.joined, html: `<span class="ic">${ICON.video}</span><b>You joined the Meet call</b><div class="small muted">from Google Meet</div>` });
      continue;
    }
    const before = passes.filter((c) => Date.parse(c.at) <= Date.parse(p.joined)).at(-1);
    const delta = before ? Date.parse(p.joined) - Date.parse(before.at) : null;
    events.push({
      at: p.joined,
      html: `<span class="ic ${delta !== null && delta > 5 * 60e3 ? 'bad' : 'brand'}">${ICON.video}</span><b>${esc(p.name)} joined the Meet call</b>
        <div class="small muted">from Google Meet${delta !== null ? ` · ${fmtDelta(delta)} after the passing check` : ' · no passing check before this'}${delta !== null && delta > 5 * 60e3 ? ' · <b style="color:var(--warn)">long gap</b>' : ''}</div>`,
    });
  }
  events.sort((x, y) => Date.parse(x.at) - Date.parse(y.at));
  const claimsOf = (tok) => {
    try {
      return JSON.parse(Buffer.from(tok.split('.')[1], 'base64url').toString());
    } catch {
      return null;
    }
  };
  const receipts = (b.checks ?? [])
    .map((c, i) => {
      const dev = (label, icon, v, tok) => {
        if (!v) return `<div><b>${icon} ${label}</b><p class="small muted">No verdict from Octet.</p></div>`;
        const claims = tok ? claimsOf(tok) : null;
        return `<div><b style="display:flex;gap:8px;align-items:center">${icon} ${label}</b><dl class="kv">
          ${v.method === 'lfa'
            ? `<dt>Country checked</dt><dd>${esc(countryName(v.geofence ?? v.country))} <span class="faint">(geofence)</span></dd><dt>Phone says</dt><dd>${esc(v.claimedRegion ?? 'Not stated')} <span class="faint">(proof.claimed_region)</span></dd><dt>Proof</dt><dd>Octet Location app, hardware-attested (Octet LFA)</dd>`
            : `<dt>Country</dt><dd>${esc(countryName(v.country))}</dd><dt>Confidence</dt><dd>${Math.round((v.confidence ?? 0) * 100)}%</dd><dt>VPN / proxy</dt><dd>${v.alarm === 'none' ? 'Not detected' : `Flagged (${esc(v.alarm)})`}</dd>`}
          <dt>Signed by</dt><dd>${tok ? `Octet${v.method === 'lfa' ? ' LFA' : ''} · key <code>${esc(v.kid)}</code> · <span style="color:var(--ok)">signature verified</span>` : 'Test mode: not signed by Octet'}</dd>
          ${claims?.iat ? `<dt>Issued</dt><dd><span data-iso="${new Date(claims.iat * 1000).toISOString()}" data-fmt="time"></span></dd>` : ''}</dl>
          ${tok ? `<details style="margin-top:8px"><summary>Octet's signed verdict</summary><pre class="raw">${esc(tok)}</pre></details>` : ''}</div>`;
      };
      return `<div class="card pad" style="margin-top:14px"><div class="head" style="margin-bottom:12px;align-items:center"><h3 style="margin:0">${c.mode === 'test' ? 'Setup test' : 'Join check'} ${i + 1} · <span data-iso="${esc(c.at)}" data-fmt="time"></span></h3>
        <span style="display:flex;gap:6px">${c.vpn ? '<span class="pill warn" title="Octet flagged a VPN or proxy. The check still passed; you can ask the candidate to turn it off.">VPN flagged</span>' : ''}<span class="pill ${c.pass ? 'ok' : 'bad'}">${c.pass ? 'Passed' : 'Failed'}</span></span></div>
        <div class="grid2">${dev('Phone', ICON.phone, c.phone, c.tokens?.phone)}${dev('Computer', ICON.laptop, c.laptop, c.tokens?.laptop)}</div>
        ${!c.pass && c.detail ? `<p class="small" style="margin:14px 0 0">The candidate saw: ${esc(c.detail)}</p>` : ''}
        ${!c.pass && c.debug ? `<p class="small faint" style="margin:6px 0 0">Technical reason: <code>${esc(c.debug)}</code></p>` : ''}
        <p class="small faint" style="margin:14px 0 0">Policy: ${esc(policyText(c.policy ?? me.policy))}.</p></div>`;
    })
    .join('');
  const warnings = [b.calendar?.warning, b.inviteError, b.room && b.room.open === false ? "Google wouldn't make this Meet room open to anyone with the link: the candidate asks to join, and you let them in." : '']
    .filter(Boolean)
    .map((w) => `<div class="banner" style="margin-top:12px">${esc(w)}</div>`)
    .join('');
  return layout(
    `${b.name}: interview`,
    `<main class="page wrap">
      <p class="small" style="margin-bottom:16px"><a href="/app">← Interviews</a></p>
      <div class="head"><div style="display:flex;gap:14px;align-items:center"><span class="avatar lg">${esc(initials(b.name))}</span>
        <div><h1 style="margin:0">${esc(b.name)}</h1><p class="muted" style="margin:0">${esc(b.email)} · <span data-iso="${esc(b.start)}"></span></p></div></div>
        ${statusPill(b)}</div>
      <div class="card pad" style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
        ${b.cancelled ? '' : `<a class="btn" href="/host/${esc(b.hostToken)}" target="_blank" rel="noopener">${ICON.video} Join as host</a>`}
        <button class="ghost" type="button" data-copy="${esc(`${publicUrl}/j/${b.token}`)}">Copy candidate's join link</button>
        ${b.calendar?.link ? `<a class="btn ghost" href="${esc(b.calendar.link)}" target="_blank" rel="noopener">Open in Google Calendar</a>` : ''}
        <span class="spacer"></span>
        ${
          b.cancelled
            ? ''
            : `<form method="post" action="/app/interviews/${esc(b.id)}/open" style="margin:0"><button class="ghost">${b.openNow ? 'Close early joining' : 'Let them join now'}</button></form>
          <form method="post" action="/app/interviews/${esc(b.id)}/cancel" style="margin:0" data-confirm="Cancel this interview? The candidate is notified."><button class="danger">Cancel interview</button></form>`
        }
      </div>
      ${warnings}
      <div class="grid2" style="margin-top:20px;align-items:start;grid-template-columns:1fr 1.25fr">
        <div class="card pad"><h2 style="margin-bottom:18px">Proof timeline</h2><ul class="tl">${events.map((e) => `<li>${e.html}<div class="small faint"><time data-iso="${esc(e.at)}" data-fmt="time"></time></div></li>`).join('')}</ul>
          ${participants === null && (b.joins ?? []).length ? '<p class="small faint" style="margin:16px 0 0">Meet join times show here once Google reports them.</p>' : ''}</div>
        <div><h2>Signed receipts</h2><p class="small muted" style="margin:0">The verdicts Octet signed for each check. Anyone can verify them against Octet's published keys.</p>${receipts || '<div class="card pad small muted" style="margin-top:14px">No checks yet. They appear when the candidate joins or tests their setup.</div>'}</div>
      </div>
    </main>`,
    { me, active: 'app', site, script: `for (const b of document.querySelectorAll('[data-copy]')) b.onclick = () => { navigator.clipboard.writeText(b.dataset.copy); b.textContent = 'Copied'; };` },
  );
}

export function outboxPage({ me, mail, site }) {
  return layout(
    'Outbox',
    `<main class="page wrap"><div class="head"><div><h1>Outbox</h1><p class="muted" style="margin:0">What the app would email while Google isn't connected.</p></div></div>
    <div class="card">${
      mail
        .map(
          (x, i) => `<div class="pad" ${i ? 'style="border-top:1px solid var(--line)"' : ''}><b>${esc(x.subject)}</b><div class="small faint">To ${esc(x.to)} · <span data-iso="${esc(x.at)}"></span>${x.ics ? ` · <a href="${esc(x.ics)}">calendar file</a>` : ''}</div>
          <pre style="white-space:pre-wrap;font:inherit;font-size:14px;margin:8px 0 0" class="muted">${esc(x.body).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1">$1</a>')}</pre></div>`,
        )
        .join('') || '<div class="empty">Nothing yet.</div>'
    }</div></main>`,
    { me, site },
  );
}

// ---------------------------------------------------------------- candidates: booking

export function bookPage({ r, slots, site }) {
  return layout(
    `Book: ${r.title} with ${r.name}`,
    `<main class="page"><div class="wrap"><div class="card book" style="max-width:980px;margin:0 auto">
      <div class="info">
        <span class="avatar lg">${esc(initials(r.name))}</span>
        <p class="muted" style="margin:14px 0 2px">${esc(r.name)}${r.company ? ` · ${esc(r.company)}` : ''}</p>
        <h1 style="font-size:24px">${esc(r.title)}</h1>
        <ul class="facts"><li>${ICON.clock}${r.duration} minutes</li><li>${ICON.video}Google Meet</li>
          <li>${ICON.shield(18)}<span>Location check when you join<br><span class="small faint" style="font-weight:400">When you join, you'll scan a QR code with your phone. It takes a few seconds.</span></span></li></ul>
      </div>
      <div class="pick">
        <h2 id="pickTitle">Select a date and time</h2>
        <p class="small faint" id="tzline" style="margin:0"></p>
        <div class="cal" id="cal">
          <div><div class="month"><button type="button" id="prev" aria-label="Previous month">‹</button><b id="mon"></b><button type="button" id="next" aria-label="Next month">›</button></div>
            <div class="days7" id="grid"></div></div>
          <div><b id="dayLabel" class="small"></b><div class="times" id="times" style="margin-top:10px"></div></div>
        </div>
        <form method="post" id="form" hidden class="stack" style="max-width:420px;margin-top:18px">
          <input type="hidden" name="start" id="start">
          <div><span class="pill brand" id="chosen"></span></div>
          <div><label class="f" for="nm">Your name</label><input id="nm" name="name" required autocomplete="name"></div>
          <div><label class="f" for="em">Email</label><input id="em" name="email" type="email" required autocomplete="email"></div>
          <label class="small" style="display:flex;gap:10px;align-items:flex-start;cursor:pointer"><input type="checkbox" name="adult" required style="margin-top:3px"><span>I'm 18 or older.</span></label>
          <p class="small muted">You'll get a Google Calendar invite with your join link. When you join, Octet checks which country your phone and computer are in. <a href="/privacy">Privacy</a></p>
          <div style="display:flex;gap:8px"><button type="button" class="ghost" id="back">Back</button><button>Schedule interview</button></div>
        </form>
      </div>
    </div></div></main>${footer()}`,
    {
      site,
      script: `const SLOTS = ${json(slots)};
const $ = (id) => document.getElementById(id);
const key = (d) => d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
const byDay = {};
for (const s of SLOTS) (byDay[key(new Date(s.start))] ??= []).push(s);
$('tzline').textContent = 'Times shown in your time zone (' + Intl.DateTimeFormat().resolvedOptions().timeZone.replace(/_/g, ' ') + ')';
const first = SLOTS.length ? new Date(SLOTS[0].start) : new Date(), last = SLOTS.length ? new Date(SLOTS.at(-1).start) : new Date();
let view = new Date(first.getFullYear(), first.getMonth(), 1), sel = null;
function draw() {
  $('mon').textContent = view.toLocaleDateString([], { month: 'long', year: 'numeric' });
  $('prev').disabled = view <= new Date(first.getFullYear(), first.getMonth(), 1);
  $('next').disabled = view >= new Date(last.getFullYear(), last.getMonth(), 1);
  const dows = [...Array(7)].map((_, i) => '<div class="dow">' + new Date(2026, 1, i + 1).toLocaleDateString([], { weekday: 'short' }).slice(0, 2) + '</div>').join('');
  const lead = view.getDay(), n = new Date(view.getFullYear(), view.getMonth() + 1, 0).getDate();
  let cells = '<div></div>'.repeat(lead);
  for (let d = 1; d <= n; d++) {
    const k = view.getFullYear() + '-' + (view.getMonth() + 1) + '-' + d, has = byDay[k];
    cells += '<button type="button" ' + (has ? 'class="avail' + (sel === k ? ' sel' : '') + '" data-k="' + k + '" aria-label="' + new Date(view.getFullYear(), view.getMonth(), d).toDateString() + ', available"' : 'disabled') + '>' + d + '</button>';
  }
  $('grid').innerHTML = dows + cells;
  if (!SLOTS.length) $('times').innerHTML = '<p class="small muted">No times available in the next two weeks.</p>';
}
function pickDay(k) {
  sel = k; draw();
  const list = byDay[k];
  $('dayLabel').textContent = new Date(list[0].start).toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
  $('times').innerHTML = list.map((s) => '<button type="button" data-s="' + s.start + '">' + new Date(s.start).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) + '</button>').join('');
}
$('grid').onclick = (e) => { const b = e.target.closest('button[data-k]'); if (b) pickDay(b.dataset.k); };
$('times').onclick = (e) => {
  const b = e.target.closest('button[data-s]'); if (!b) return;
  $('start').value = b.dataset.s;
  $('chosen').textContent = new Date(b.dataset.s).toLocaleString([], { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  $('cal').hidden = true; $('form').hidden = false; $('pickTitle').textContent = 'Enter your details'; $('nm').focus();
};
$('back').onclick = () => { $('cal').hidden = false; $('form').hidden = true; $('pickTitle').textContent = 'Select a date and time'; };
$('prev').onclick = () => { view = new Date(view.getFullYear(), view.getMonth() - 1, 1); draw(); };
$('next').onclick = () => { view = new Date(view.getFullYear(), view.getMonth() + 1, 1); draw(); };
draw();
if (SLOTS.length) pickDay(key(first));`,
    },
  );
}

export function bookedPage({ b, r, publicUrl, site, app }) {
  return layout(
    'Booked',
    `<main class="page"><div class="narrow"><div class="card pad center">
      <div class="big ok">${ICON.check}</div>
      <h1>You're booked</h1>
      <p style="font-size:17px;margin:12px 0 4px"><b data-iso="${esc(b.start)}"></b></p>
      <p class="muted">${esc(r.title)} with ${esc(r.name)}${r.company ? `, ${esc(r.company)}` : ''} · Google Meet</p>
      <p>A calendar invite is on its way to <b>${esc(b.email)}</b>.</p>
      <div class="card pad" style="text-align:left;background:var(--surface-2);box-shadow:none;margin:20px 0">
        <h3>When it's time</h3>
        <ol class="small muted" style="margin:8px 0 0;padding-left:18px"><li>Click <b>Join</b> in the invite, on the computer you'll use for the call.</li>
        ${app
          ? `<li>Scan the code with the <b>Octet Location app</b> on your phone. ${esc(r.name)} asks for it: install it before the interview (<a href="${OCTET_LOCATION_APP.ios}" target="_blank" rel="noopener">App Store</a> · <a href="${OCTET_LOCATION_APP.android}" target="_blank" rel="noopener">Google Play</a>).</li>`
          : "<li>Scan the QR code with your phone's camera. Have your phone with you.</li>"}<li>If the check passes, you go straight into the call.</li></ol>
      </div>
      <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap"><a class="btn" href="/t/${esc(b.token)}">Test your setup now</a><a class="btn ghost" href="${esc(`${publicUrl}/invite/${b.token}.ics`)}">Add to calendar</a></div>
    </div></div></main>`,
    { site },
  );
}

// ---------------------------------------------------------------- candidates: joining

const PRETEND = (id, label) => `<label class="mock">Test mode, Octet isn't connected. ${label}
  <select id="${id}"><option value="US">in the US</option><option value="US-VPN">in the US, on a VPN</option><option value="CA">in Canada</option>
  <option value="DO">in the Dominican Republic</option><option value="DO-VPN">in the Dominican Republic, on a VPN</option><option value="KP">in North Korea</option><option value="IR">in Iran</option></select></label>`;

export function joinPage({ b, r, mode, edge, collectorTag, site, outcome, app }) {
  const test = mode === 'test';
  const lfa = Boolean(app); // the recruiter requires the Octet Location app
  const steps = lfa
    ? [
        ['Check this computer', 'Happens by itself, in a few seconds.'],
        ['Scan with the Octet Location app', "It confirms your phone is in the same allowed country, signed by the phone's own hardware."],
      ]
    : [
        ['Scan with your phone', "Open your phone's camera and point it at the code."],
        ['We check both devices', 'Octet checks that your phone and this computer are in the same allowed country.'],
      ];
  return layout(
    test ? 'Test your setup' : `Join: ${r.title}`,
    `<main class="page"><div class="wrap"><div class="card join" style="max-width:940px;margin:0 auto">
      <div class="left">
        <p class="muted" style="margin:0 0 4px">${esc(r.name)}${r.company ? ` · ${esc(r.company)}` : ''}</p>
        <h1>${test ? 'Test your setup' : esc(r.title)}</h1>
        <p class="muted">${test ? 'The same check as on the day, without joining the call.' : `<span data-iso="${esc(b.start)}"></span> · Google Meet`}</p>
        <ol class="steps">
          <li class="now" id="st1"><span class="n">1</span><div><b>${steps[0][0]}</b><div class="small muted">${steps[0][1]}</div></div></li>
          <li id="st2"><span class="n">2</span><div><b>${steps[1][0]}</b><div class="small muted">${steps[1][1]}</div></div></li>
          <li id="st3"><span class="n">3</span><div><b>${test ? "You're all set" : "You're in"}</b><div class="small muted">${test ? 'On the day, it takes the same few seconds.' : 'This computer goes straight into the call.'}</div></div></li>
        </ol>
        ${site.mock ? PRETEND('pretend-laptop', 'Pretend this computer is:') : ''}
        <p class="small faint" style="margin:22px 0 0">${esc(r.name)} sees whether you passed, each device's country, and whether Octet flagged a VPN. <a href="/privacy">Privacy</a></p>
      </div>
      <div class="right" id="body"><div class="spin lg"></div><p class="muted" style="margin-top:16px">Getting ready…</p></div>
    </div></div></main>`,
    {
      head: collectorTag,
      site,
      script: `const T = ${json({ token: b.token, mode, mock: site.mock, edge, lfa, outcome, app: OCTET_LOCATION_APP })};
const ICONS = ${json({ check: ICON.check, clock: ICON.clock, phone: ICON.phone })};
const $ = (id) => document.getElementById(id);
const body = (html) => { $('body').innerHTML = html; };
const step = (n) => { for (let i = 1; i <= 3; i++) $('st' + i).className = i < n ? 'done' : i === n ? 'now' : ''; };
const api = async (path, opts) => (await fetch(path, { method: 'POST', ...opts })).json();
let visit, timer, state = 'waiting';
const opened = Date.now();
const again = () => '<a class="btn" href="' + location.pathname + '">Try again</a>';
${SIGNED_JS}
const cname = (cc) => { try { return cc ? new Intl.DisplayNames(['en'], { type: 'region' }).of(cc) : ''; } catch { return cc || ''; } };
function signed(title, country, note, then) {
  body('<canvas class="sig" id="sig" aria-hidden="true"></canvas><h2>' + title + '</h2><p class="sig-by">Signed by Octet' + (country ? ' · ' + cname(country) : '') + '</p>' + (note ? '<p class="muted small" style="margin:0">' + note + '</p>' : ''));
  const ms = signedMoment($('sig'));
  if (then) setTimeout(then, ms);
}
async function intoCall(visitId) {
  const go = await api('/api/visit/' + visitId + '/go');
  if (go.url) location.href = go.url;
  else body('<p>' + (go.error || 'Something went wrong') + '</p>');
}
async function start() {
  // Back from Octet's phone check (LFA): show how it went.
  if (T.outcome) {
    if (T.outcome.pass) {
      step(4);
      if (T.mode === 'test') return signed("You're all set", T.outcome.country, 'On the day, it takes the same few seconds.');
      return signed("You're in", T.outcome.country, 'Taking you into the call…', () => intoCall(T.outcome.visit));
    }
    step(2);
    return body('<div class="big bad">✕</div><h2>We couldn\\'t verify your location</h2><p class="muted">' + T.outcome.detail + '</p>' + again());
  }
  const pretend = $('pretend-laptop')?.value;
  visit = await api('/api/visit?' + new URLSearchParams({ token: T.token, mode: T.mode, ...(pretend ? { pretend } : {}) }));
  if (visit.error) return body('<div class="big bad">!</div><p>' + visit.error + '</p>');
  if (!visit.window.ok) {
    body('<div class="big brand">' + ICONS.clock + '</div><h2>Not yet</h2><p class="muted">' + visit.window.message + '</p>' +
      (visit.window.opens ? '<p class="small faint">This page opens the check by itself when it is time.</p><a class="btn ghost" href="/t/' + T.token + '">Test your setup now</a>' : ''));
    return setTimeout(() => location.reload(), 30000);
  }
  if (!T.mock) octet.start({ apiUrl: T.edge, sessionRef: visit.laptop.sessionRef, challenge: visit.laptop.challenge });
  if (T.lfa) return lfaStep();
  newCode();
  poll();
}
// LFA: the computer is checked first, then Octet's page shows a QR code for the Octet Location app.
function lfaStep() {
  body('<div class="big brand">' + ICONS.phone + '</div><h2>Confirm with your phone</h2>' +
    '<p class="muted">Next, Octet shows a code to scan with the <b>Octet Location app</b>. Have your phone with you, with location on.</p>' +
    '<p class="small">Don\\'t have the app? <a href="' + T.app.ios + '" target="_blank" rel="noopener">App Store</a> · <a href="' + T.app.android + '" target="_blank" rel="noopener">Google Play</a></p>' +
    '<button class="lg" id="lfaGo">Continue</button>');
  $('lfaGo').onclick = async () => {
    $('lfaGo').disabled = true;
    $('lfaGo').innerHTML = '<span class="spin"></span> Checking this computer…';
    if (!T.mock) await Promise.race([octet.ready().catch(() => {}), new Promise((r) => setTimeout(r, 4000))]);
    const r = await api('/api/visit/' + visit.id + '/lfa');
    if (r.url) { step(2); location.href = r.url; return; }
    step(1);
    body('<div class="big bad">✕</div><h2>We couldn\\'t verify your location</h2><p class="muted">' + (r.error || 'Something went wrong') + '</p>' + again());
  };
}
async function newCode() {
  // Octet's verdict for this computer lasts 5 minutes: after 4 minutes of waiting, start over with a fresh one.
  if (Date.now() - opened > 4 * 60e3) return location.reload();
  const a = await api('/api/visit/' + visit.id + '/attempt');
  if (a.error) return body('<p>' + a.error + '</p>');
  clearInterval(timer);
  const P = 4 * 100;
  body('<b style="font-size:17px">Scan with your phone\\'s camera</b>' +
    '<div class="qr">' + a.qrSvg + '<svg class="ring" viewBox="0 0 100 100" preserveAspectRatio="none"><rect x="0.5" y="0.5" width="99" height="99" rx="9" pathLength="' + P + '" stroke-dasharray="' + P + '" id="ring" vector-effect="non-scaling-stroke"/></svg></div>' +
    '<div class="status"><span class="spin"></span><span id="msg">Waiting for your phone…</span></div>' +
    '<p class="small faint" style="margin:0">New code in <span id="left"></span></p>' +
    '<p class="small" style="margin-top:14px"><a href="' + a.phoneUrl + '" target="_blank" rel="noopener">No phone camera? Open the phone step here</a></p>');
  const draw = () => {
    const left = Math.max(0, (a.expiresAt - Date.now()) / 1000);
    if (left <= 0 && state === 'waiting') return newCode();
    if ($('left')) $('left').textContent = Math.round(left) + 's';
    if ($('ring')) $('ring').style.strokeDashoffset = P * (1 - left / 60);
  };
  draw();
  timer = setInterval(draw, 1000);
}
async function poll() {
  const s = await (await fetch('/api/visit/' + visit.id)).json();
  if (s.state === 'waiting' && state !== 'waiting') { state = 'waiting'; step(1); await newCode(); return setTimeout(poll, 1200); }
  state = s.state;
  if (s.state === 'scanned' || s.state === 'checking') {
    clearInterval(timer); step(2);
    if ($('msg')) $('msg').textContent = 'Phone connected. Checking both devices…';
  }
  if (s.state === 'pass') return passed(s.country);
  if (s.state === 'fail') {
    clearInterval(timer); step(2);
    body('<div class="big bad">✕</div><h2>We couldn\\'t verify your location</h2><p class="muted">' + s.detail + '</p><button id="retry">Try again</button>');
    $('retry').onclick = () => location.reload();
    return;
  }
  setTimeout(poll, 1200);
}
async function passed(country) {
  step(3); clearInterval(timer);
  if (T.mode === 'test') return signed("You're all set", country, 'On the day, it takes the same few seconds.');
  signed("You're in", country, 'Taking you into the call…', () => intoCall(visit.id));
}
if ($('pretend-laptop')) $('pretend-laptop').onchange = () => visit && api('/api/visit/' + visit.id + '/pretend?value=' + $('pretend-laptop').value);
start();`,
    },
  );
}

export function phonePage({ ok, message, attempt, r, edge, collectorTag, site }) {
  if (!ok) return layout('Location check', `<main class="phone"><div class="big bad">!</div><h1>Scan again</h1><p class="muted">${esc(message)}</p></main>`, { bare: true, site });
  return layout(
    'Location check',
    `<main class="phone">
      <div id="body"><div class="spin lg" style="margin:0 auto 18px"></div><h1>Checking this phone</h1><p class="muted">Keep this page open for a few seconds.</p></div>
      ${site.mock ? `<div style="max-width:340px;width:100%">${PRETEND('pretend-phone', 'Pretend this phone is:')}<button id="run" class="lg block">Run the check</button></div>` : ''}
      <p class="small faint" style="margin-top:28px">${r ? `${esc(r.title)} with ${esc(r.name)}<br>` : ''}Location check by Octet · <a href="/privacy">Privacy</a></p>
    </main>`,
    {
      head: collectorTag,
      bare: true,
      site,
      script: `const A = ${json({ path: attempt.path, sessionRef: attempt.sessionRef, challenge: attempt.challenge, mock: site.mock, edge })};
const ICONS = ${json({ check: ICON.check })};
const $ = (id) => document.getElementById(id);
async function run(pretend) {
  $('body').innerHTML = '<div class="spin lg" style="margin:0 auto 18px"></div><h1>Checking this phone</h1><p class="muted">Keep this page open for a few seconds.</p>';
  if (!A.mock) {
    octet.start({ apiUrl: A.edge, sessionRef: A.sessionRef, challenge: A.challenge });
    await Promise.race([octet.ready().catch(() => {}), new Promise((r) => setTimeout(r, 4000))]);
  }
  const q = pretend ? '?pretend=' + pretend : '';
  const r = await (await fetch('/api/phone/' + A.path + '/done' + q, { method: 'POST' })).json();
  $('body').innerHTML = r.pass
    ? '<div class="big ok">' + ICONS.check + '</div><h1>Done</h1><p class="muted">You can put your phone away. Your computer is joining the call.</p>'
    : '<div class="big bad">✕</div><h1>Not verified</h1><p class="muted">' + (r.detail || r.error || 'Something went wrong') + '</p><p class="small">Scan the new code on your computer to try again.</p>';
}
if (A.mock) { $('body').innerHTML = '<div class="big brand">' + ICONS.check + '</div><h1>Location check</h1><p class="muted">Pick where this phone should pretend to be.</p>';
  $('run').onclick = () => { const v = $('pretend-phone').value; $('run').parentElement.remove(); run(v); }; }
else run();`,
    },
  );
}

export function meetPage({ b, r, site }) {
  return layout(
    'In the call',
    `<main class="page"><div class="narrow"><div class="card pad center"><div class="big brand">${ICON.video}</div><h1>You're in the call</h1>
    <p class="muted">${esc(r.title)}: ${esc(b.name)} and ${esc(r.name)}</p>
    <p class="small faint">This page stands in for the Google Meet room on copies without Google connected.</p></div></div></main>`,
    { site },
  );
}

