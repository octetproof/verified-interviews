// Pages that stand in for Google when it isn't connected: the outbox and the call.
import { esc, ICON, layout } from './layout.mjs';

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


export function meetPage({ b, r, site }) {
  return layout(
    'In the call',
    `<main class="page"><div class="narrow"><div class="card pad center"><div class="big brand">${ICON.video}</div><h1>You're in the call</h1>
    <p class="muted">${esc(r.title)}: ${esc(b.name)} and ${esc(r.name)}</p>
    <p class="small faint">This page stands in for the Google Meet room on copies without Google connected.</p></div></div></main>`,
    { site },
  );
}
