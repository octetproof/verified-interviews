// Recruiter sessions: a signed cookie holding the recruiter's id and an expiry. No server-side session store.
import { createHmac, timingSafeEqual } from 'node:crypto';

const COOKIE = 'vi_session';
const DAYS = 30;

export function sessions(secret, { secure }) {
  const sign = (v) => createHmac('sha256', secret).update(v).digest('base64url');
  const cookies = (req) =>
    Object.fromEntries(
      (req.headers.cookie ?? '')
        .split(';')
        .map((c) => c.trim().split('='))
        .filter(([k]) => k)
        .map(([k, ...v]) => [k, decodeURIComponent(v.join('='))]),
    );
  const attrs = (maxAge) => `Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;

  return {
    cookies,
    /** The signed-in recruiter's id, or null. */
    who(req) {
      const raw = cookies(req)[COOKIE];
      if (!raw) return null;
      const [id, exp, sig] = raw.split('.');
      if (!id || !exp || !sig) return null;
      const want = Buffer.from(sign(`${id}.${exp}`));
      const got = Buffer.from(sig);
      if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
      if (Number(exp) < Date.now()) return null;
      return id;
    },
    signIn(res, id) {
      const exp = Date.now() + DAYS * 864e5;
      const v = `${id}.${exp}`;
      res.setHeader('set-cookie', `${COOKIE}=${v}.${sign(v)}; ${attrs(DAYS * 86400)}`);
    },
    signOut(res) {
      res.setHeader('set-cookie', `${COOKIE}=; ${attrs(0)}`);
    },
    /** A short-lived signed cookie for the OAuth state, so sign-in survives a server restart. */
    setState(res, state) {
      res.setHeader(
        'set-cookie',
        `vi_oauth=${state}.${sign(`oauth.${state}`)}; Path=/auth; HttpOnly; SameSite=Lax; Max-Age=600${secure ? '; Secure' : ''}`,
      );
    },
    checkState(req, state) {
      const [s, sig] = (cookies(req).vi_oauth ?? '').split('.');
      return Boolean(s && s === state && sig === sign(`oauth.${s}`));
    },
  };
}
