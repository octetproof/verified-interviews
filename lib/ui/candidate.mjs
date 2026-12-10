// The candidate's pages: booking, booked, joining (computer) and the phone step.
import { OCTET_LOCATION_APP } from '../lfa.mjs';
import { esc, json, initials, ICON, SIGNED_JS, layout, footer } from './layout.mjs';

export function bookPage({ r, slots, site }) {
  return layout(
    `Book: ${r.title} with ${r.name}`,
    `<main class="page"><div class="wrap"><div class="card book w980">
      <div class="info">
        <span class="avatar lg">${esc(initials(r.name))}</span>
        <p class="muted t14b2">${esc(r.name)}${r.company ? ` · ${esc(r.company)}` : ''}</p>
        <h1 class="fs24">${esc(r.title)}</h1>
        <ul class="facts"><li>${ICON.clock}${r.duration} minutes</li><li>${ICON.video}Google Meet</li>
          <li>${ICON.shield(18)}<span>Location check when you join<br><span class="small faint fw400">When you join, you'll scan a QR code with your phone. It takes a few seconds.</span></span></li></ul>
      </div>
      <div class="pick">
        <h2 id="pickTitle">Select a date and time</h2>
        <p class="small faint m0" id="tzline"></p>
        <div class="cal" id="cal">
          <div><div class="month"><button type="button" id="prev" aria-label="Previous month">‹</button><b id="mon"></b><button type="button" id="next" aria-label="Next month">›</button></div>
            <div class="days7" id="grid"></div></div>
          <div><b id="dayLabel" class="small"></b><div class="times mt10" id="times"></div></div>
        </div>
        <form method="post" id="form" hidden class="stack w420 mt18">
          <input type="hidden" name="start" id="start">
          <div><span class="pill brand" id="chosen"></span></div>
          <div><label class="f" for="nm">Your name</label><input id="nm" name="name" required autocomplete="name"></div>
          <div><label class="f" for="em">Email</label><input id="em" name="email" type="email" required autocomplete="email"></div>
          <label class="small row10 items-start pointer"><input type="checkbox" name="adult" required class="mt3"><span>I'm 18 or older.</span></label>
          <p class="small muted">You'll get a Google Calendar invite with your join link. When you join, Octet checks which country your phone and computer are in. <a href="/privacy">Privacy</a></p>
          <div class="row8 actions"><button type="button" class="ghost" id="back">Back</button><button>Schedule interview</button></div>
        </form>
      </div>
    </div></div></main>${footer()}`,
    {
      site,
      candidate: true,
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
      <p class="fs17 t12b4"><b data-iso="${esc(b.start)}"></b></p>
      <p class="muted">${esc(r.title)} with ${esc(r.name)}${r.company ? `, ${esc(r.company)}` : ''} · Google Meet</p>
      <p>A calendar invite is on its way to <b>${esc(b.email)}</b>.</p>
      <div class="card pad inset">
        <h3>When it's time</h3>
        <ol class="small muted t8 pl18"><li>Click <b>Join</b> in the invite, on the computer you'll use for the call.</li>
        ${
          app
            ? `<li>Scan the code with the <b>Octet Location app</b> on your phone. ${esc(r.name)} asks for it: install it before the interview (<a href="${OCTET_LOCATION_APP.ios}" target="_blank" rel="noopener">App Store</a> · <a href="${OCTET_LOCATION_APP.android}" target="_blank" rel="noopener">Google Play</a>).</li>`
            : "<li>Scan the QR code with your phone's camera. Have your phone with you.</li>"
        }<li>If the check passes, the call opens and the recruiter lets you in.</li></ol>
      </div>
      <div class="row8 justify-center flex-wrap"><a class="btn" href="/t/${esc(b.token)}">Test your setup now</a><a class="btn ghost" href="${esc(`${publicUrl}/invite/${b.token}.ics`)}">Add to calendar</a></div>
    </div></div></main>`,
    { site, candidate: true },
  );
}

/** The join or test link, opened on a phone: it belongs on the computer, and this phone scans its code. */
export function onPhonePage({ b, r, mode, publicUrl, site, app }) {
  const link = `${publicUrl}/${mode === 'join' ? 'j' : 't'}/${b.token}`;
  const mail = `mailto:?subject=${encodeURIComponent(`${r.title} with ${r.name}`)}&body=${encodeURIComponent(link)}`;
  return layout(
    mode === 'join' ? `Join: ${r.title}` : 'Test your setup',
    `<main class="page"><div class="narrow"><div class="card pad center">
      <div class="big brand">${ICON.phone}</div>
      <h1>Open this on your computer</h1>
      <p class="muted">${mode === 'join' ? 'Join' : 'Test your setup'} on the computer you'll use for the call. You'll scan a code there with this phone${app ? ', using the Octet Location app' : ''}.</p>
      <div class="copy t16"><input readonly value="${esc(link)}" id="link"><button class="sm" type="button" id="copy">Copy</button></div>
      <p class="t14"><a href="${esc(mail)}">Email the link to yourself</a></p>
    </div></div></main>`,
    {
      site,
      candidate: true,
      script: `document.getElementById('copy').onclick = (e) => { navigator.clipboard.writeText(document.getElementById('link').value); e.target.textContent = 'Copied'; };`,
    },
  );
}

const PRETEND = (id, label) => `<label class="mock">Test mode, Octet isn't connected. ${label}
  <select id="${id}"><option value="US">in the US</option><option value="US-VPN">in the US, on a VPN</option><option value="CA">in Canada</option>
  <option value="DO">in the Dominican Republic</option><option value="DO-VPN">in the Dominican Republic, on a VPN</option><option value="KP">in North Korea</option><option value="IR">in Iran</option></select></label>`;

export function joinPage({ b, r, mode, edge, collectorTag, site, outcome, app }) {
  const test = mode === 'test';
  const lfa = Boolean(app); // the recruiter requires the Octet Location app
  const steps = lfa
    ? [
        ['Check this computer', 'Happens by itself, in a few seconds.'],
        [
          'Scan with the Octet Location app',
          "It confirms your phone is in the same allowed country, signed by the phone's own hardware.",
        ],
      ]
    : [
        ['Scan with your phone', "Open your phone's camera and point it at the code."],
        ['We check both devices', 'Octet checks that your phone and this computer are in the same allowed country.'],
      ];
  return layout(
    test ? 'Test your setup' : `Join: ${r.title}`,
    `<main class="page"><div class="wrap"><div class="card join w940">
      <div class="left">
        <p class="muted b4">${esc(r.name)}${r.company ? ` · ${esc(r.company)}` : ''}</p>
        <h1>${test ? 'Test your setup' : esc(r.title)}</h1>
        <p class="muted">${test ? 'The same check as on the day, without joining the call.' : `<span data-iso="${esc(b.start)}"></span> · Google Meet`}</p>
        <ol class="steps">
          <li class="now" id="st1"><span class="n">1</span><div><b>${steps[0][0]}</b><div class="small muted">${steps[0][1]}</div></div></li>
          <li id="st2"><span class="n">2</span><div><b>${steps[1][0]}</b><div class="small muted">${steps[1][1]}</div></div></li>
          <li id="st3"><span class="n">3</span><div><b>${test ? "You're all set" : "You're in"}</b><div class="small muted">${test ? 'On the day, it takes the same few seconds.' : 'This computer opens the call, and the recruiter lets you in.'}</div></div></li>
        </ol>
        ${site.mock ? PRETEND('pretend-laptop', 'Pretend this computer is:') : ''}
        <p class="small faint t22">${esc(r.name)} sees whether you passed, each device's country, and whether Octet flagged a VPN. <a href="/privacy">Privacy</a></p>
      </div>
      <div class="right" id="body"><div class="spin lg"></div><p class="muted mt16">Getting ready…</p></div>
    </div></div></main>`,
    {
      head: collectorTag,
      site,
      candidate: true,
      script: `const T = ${json({ token: b.token, mode, mock: site.mock, edge, lfa, outcome, local: !site.hosted, app: OCTET_LOCATION_APP })};
const cspNonce = document.currentScript.nonce;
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
  body('<canvas class="sig" id="sig" aria-hidden="true"></canvas><h2>' + title + '</h2><p class="sig-by">Signed by Octet' + (country ? ' · ' + cname(country) : '') + '</p>' + (note ? '<p class="muted small m0">' + note + '</p>' : ''));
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
      return signed("You're in", T.outcome.country, 'Opening the call…', () => intoCall(T.outcome.visit));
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
  if (!T.mock) octet.start({ cspNonce, apiUrl: T.edge, sessionRef: visit.laptop.sessionRef, challenge: visit.laptop.challenge });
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
  body('<b class="fs17">Scan with your phone\\'s camera</b>' +
    '<div class="qr">' + a.qrSvg + '<svg class="ring" viewBox="0 0 100 100" preserveAspectRatio="none"><rect x="0.5" y="0.5" width="99" height="99" rx="9" pathLength="' + P + '" stroke-dasharray="' + P + '" id="ring" vector-effect="non-scaling-stroke"/></svg></div>' +
    '<div class="status"><span class="spin"></span><span id="msg">Waiting for your phone…</span></div>' +
    '<p class="small faint m0">New code in <span id="left"></span></p>' +
    (T.local ? '<p class="small mt14"><a href="' + a.phoneUrl + '" target="_blank" rel="noopener">Open the phone step for local testing</a></p>' : ''));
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
  signed("You're in", country, 'Opening the call…', () => intoCall(visit.id));
}
if ($('pretend-laptop')) $('pretend-laptop').onchange = () => visit && api('/api/visit/' + visit.id + '/pretend?value=' + $('pretend-laptop').value);
start();`,
    },
  );
}

export function phonePage({ ok, message, attempt, r, edge, collectorTag, site }) {
  if (!ok)
    return layout(
      'Location check',
      `<main class="phone"><div class="big bad">!</div><h1>Scan again</h1><p class="muted">${esc(message)}</p></main>`,
      { bare: true, site },
    );
  return layout(
    'Location check',
    `<main class="phone">
      <div id="body"><div class="spin lg center-b18"></div><h1>Checking this phone</h1><p class="muted">Keep this page open for a few seconds.</p></div>
      ${site.mock ? `<div class="w340">${PRETEND('pretend-phone', 'Pretend this phone is:')}<button id="run" class="lg block">Run the check</button></div>` : ''}
      <p class="small faint mt28">${r ? `${esc(r.title)} with ${esc(r.name)}<br>` : ''}Location check by Octet · <a href="/privacy">Privacy</a></p>
    </main>`,
    {
      head: collectorTag,
      bare: true,
      site,
      script: `const A = ${json({ path: attempt.path, sessionRef: attempt.sessionRef, challenge: attempt.challenge, mock: site.mock, edge })};
const cspNonce = document.currentScript.nonce;
const ICONS = ${json({ check: ICON.check })};
const $ = (id) => document.getElementById(id);
async function run(pretend) {
  $('body').innerHTML = '<div class="spin lg center-b18"></div><h1>Checking this phone</h1><p class="muted">Keep this page open for a few seconds.</p>';
  if (!A.mock) {
    octet.start({ cspNonce, apiUrl: A.edge, sessionRef: A.sessionRef, challenge: A.challenge });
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
