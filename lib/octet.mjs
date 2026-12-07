// Octet Browser from the server side: challenges and verdicts with the read token, and a check of each verdict's
// signature against Octet's published keys. Plus a stand-in for rehearsals, where the page says where to pretend to be.
// Docs: octetproof.com/docs/browser
import { createHash, createPublicKey, randomBytes, verify } from 'node:crypto';

const OCTET = 'https://geo.octetproof.com';
const KEY_SETS = [
  `${OCTET}/.well-known/browser-verdict-jwks.json`,
  `${OCTET}/.well-known/browser-verdict-jwks-archive.json`,
];

/** A label for one check, tied to what it is for (booking, attempt, device) plus randomness. Octet echoes it back. */
export const sessionRefFor = (...parts) =>
  createHash('sha256')
    .update([...parts, randomBytes(16).toString('hex')].join('|'))
    .digest('base64url');

export function realOctet(readToken) {
  if (!readToken) throw new Error('OCTET_READ_TOKEN is not set');
  const auth = { Authorization: `Bearer ${readToken}` };
  const keys = new Map(); // kid -> { key, notBefore, notAfter } (Octet's octet_not_before / octet_not_after, seconds)

  async function key(kid) {
    if (keys.has(kid)) return keys.get(kid);
    for (const url of KEY_SETS) {
      const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
      if (!res.ok) continue;
      const jwk = (await res.json()).keys.find((k) => k.kid === kid);
      if (jwk) {
        keys.set(kid, {
          key: createPublicKey({ key: jwk, format: 'jwk' }),
          notBefore: jwk.octet_not_before,
          notAfter: jwk.octet_not_after,
        });
        return keys.get(kid);
      }
    }
    throw new Error(`Octet key ${kid} not found`);
  }

  /** The verdict's claims, after checking Octet signed them for this session and they are still fresh. */
  async function checkToken(token, sessionRef) {
    const [h, c, s] = token.split('.');
    const header = JSON.parse(Buffer.from(h, 'base64url'));
    // Octet signs verdicts with ES256 (since 19 Oct 2026) or EdDSA (Ed25519); the key decides which.
    const { key: k, notBefore, notAfter } = await key(header.kid);
    const data = Buffer.from(`${h}.${c}`);
    const sig = Buffer.from(s, 'base64url');
    let ok;
    if (k.asymmetricKeyType === 'ed25519') ok = verify(null, data, k, sig);
    else if (k.asymmetricKeyType === 'ec') ok = verify('sha256', data, { key: k, dsaEncoding: 'ieee-p1363' }, sig);
    else throw new Error(`unexpected verdict key type ${k.asymmetricKeyType}`);
    if (!ok) throw new Error("the verdict's signature isn't Octet's");
    const claims = JSON.parse(Buffer.from(c, 'base64url'));
    // A retired key only vouches for verdicts signed while it was in use (5 minutes' leeway for clocks).
    if (notBefore || notAfter) {
      if (typeof claims.iat !== 'number') throw new Error('the verdict has no signing time');
      if ((notBefore && claims.iat < notBefore - 300) || (notAfter && claims.iat > notAfter + 300))
        throw new Error(`the verdict was signed outside key ${header.kid}'s dates`);
    }
    if (claims.sessionRef !== sessionRef) throw new Error('the verdict is for a different session');
    if (claims.exp * 1000 < Date.now()) throw new Error('the verdict has expired');
    return { ...claims, kid: header.kid };
  }

  return {
    mock: false,
    async challenge(sessionRef) {
      const res = await fetch(`${OCTET}/v1/challenge`, {
        method: 'POST',
        headers: { ...auth, 'content-type': 'application/json' },
        body: JSON.stringify({ sessionRef }),
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) throw new Error(`Octet challenge failed: ${res.status} ${await res.text()}`);
      return (await res.json()).challenge;
    },
    /** { country, confidence, alarm, deviceKey, token } once Octet has a verdict for this session, else null. */
    async verdict(sessionRef) {
      for (let i = 0; i < 6; i++) {
        const res = await fetch(`${OCTET}/v1/verdict/${encodeURIComponent(sessionRef)}?waitMs=5000`, {
          headers: auth,
          signal: AbortSignal.timeout(8000),
        });
        if (res.status === 404) continue; // not ready yet: Octet held the request 5 s, ask again
        if (!res.ok) throw new Error(`Octet verdict fetch failed: ${res.status} ${await res.text()}`);
        const body = await res.json();
        const claims = await checkToken(body.token, sessionRef);
        return {
          country: claims.country ?? null,
          confidence: claims.confidence,
          alarm: claims.alarm,
          deviceKey: claims.deviceKey,
          token: body.token,
          kid: claims.kid,
          at: claims.iat,
        };
      }
      return null;
    },
  };
}

/** Rehearsal stand-in: no Octet, the page says where each device should pretend to be ("US", "US-VPN", "KP"). */
export function mockOctet() {
  const pretend = new Map(); // sessionRef -> "US" | "US-VPN" | ...
  return {
    mock: true,
    async challenge() {
      return 'mock-challenge';
    },
    pretend(sessionRef, value) {
      if (/^[A-Z]{2}(-VPN)?$/.test(value ?? '')) pretend.set(sessionRef, value);
    },
    async verdict(sessionRef) {
      const value = pretend.get(sessionRef) ?? 'US';
      const [country, vpn] = value.split('-');
      return {
        country,
        confidence: vpn ? 0.9 : 0.93,
        alarm: vpn ? 'medium' : 'none',
        deviceKey: `dk1_mock_${sessionRef.slice(0, 8)}`,
        token: null,
        kid: null,
        at: Math.floor(Date.now() / 1000),
      };
    },
  };
}
