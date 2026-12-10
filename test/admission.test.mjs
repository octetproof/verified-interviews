import assert from 'node:assert/strict';
import { test } from 'node:test';
import { joins } from '../lib/joins.mjs';
import { apiRoutes } from '../lib/routes/api.mjs';
import { recruiterRoutes } from '../lib/routes/recruiter.mjs';
import { mockOctet } from '../lib/octet.mjs';
import { google as googleClient } from '../lib/google.mjs';

function fixture() {
  const r = { id: 'r', policy: { mode: 'allow', countries: ['GB'] }, requireApp: false };
  const b = { id: 'b', recruiterId: 'r', start: new Date().toISOString(), joins: [], checks: [] };
  const store = { booking: (f) => [b].find(f), recruiter: (f) => [r].find(f), save() {}, send() {}, data: {} };
  const room = { url: 'https://example.invalid/room' };
  let creations = 0;
  const google = {
    for: () => ({
      createRoom: async () => {
        creations++;
        return room;
      },
    }),
  };
  const octet = mockOctet();
  const ctx = {
    ...joins({ store, google, octet }),
    store,
    octet,
    google,
    LFA: null,
    needsApp: (r) => r.requireApp,
    json: (_res, body, status = 200) => ({ body, status }),
    form: async () => new URLSearchParams(),
    redirect: (_res, location) => location,
    ZONES: [],
    limited: () => false,
  };
  const v = { id: 'visit', bookingId: b.id, state: 'waiting', mode: 'join' };
  ctx.visits.set(v.id, v);
  const verdict = { country: 'GB', confidence: 1, expires: Math.floor(Date.now() / 1000) + 300 };
  function pass() {
    ctx.recordCheck(v, {
      phone: { ...verdict, deviceKey: 'phone' },
      laptop: { ...verdict, deviceKey: 'computer' },
      result: { pass: true },
      tokens: {},
    });
  }
  const call = (path, area = apiRoutes) =>
    area(ctx)({ path, q: new URLSearchParams(), post: true, me: r, m: (re) => re.exec(path) });
  const go = () => call('/api/visit/visit/go');
  return { r, b, v, ctx, pass, call, go, creations: () => creations };
}

test('a passing visit releases one room and records one handoff across retries', async () => {
  const f = fixture();
  f.pass();
  const [one, two] = await Promise.all([f.go(), f.go()]);
  assert.equal(one.status, 200);
  assert.equal(two.body.url, one.body.url);
  assert.equal(f.creations(), 1);
  assert.equal(f.b.joins.length, 1);
});

test('room release rechecks cancellation, time, method, current policy and expiry', async () => {
  for (const change of [
    (f) => {
      f.b.cancelled = true;
    },
    (f) => {
      f.b.start = new Date(0).toISOString();
    },
    (f) => {
      f.r.requireApp = true;
    },
    (f) => {
      f.r.policy.countries = ['FR'];
    },
    (f) => {
      f.v.validUntil = 0;
    },
  ]) {
    const f = fixture();
    f.pass();
    change(f);
    assert.equal((await f.go()).status, 403);
    assert.equal(f.creations(), 0);
  }
});

test('cancelling while the provider creates the room withholds its URL', async () => {
  const f = fixture();
  f.pass();
  const releasing = f.go();
  f.b.cancelled = true;
  assert.equal((await releasing).status, 403);
  assert.equal(f.b.joins.length, 0);
});

test('an unavailable LFA client preserves the recruiter requirement across settings and joins', async () => {
  const f = fixture();
  Object.assign(f.r, { requireApp: true, company: '', slug: 'example', email: 'example@example.invalid' });
  await f.call('/app/setup', recruiterRoutes);
  assert.equal(f.r.requireApp, true);
  assert.equal((await f.call('/api/visit/visit/lfa')).status, 503);
  assert.match((await f.call('/api/visit/visit/attempt')).body.error, /needs the Octet Location app/);
});

test('only the active, unexpired QR attempt may finish', async () => {
  for (const { activeAttempt, expiresAt } of [
    { activeAttempt: 'a', expiresAt: 0 },
    { activeAttempt: 'new', expiresAt: Date.now() + 60_000 },
  ]) {
    const f = fixture();
    Object.assign(f.v, { state: 'scanned', activeAttempt });
    f.ctx.attempts.set('a', { id: 'a', secret: 's', claimed: true, expiresAt, visitId: 'visit' });
    assert.ok((await f.call('/api/phone/a/s/done')).body.error);
    assert.equal(f.b.checks.length, 0);
  }
});

test('a calendar invitation requests control of conferences and contains only the gated link', async (t) => {
  const app = googleClient({
    store: { save() {} },
    publicUrl: 'https://example.invalid',
    client: { web: { client_id: 'test' } },
    redirectUri: 'https://example.invalid/callback',
  });
  const r = { id: 'r', name: 'Recruiter', title: 'Interview', google: { refreshToken: 'test-only' } };
  app.remember(r, 'test-only', 3600);
  let sent;
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    sent = { url: new URL(url), body: JSON.parse(opts.body) };
    return Response.json({ id: 'event' });
  });
  await app.for(r).invite({ name: 'Candidate', email: 'person@example.invalid' }, 'https://example.invalid/j/booking');
  assert.equal(sent.url.searchParams.get('conferenceDataVersion'), '1');
  assert.equal(sent.body.conferenceData, undefined);
  assert.equal(sent.body.location, 'https://example.invalid/j/booking');
});

test('Google account lookup keeps two subjects with the same email separate', async () => {
  const { publicRoutes } = await import('../lib/routes/public.mjs');
  const existing = {
    id: 'original',
    sub: 'original-sub',
    email: 'recruiter@example.invalid',
    google: { refreshToken: 'old-test-value' },
  };
  const recruiters = [existing];
  let signedIn;
  const store = { recruiter: (f) => recruiters.find(f), uniqueSlug: () => 'new', data: { recruiters }, save() {} };
  const auth = {
    checkState: () => true,
    signIn: (_res, id) => {
      signedIn = id;
    },
  };
  const google = {
    finishAuth: async () => ({ sub: 'new-sub', email: existing.email, refreshToken: 'new-test-value' }),
    remember() {},
  };
  await publicRoutes({ store, auth, google, redirect: () => true })({
    get: true,
    q: new URLSearchParams(),
    path: '/auth/google/callback',
  });
  assert.notEqual(signedIn, existing.id);
  assert.equal(recruiters.length, 2);
  assert.equal(existing.google.refreshToken, 'old-test-value');
});
