// Octet LFA (Location Factor Authentication): the candidate's phone proves which country it's in with the Octet Location
// app (hardware-attested, spoof-resistant). It's an OIDC provider: we send the browser to LFA's /authorize, the candidate
// scans LFA's QR code with the app, LFA sends the browser back with a code, and we exchange it for a signed id_token.
// Docs: octetproof.com/docs/lfa (Quick Start, Direct OIDC, OIDC Reference).
//
//   LFA_ISSUER         https://factor.octetproof.com
//   LFA_CLIENT_ID / LFA_CLIENT_SECRET   registered by Octet, with our redirect URI
//   LFA_REDIRECT_URI   default <PUBLIC_URL>/auth/lfa/callback (must match the registered one exactly)
//   LFA_POLICY_ID      default any-country: each login names the country to prove with octet_country
//   LFA_USER_KEY       HMAC key for the candidate's octet_user_id (stable per email; never change it once in use)
//
// Each login asks LFA to prove the country the candidate's computer is in: octet_policy_id=any-country plus octet_country
// (without it LFA refuses the login with invalid_request). The login request passes through the candidate's browser, so
// they could change octet_country on the way; acr alone doesn't catch that. So the token response's octet_location_result,
// Octet's signed record of the check, must verify and state: decision allow, policy_id any-country, geofence exactly the
// country we sent, and our nonce. (Octet says this is temporary, until Magistrate's policy composition replaces it.)
// Each login is a fresh scan: a proof is tied to one login and can't be reused.
import { createHash, createHmac, createPublicKey, randomBytes, verify } from 'node:crypto';

const b64url = (buf) => Buffer.from(buf).toString('base64url');
const decode = (jws) => {
  const [h, c] = jws.split('.');
  return { header: JSON.parse(Buffer.from(h, 'base64url')), claims: JSON.parse(Buffer.from(c, 'base64url')) };
};

export const OCTET_LOCATION_APP = {
  ios: 'https://apps.apple.com/app/octet-location/id6780920912',
  android: 'https://play.google.com/store/apps/details?id=com.octetproof.location',
};

export function lfaFromEnv(env, publicUrl) {
  if (!env.LFA_ISSUER || !env.LFA_CLIENT_ID || !env.LFA_CLIENT_SECRET) return null;
  const userKey = env.LFA_USER_KEY ?? env.SESSION_SECRET;
  if (!userKey) throw new Error('LFA needs LFA_USER_KEY (or SESSION_SECRET) to make stable candidate ids');
  return lfa({
    issuer: env.LFA_ISSUER.replace(/\/$/, ''),
    clientId: env.LFA_CLIENT_ID,
    clientSecret: env.LFA_CLIENT_SECRET,
    redirectUri: env.LFA_REDIRECT_URI ?? `${publicUrl}/auth/lfa/callback`,
    policyId: env.LFA_POLICY_ID || 'any-country',
    userKey,
  });
}

/**
 * Check Octet's signed location result against what this login asked for. Returns { geofence, claimedRegion } or throws.
 * geofence: the country that was checked (the one we sent). claimedRegion: proof.claimed_region, where the phone says it is.
 */
function checkLocationResult(r, { policyId, country, nonce }) {
  const want = String(country).toUpperCase();
  // Tolerate small shape differences (case, a nested country), never weaker checks.
  // Octet sends a region as an object, e.g. { kind: 'country', iso_code: 'US' }; plain strings are accepted too.
  const code = (g) =>
    (typeof g === 'string' ? g : (g?.iso_code ?? g?.country ?? g?.code ?? g?.region ?? '')).toString().toUpperCase();
  const decision = String(r?.decision ?? '').toLowerCase();
  if (decision !== 'allow') throw new Error(`LFA location result: decision is ${r?.decision ?? 'missing'}`);
  if ((r.policy_id ?? r.policy) !== policyId)
    throw new Error(`LFA location result: policy ${r.policy_id ?? r.policy ?? 'missing'}, not ${policyId}`);
  if (code(r.geofence) !== want)
    throw new Error(`LFA location result: geofence ${JSON.stringify(r.geofence ?? null)}, not ${want}`);
  if (r.nonce !== nonce) throw new Error('LFA location result: nonce mismatch');
  const claimed = r.proof?.claimed_region;
  return {
    geofence: want,
    claimedRegion:
      claimed == null ? null : typeof claimed === 'string' ? claimed : code(claimed) || JSON.stringify(claimed),
  };
}

export function lfa({ issuer, clientId, clientSecret, redirectUri, policyId, userKey }) {
  let config = null; // OIDC discovery
  let keysAt = 0;
  const keys = new Map(); // kid -> KeyObject

  async function discovery() {
    if (config) return config;
    if (new URL(issuer).protocol !== 'https:') throw new Error('LFA requires HTTPS');
    const res = await fetch(`${issuer}/.well-known/openid-configuration`, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(`LFA discovery failed: ${res.status}`);
    const document = await res.json();
    if (document.issuer !== issuer) throw new Error('LFA discovery issuer mismatch');
    const origin = new URL(issuer).origin;
    for (const endpoint of [document.token_endpoint, document.authorization_endpoint, document.jwks_uri]) {
      const url = new URL(endpoint);
      if (url.protocol !== 'https:' || url.origin !== origin || url.username || url.password)
        throw new Error('Unexpected LFA endpoint');
    }
    config = document;
    return config;
  }

  async function key(kid) {
    if (keys.has(kid) && Date.now() - keysAt < 300_000) return keys.get(kid);
    const { jwks_uri: uri } = await discovery();
    const res = await fetch(uri, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(`LFA JWKS fetch failed: ${res.status}`);
    const list = (await res.json()).keys ?? [];
    keys.clear();
    keysAt = Date.now();
    for (const jwk of list) keys.set(jwk.kid, createPublicKey({ key: jwk, format: 'jwk' }));
    if (!keys.has(kid)) throw new Error(`LFA key ${kid} not found`);
    return keys.get(kid);
  }

  /** Verify a compact JWS against LFA's keys; returns its claims. ES256 only: the one algorithm LFA publishes. */
  async function verified(jws) {
    if (typeof jws !== 'string' || jws.split('.').length !== 3) throw new Error('Invalid LFA token format');
    const [h, c, s] = jws.split('.');
    const { header, claims } = decode(jws);
    const k = await key(header.kid);
    const data = Buffer.from(`${h}.${c}`);
    const sig = Buffer.from(s, 'base64url');
    if (header.alg !== 'ES256' || k.asymmetricKeyType !== 'ec' || k.asymmetricKeyDetails?.namedCurve !== 'prime256v1')
      throw new Error(`unexpected LFA signature algorithm ${header.alg}`);
    const ok = verify('sha256', data, { key: k, dsaEncoding: 'ieee-p1363' }, sig);
    if (!ok) throw new Error("the LFA token's signature isn't Octet's");
    return { header, claims };
  }

  return {
    redirectUri,
    clientId,

    /** The candidate's octet_user_id: the same for the same email every time, so their phone stays bound to them. */
    userIdFor(email) {
      return `vi-${createHmac('sha256', userKey).update(String(email).trim().toLowerCase()).digest('base64url')}`;
    },

    /** Start a login: returns the URL to send the browser to, and what to keep for the callback. */
    async start({ country, loginHint }) {
      const { authorization_endpoint: authorize } = await discovery();
      const state = b64url(randomBytes(24));
      const nonce = b64url(randomBytes(24));
      const verifier = b64url(randomBytes(48));
      const params = new URLSearchParams({
        response_type: 'code',
        client_id: clientId,
        redirect_uri: redirectUri,
        scope: 'openid octet.location',
        state,
        nonce,
        code_challenge: b64url(createHash('sha256').update(verifier).digest()),
        code_challenge_method: 'S256',
        octet_policy_id: policyId,
        octet_country: country,
        ...(loginHint ? { login_hint: loginHint } : {}),
      });
      return { url: `${authorize}?${params}`, state, nonce, verifier };
    },

    /**
     * Exchange the callback's code (within 60 s) and check the result. `userId` binds the proving phone: the first login
     * for that id binds it, later ones must use the same phone. `country` is the octet_country this login sent. Returns
     * { geofence, claimedRegion, result, resultClaims, claims, idToken, assertion }.
     */
    async finish({ code, verifier, nonce, userId, country }) {
      const { token_endpoint: tokenUrl } = await discovery();
      const res = await fetch(tokenUrl, {
        redirect: 'error',
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          code,
          redirect_uri: redirectUri,
          client_id: clientId,
          client_secret: clientSecret,
          code_verifier: verifier,
          octet_user_id: userId,
        }),
        signal: AbortSignal.timeout(10000),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        const err = new Error(
          `LFA token exchange failed: ${body.error ?? res.status}${body.error_description ? ` (${body.error_description})` : ''}`,
        );
        err.code = body.error;
        err.description = body.error_description ?? '';
        throw err;
      }
      const { claims } = await verified(body.id_token);
      const now = Date.now() / 1000;
      if (claims.iss !== issuer) throw new Error('LFA id_token: wrong issuer');
      if (!(Array.isArray(claims.aud) ? claims.aud.includes(clientId) : claims.aud === clientId))
        throw new Error('LFA id_token: wrong audience');
      if (((Array.isArray(claims.aud) && claims.aud.length > 1) || claims.azp !== undefined) && claims.azp !== clientId)
        throw new Error('LFA id_token: wrong authorised party');
      if (!Number.isFinite(claims.exp) || !(claims.exp > now - 30)) throw new Error('LFA id_token: expired');
      if (claims.nonce !== nonce) throw new Error('LFA id_token: nonce mismatch');
      if (claims.sub !== userId) throw new Error('LFA id_token: bound to a different user');
      if (claims.acr !== 'urn:octet:loc:strong') throw new Error(`LFA id_token: proof not strong (${claims.acr})`);
      // Octet's signed record of the check: in the token response, or as a claim in the id_token.
      const result = body.octet_location_result ?? claims.octet_location_result;
      if (typeof result !== 'string') {
        const keys = Object.keys(body).join(', ');
        throw new Error(
          `LFA location result: none in the token response (${result === undefined ? 'missing' : typeof result}; response has ${keys})`,
        );
      }
      const resultClaims = (await verified(result)).claims;
      if (resultClaims.exp !== undefined && (!Number.isFinite(resultClaims.exp) || resultClaims.exp <= now))
        throw new Error('LFA location result: expired');
      const { geofence, claimedRegion } = checkLocationResult(resultClaims, { policyId, country, nonce });
      const assertion = body.location_assertion ?? claims.octet_location_assertion ?? null;
      return { geofence, claimedRegion, result, resultClaims, claims, idToken: body.id_token, assertion };
    },

    policyId,

    /** For receipts: verify a stored LFA token again and return its header and claims. */
    verify: verified,
  };
}

/** Words for the candidate, from LFA's errors. */
export function lfaProblem(err) {
  const d = `${err?.code ?? ''} ${err?.description ?? err?.message ?? ''}`;
  if (/different user/.test(d)) return 'This phone is already linked to someone else. Use your own phone.';
  if (/new device requires enrollment/.test(d))
    return 'Your email is linked to the phone you verified with before. Use that phone, or ask the recruiter for help.';
  if (/expired|already redeemed/.test(d)) return 'The check took too long. Try again.';
  return "The phone check didn't go through. Try again.";
}
