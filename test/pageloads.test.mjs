import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { pageLoads, referringSite } from '../lib/pageloads.mjs';

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15';
const OWN = 'interviews.example.com';
function counter(t, now = () => new Date('2026-12-28T10:00:00Z')) {
  const dir = mkdtempSync(join(tmpdir(), 'vi-'));
  t.after(() => rmSync(dir, { recursive: true }));
  const file = join(dir, 'pageloads.json');
  return { file, loads: pageLoads(file, { ownHost: OWN, now }) };
}

test('page loads are totals per day, page and referring site, with nothing else kept', (t) => {
  const { file, loads } = counter(t);
  const headers = { 'user-agent': UA, 'x-forwarded-for': '203.0.113.9', cookie: 'secret' };
  loads.count('/', { ...headers, referer: 'https://www.linkedin.com/feed/update/123?who=me' });
  loads.count('/', { ...headers, referer: 'https://www.linkedin.com/' });
  loads.count('/', headers);
  loads.count('/book/sam-rivera', headers);
  loads.count('/j/privateToken', { ...headers, referer: `https://${OWN}/booked/privateToken` });
  loads.save();
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), {
    '2026-12-28': { home: { 'linkedin.com': 2, direct: 1 }, booking: { direct: 1 }, join: { 'this site': 1 } },
  });
});

test('other pages, prefetches and bots that identify themselves are not counted', (t) => {
  const { loads } = counter(t);
  for (const path of ['/privacy', '/signin', '/app', '/static/app.css', '/p/a/b'])
    loads.count(path, { 'user-agent': UA });
  loads.count('/', { 'user-agent': UA, 'sec-purpose': 'prefetch;prerender' });
  for (const ua of ['LinkedInBot/1.0', 'Slackbot-LinkExpanding 1.0', 'curl/8.7.1', undefined])
    loads.count('/', { 'user-agent': ua });
  assert.deepEqual(loads.data(), {});
});

test('a referring site is a name only, and never an address', () => {
  assert.equal(referringSite('https://203.0.113.9/x', OWN), 'other');
  assert.equal(referringSite('http://[2001:db8::1]/x', OWN), 'other');
  assert.equal(referringSite('not a url', OWN), 'other');
  assert.equal(referringSite('https://user:pass@Example.org:8443/a?b=c', OWN), 'example.org');
  assert.equal(referringSite('android-app://com.linkedin.android/', OWN), 'com.linkedin.android');
});

test('made-up referrers cannot grow a day without limit', (t) => {
  const { loads } = counter(t);
  for (let i = 0; i < 500; i++) loads.count('/', { 'user-agent': UA, referer: `https://s${i}.example.org/` });
  const { home } = loads.data()['2026-12-28'];
  assert.equal(Object.keys(home).length, 101);
  assert.equal(home.other, 400);
});

test('totals survive a restart, are deleted after a year, and a damaged file is not fatal', (t) => {
  let now = new Date('2026-12-28T10:00:00Z');
  const { file, loads } = counter(t, () => now);
  loads.count('/', { 'user-agent': UA });
  loads.save();
  const again = pageLoads(file, { ownHost: OWN, now: () => now });
  again.purge();
  assert.equal(again.data()['2026-12-28'].home.direct, 1);
  now = new Date('2028-01-05T10:00:00Z');
  again.purge();
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), {});
  writeFileSync(file, '{oops');
  t.mock.method(console, 'error', () => {});
  assert.deepEqual(pageLoads(file, { ownHost: OWN }).data(), {});
});
