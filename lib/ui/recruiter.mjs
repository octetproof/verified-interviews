// The recruiter's pages: interviews, settings, one interview.
import { countryName, policyText } from '../rules.mjs';
import { esc, json, initials, ICON, layout } from './layout.mjs';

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
