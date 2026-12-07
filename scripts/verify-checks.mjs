// Proof that the location checks came from Octet: for each check the app recorded, take the verdicts Octet signed
// (phone and computer) and verify each signature against Octet's published keys (Octet Browser's, and LFA's for the
// Octet Location app's octet_location_result), then print what Octet said.
//
//   node scripts/verify-checks.mjs            the last 5 checks
//   node scripts/verify-checks.mjs 20         the last 20
import { createPublicKey, verify } from 'node:crypto';
import { readFileSync } from 'node:fs';

const OCTET = 'https://geo.octetproof.com';
const file = process.env.DATA_FILE ?? new URL('../.local/data.json', import.meta.url).pathname;
const data = JSON.parse(readFileSync(file, 'utf8'));
const n = Number(process.argv[2] ?? 5);

const keys = [];
for (const url of [
  `${OCTET}/.well-known/browser-verdict-jwks.json`,
  `${OCTET}/.well-known/browser-verdict-jwks-archive.json`,
]) {
  try {
    const res = await fetch(url);
    if (res.ok) keys.push(...(await res.json()).keys);
  } catch {}
}
if (!keys.length) throw new Error(`could not download Octet's keys from ${OCTET}`);
// Phone checks with the Octet Location app (LFA) are signed with LFA's keys.
try {
  const lfa = (process.env.LFA_ISSUER ?? 'https://factor.octetproof.com').replace(/\/$/, '');
  const { jwks_uri: uri } = await (await fetch(`${lfa}/.well-known/openid-configuration`)).json();
  keys.push(...(await (await fetch(uri)).json()).keys);
} catch {}

function check(token) {
  if (!token) return { ok: false, why: 'no Octet verdict saved (a rehearsal check, or Octet returned none)' };
  const [h, c, s] = token.split('.');
  const header = JSON.parse(Buffer.from(h, 'base64url'));
  const claims = JSON.parse(Buffer.from(c, 'base64url'));
  const jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk)
    return { ok: false, why: `signed with key "${header.kid}", which is not one of Octet's published keys`, claims };
  const key = createPublicKey({ key: jwk, format: 'jwk' });
  const data = Buffer.from(`${h}.${c}`);
  const sig = Buffer.from(s, 'base64url');
  // Octet signed verdicts with Ed25519 until 19 Oct 2026, ES256 since.
  const ok =
    key.asymmetricKeyType === 'ed25519'
      ? verify(null, data, key, sig)
      : verify('sha256', data, { key, dsaEncoding: 'ieee-p1363' }, sig);
  if (!ok) return { ok, why: "signature does not match Octet's key", claims };
  const { octet_not_before: nb, octet_not_after: na } = jwk;
  if ((nb && claims.iat < nb - 300) || (na && claims.iat > na + 300))
    return { ok: false, why: `signed outside key "${header.kid}"'s dates`, claims };
  return { ok, header, claims };
}

const checks = data.bookings
  .flatMap((b) => (b.checks ?? []).map((c) => ({ ...c, name: b.name })))
  .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
  .slice(-n);
if (!checks.length) console.log('No checks recorded yet.');
let real = 0;
for (const c of checks) {
  console.log(
    `\n${new Date(c.at).toLocaleString()}  ${c.name}  ${c.mode === 'test' ? '(setup test)' : '(join)'}  → ${c.pass ? 'PASSED' : `FAILED: ${c.detail}`}`,
  );
  for (const device of ['phone', 'laptop']) {
    const r = check(c.tokens?.[device]);
    const label = device === 'phone' ? 'Phone   ' : 'Computer';
    if (!r.ok) {
      console.log(`  ${label} ✕ ${r.why}`);
      continue;
    }
    real++;
    const cl = r.claims;
    console.log(
      `  ${label} ✓ signed by Octet (key ${r.header.kid}, issuer ${cl.iss}) at ${new Date(cl.iat * 1000).toLocaleTimeString()}:` +
        ` country ${cl.country ?? 'unknown'}, confidence ${cl.confidence}, VPN/proxy alarm "${cl.alarm}", model ${cl.modelVersion ?? '?'}`,
    );
  }
}
console.log(`\n${real} Octet-signed verdict${real === 1 ? '' : 's'} verified against ${OCTET}'s published keys.`);
