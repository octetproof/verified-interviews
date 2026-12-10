// Octet Browser from the server side: challenges and verdicts with the read token, and a check of each verdict's
// signature against Octet's published keys. Plus a stand-in for rehearsals, where the page says where to pretend to be.
// Docs: octetproof.com/docs/browser
import { createHash, createPublicKey, randomBytes, verify } from 'node:crypto';

const OCTET = 'https://geo.octetproof.com';
/** A label for one check, tied to what it is for (booking, attempt, device) plus randomness. Octet echoes it back. */
export const sessionRefFor = (...parts) =>
  createHash('sha256')
    .update([...parts, randomBytes(16).toString('hex')].join('|'))
    .digest('base64url');

export function realOctet(readToken) {
  if (!readToken) throw new Error('OCTET_READ_TOKEN is not set');
  const auth = { Authorization: `Bearer ${readToken}` };
  let keys = new Map();
  let fetchedAt = 0;
  async function key(kid) {
    if (Date.now() - fetchedAt >= 300_000 || !keys.has(kid)) {
      const res = await fetch(`${OCTET}/.well-known/browser-verdict-jwks.json`, { signal: AbortSignal.timeout(5000) });
      if (!res.ok) throw new Error('Octet key set unavailable');
      const list = (await res.json()).keys;
      keys = new Map(list.map((k) => [k.kid, k]));
      fetchedAt = Date.now();
    }
    const jwk = keys.get(kid);
    if (!jwk) throw new Error('Unknown Octet signing key');
    return jwk;
  }

  /** The verdict's claims, after checking Octet signed them for this session and they are still fresh. */
  async function checkToken(token, sessionRef) {
    const parts = token.split('.');
    if (parts.length !== 3) throw new Error('Invalid verdict format');
    const [h, c, s] = parts;
    const header = JSON.parse(Buffer.from(h, 'base64url'));
    // Octet signs verdicts with ES256 (since 19 Oct 2026) or EdDSA (Ed25519); the key decides which.
    if (!/^octet-browser-verdict\+jwt;v=[1-5]$/.test(header.typ) || typeof header.kid !== 'string')
      throw new Error('Unexpected verdict type');
    const jwk = await key(header.kid);
    if (!(
      (jwk.kty === 'OKP' && jwk.crv === 'Ed25519' && header.alg === 'EdDSA') ||
      (jwk.kty === 'EC' && jwk.crv === 'P-256' && header.alg === 'ES256')
    ))
      throw new Error('Unexpected verdict algorithm');
    const { octet_not_before: notBefore, octet_not_after: notAfter } = jwk;
    const k = createPublicKey({ key: jwk, format: 'jwk' });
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
    if (claims.iss !== 'octet-browser') throw new Error('Unexpected verdict issuer');
    const now = Date.now() / 1000;
    if (
      !Number.isSafeInteger(claims.iat) ||
      !Number.isSafeInteger(claims.exp) ||
      claims.iat > now + 30 ||
      claims.exp + 30 <= now ||
      claims.exp <= claims.iat ||
      claims.exp - claims.iat > 300
    )
      throw new Error('The verdict has expired or has invalid dates');
    // Early-verdict licences get a provisional verdict first (typ v=4). Only a final, complete one can admit a join.
    if ((header.typ.endsWith(';v=4') || 'stage' in claims) && claims.stage !== 'final') return { provisional: true };
    if (claims.incomplete) throw new Error('A complete final verdict is required');
    if ('location' in claims) throw new Error('This service accepts country-only verdicts');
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
      if (!res.ok) throw new Error(`Octet challenge failed: ${res.status} ${(await res.text()).slice(0, 200)}`);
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
        if (!res.ok) throw new Error(`Octet verdict fetch failed: ${res.status} ${(await res.text()).slice(0, 200)}`);
        const body = await res.json();
        const claims = await checkToken(body.token, sessionRef);
        if (claims.provisional) {
          await new Promise((r) => setTimeout(r, 1000)); // the final verdict follows the provisional one
          continue;
        }
        return {
          country: claims.country ?? null,
          confidence: claims.confidence,
          alarm: claims.alarm,
          deviceKey: claims.deviceKey,
          token: body.token,
          kid: claims.kid,
          at: claims.iat,
          expires: claims.exp,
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
