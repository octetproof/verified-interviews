// What every page shares: escaping, icons, the page frame (header, footer, local times) and the signed moment.

// Static files (public/) change without a restart in dev; the version busts browser caches after a deploy.
const ASSET_VERSION = Date.now().toString(36);
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const json = (v) => JSON.stringify(v).replace(/</g, '\\u003c');
export const initials = (name) =>
  String(name ?? '?')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('');

export const SIGNED_JS = String.raw`// The signed moment (Octet visual system: the bar draws itself, then the convergence loop): six streams of bars draw in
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

export const ICON = {
  shield: (s = 22) =>
    `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 2.5 4 5.5v6.2c0 4.9 3.4 8.5 8 9.8 4.6-1.3 8-4.9 8-9.8V5.5l-8-3Z" fill="var(--brand)"/><path d="m8.5 12.2 2.4 2.4 4.8-5" stroke="var(--brand-ink)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  clock:
    '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  video:
    '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="6" width="13" height="12" rx="2"/><path d="m16 10 5-3v10l-5-3"/></svg>',
  pin: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 21s7-6.1 7-11.5A7 7 0 0 0 5 9.5C5 14.9 12 21 12 21Z"/><circle cx="12" cy="9.5" r="2.5"/></svg>',
  phone:
    '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18h2"/></svg>',
  laptop:
    '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="4" y="5" width="16" height="11" rx="1.5"/><path d="M2 19h20"/></svg>',
  check:
    '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
  google:
    '<svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>',
};

const LOCAL_TIMES = `
const fmtOpts = { full: { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }, time: { hour: 'numeric', minute: '2-digit', second: '2-digit' },
  date: { weekday: 'long', month: 'long', day: 'numeric' }, day: { day: 'numeric' }, mon: { month: 'short' } };
for (const e of document.querySelectorAll('[data-iso]')) e.textContent = new Date(e.dataset.iso).toLocaleString([], fmtOpts[e.dataset.fmt || 'full']);
for (const f of document.querySelectorAll('form[data-confirm]')) f.addEventListener('submit', (e) => { if (!confirm(f.dataset.confirm)) e.preventDefault(); });`;

export function layout(
  title,
  body,
  { head = '', script = '', bare = false, me = null, active = '', site = {}, candidate = false } = {},
) {
  const top = bare
    ? ''
    : `<header class="top"><div class="wrap">
        <a class="logo" href="${me ? '/app' : '/'}" aria-label="Octet Verified Interviews"><img class="octet-logo" src="/static/brand/octet-logotype-white.svg" alt="Octet"><span class="logo-div" aria-hidden="true"></span><span>Verified Interviews</span></a>
        ${me ? `<nav class="nav"><a href="/app" class="${active === 'app' ? 'on' : ''}">Interviews</a><a href="/app/setup" class="${active === 'setup' ? 'on' : ''}">Settings</a></nav>` : ''}
        <div class="spacer"></div>
        ${
          me
            ? `<span class="avatar hide-sm" title="${esc(me.email)}">${me.picture ? `<img src="${esc(me.picture)}" alt="" referrerpolicy="no-referrer">` : esc(initials(me.name))}</span>
               <form method="post" action="/signout" class="m0"><button class="ghost sm">Sign out</button></form>`
            : candidate
              ? '' // candidates never sign in
              : `<a class="btn ghost sm" href="/signin">Sign in</a><a class="btn sm hide-sm" href="/signin">Get your booking link</a>`
        }
      </div></header>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<link rel="stylesheet" href="/static/fonts.css?v=${ASSET_VERSION}">
<link rel="icon" href="/static/brand/octet-icon-black.svg" media="(prefers-color-scheme: light)"><link rel="icon" href="/static/brand/octet-icon-white.svg" media="(prefers-color-scheme: dark)">
<link rel="stylesheet" href="/static/app.css?v=${ASSET_VERSION}">${head}</head><body>${top}${body}<script nonce="__CSP_NONCE__">${LOCAL_TIMES}${script}</script></body></html>`;
}

export const footer =
  () => `<footer class="foot"><div class="wrap"><span>Verified Interviews · built on <a href="https://octetproof.com" rel="noopener">Octet</a> proof of location</span>
  <span class="spacer"></span><a href="/privacy">Privacy</a><a href="/terms">Terms</a></div></footer>`;
