// Octet's signature on each verdict: lib/octet.mjs checks it against Octet's published keys.
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { afterEach, test } from 'node:test';
import { realOctet } from '../lib/octet.mjs';

const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const KID = 'test-key';
const b64 = (v) => Buffer.from(JSON.stringify(v)).toString('base64url');

function tokenFor(claims, key = privateKey, typ = 'octet-browser-verdict+jwt;v=3') {
  const head = `${b64({ alg: 'ES256', typ, kid: KID })}.${b64(claims)}`;
  const sig = sign('sha256', Buffer.from(head), { key, dsaEncoding: 'ieee-p1363' });
  return `${head}.${sig.toString('base64url')}`;
}

// Octet's servers, faked: the key set, and the verdict (or, given a list, one verdict per request in turn).
const realFetch = globalThis.fetch;
function fakeOctet(token, jwkExtra = {}) {
  const tokens = Array.isArray(token) ? [...token] : null;
  globalThis.fetch = async (url) => {
    const json = (body) =>
      new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
    if (String(url).includes('browser-verdict-jwks'))
      return json({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: KID, ...jwkExtra }] });
    if (String(url).includes('/v1/verdict/'))
      return json({ token: tokens ? (tokens.length > 1 ? tokens.shift() : tokens[0]) : token });
    return new Response('', { status: 404 });
  };
}
afterEach(() => (globalThis.fetch = realFetch));

const now = () => Math.floor(Date.now() / 1000);
const claims = (more = {}) => ({
  iss: 'octet-browser',
  sessionRef: 's1',
  country: 'US',
  confidence: 0.9,
  alarm: 'none',
  iat: now(),
  exp: now() + 300,
  ...more,
});

test('a verdict Octet signed is accepted', async () => {
  fakeOctet(tokenFor(claims()));
  const v = await realOctet('read-token').verdict('s1');
  assert.equal(v.country, 'US');
});

test('a verdict signed by another key is rejected', async () => {
  const other = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey;
  fakeOctet(tokenFor(claims(), other));
  await assert.rejects(realOctet('read-token').verdict('s1'), /isn't Octet's/);
});

test('a verdict for another session is rejected', async () => {
  fakeOctet(tokenFor(claims({ sessionRef: 'someone-else' })));
  await assert.rejects(realOctet('read-token').verdict('s1'), /different session/);
});

test('an expired verdict is rejected', async () => {
  fakeOctet(tokenFor(claims({ exp: now() - 10 })));
  await assert.rejects(realOctet('read-token').verdict('s1'), /expired/);
});

test('a retired key only vouches for verdicts signed while it was in use', async () => {
  fakeOctet(tokenFor(claims()), { octet_not_after: now() - 3600 });
  await assert.rejects(realOctet('read-token').verdict('s1'), /outside/);
});

test('live authorisation requires a finite expiry, the Browser issuer, and a complete verdict', async () => {
  for (const change of [
    { exp: undefined },
    { exp: 'unknown' },
    { iss: 'other' },
    { stage: 'final', incomplete: true },
  ]) {
    fakeOctet(tokenFor(claims(change)));
    await assert.rejects(realOctet('read-token').verdict('s1'));
  }
});

test('a provisional verdict waits for the final one', async () => {
  const provisional = tokenFor(claims({ stage: 'provisional' }), privateKey, 'octet-browser-verdict+jwt;v=4');
  const final = tokenFor(claims({ stage: 'final', country: 'GB' }), privateKey, 'octet-browser-verdict+jwt;v=4');
  fakeOctet([provisional, final]);
  assert.equal((await realOctet('read-token').verdict('s1')).country, 'GB');
});
