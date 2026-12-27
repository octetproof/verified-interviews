// How many times pages were loaded: a total per day, kind of page and referring site. Nothing about the visitor is
// kept (no address, browser, cookie or time of day), so it can't say who visited or how many different people did.
// Kept in pageloads.json next to the app's data: { "2026-12-28": { "home": { "linkedin.com": 4, "direct": 9 } } }.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { isIP } from 'node:net';
import { dirname } from 'node:path';

const PAGES = [
  [/^\/$/, 'home'],
  [/^\/book\/[\w-]+$/, 'booking'],
  [/^\/j\/[\w-]+$/, 'join'],
];
// Crawlers and link previews that say what they are. Others are counted.
const BOTS = /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|headless|monitor|curl|wget|python|^node$|^$/i;
const KEEP_DAYS = 365;
// Anyone can send a made-up Referer, so a day holds a limited number of sites per page. The rest count as "other".
const MAX_SITES = 100;

export const pageKind = (path) => PAGES.find(([re]) => re.test(path))?.[1] ?? null;

/** The referring site's name only, never the page's address: "linkedin.com", "direct" (none sent) or "other". */
export function referringSite(referer, ownHost) {
  if (!referer) return 'direct';
  let host;
  try {
    host = new URL(referer).hostname.toLowerCase();
  } catch {
    return 'other';
  }
  if (host === ownHost) return 'this site';
  host = host.replace(/^www\./, '');
  if (isIP(host) || host.length > 100 || !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host)) return 'other';
  return host;
}

export function pageLoads(file, { ownHost, now = () => new Date(), saveAfter = 5000 } = {}) {
  let days = {};
  try {
    if (existsSync(file)) days = JSON.parse(readFileSync(file, 'utf8')) ?? {};
  } catch (err) {
    // A damaged count must not stop the app.
    console.error('page loads: starting again,', err.message);
  }
  let timer = null;
  function save() {
    clearTimeout(timer);
    timer = null;
    try {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(`${file}.tmp`, JSON.stringify(days, null, 2), { mode: 0o600 });
      renameSync(`${file}.tmp`, file);
    } catch (err) {
      console.error('page loads:', err.message);
    }
  }
  /** Delete days older than KEEP_DAYS. */
  function purge() {
    const cutoff = new Date(now().getTime() - KEEP_DAYS * 86400e3).toISOString().slice(0, 10);
    const old = Object.keys(days).filter((day) => day < cutoff);
    for (const day of old) delete days[day];
    if (old.length) save();
  }
  /** Count one page load. Skips other pages, prefetches and bots that identify themselves. */
  function count(path, headers) {
    const kind = pageKind(path);
    if (!kind || BOTS.test(headers['user-agent'] ?? '')) return;
    if (/prefetch/.test(headers['sec-purpose'] ?? headers.purpose ?? '')) return;
    const sites = ((days[now().toISOString().slice(0, 10)] ??= {})[kind] ??= {});
    let site = referringSite(headers.referer, ownHost);
    if (!Object.hasOwn(sites, site) && Object.keys(sites).length >= MAX_SITES) site = 'other';
    sites[site] = (Object.hasOwn(sites, site) ? sites[site] : 0) + 1;
    // Saved a few seconds later, so a burst of visits is one write. A restart loses at most those seconds.
    timer ??= setTimeout(save, saveAfter).unref();
  }
  return { count, purge, save, data: () => days };
}
