// Public pages, Google sign-in and local sign-in.
import { readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { newRecruiter, token } from '../store.mjs';

export function publicRoutes(ctx) {
  const {
    store,
    google,
    auth,
    ui,
    site,
    collector,
    LOCAL_SIGNIN,
    send,
    redirect,
    notFound,
    form,
    serveStatic,
    PUBLIC,
  } = ctx;
  /** Sign a Google account in, creating the recruiter on first sign-in (that is the sign-up). */
  function signInRecruiter(res, { sub, email, name, picture, refreshToken }) {
    let r = sub
      ? store.recruiter((x) => x.sub === sub)
      : store.recruiter((x) => !x.sub && !x.google?.refreshToken && x.email.toLowerCase() === email.toLowerCase());
    if (!r) {
      r = newRecruiter({ sub, email, name, picture, tz: 'America/New_York' });
      r.slug = store.uniqueSlug(r.name);
      store.data.recruiters.push(r);
    }
    Object.assign(r, { sub: sub ?? r.sub, email, picture: picture ?? r.picture });
    if (refreshToken) r.google = { refreshToken, problem: null };
    store.save();
    auth.signIn(res, r.id);
    return r;
  }

  // The sign-in page shows only these messages, chosen by code, never text taken from the address.
  const SIGNIN_ERRORS = {
    cancelled: 'Google sign-in was cancelled.',
    expired: 'That sign-in expired. Try again.',
    google: "Google sign-in didn't finish. Try again.",
    scopes:
      "Google didn't grant every permission the app needs (calendar events, free/busy, Meet rooms). Sign in again and leave every box ticked.",
    'no-calendar':
      "Google didn't return calendar access. Remove Verified Interviews from your Google account's third-party access, then sign in again.",
    email: 'Enter an email address.',
  };
  const signinError = (code) => `/signin?error=${code}`;

  return async ({ req, res, path, q, me, get, post }) => {
    if (get) {
      if (path === '/') {
        // The landing page is a static file; its inline scripts get this response's nonce.
        try {
          const index = realpathSync(join(PUBLIC, 'index.html'));
          if (!index.startsWith(PUBLIC)) return notFound(res);
          return send(
            res,
            200,
            readFileSync(index, 'utf8').replace(/<script(?=[\s>])/g, '<script nonce="__CSP_NONCE__"'),
            'text/html; charset=utf-8',
            { 'cache-control': 'no-cache' },
          );
        } catch {}
      }
      if (path.startsWith('/static/') && serveStatic(req, res, decodeURIComponent(path.slice('/static/'.length))))
        return true;
      if (path === '/privacy') return send(res, 200, ui.privacyPage(site));
      if (path === '/terms') return send(res, 200, ui.termsPage(site));
      if (path === '/octet-collector.js' && collector)
        return send(res, 200, collector, 'text/javascript', { 'cache-control': 'public, max-age=3600' });
      if (path === '/signin') {
        if (me) return redirect(res, me.setUp ? '/app' : '/app/setup');
        return send(res, 200, ui.signInPage({ site, error: SIGNIN_ERRORS[q.get('error')] ?? null }));
      }
      if (path === '/auth/google') {
        if (!google.configured) return redirect(res, '/signin');
        const state = token(16);
        auth.setState(res, state);
        return redirect(res, google.authUrl(state));
      }
      if (path === '/auth/google/callback') {
        if (q.get('error')) return redirect(res, signinError('cancelled'));
        if (!auth.checkState(req, q.get('state') ?? '')) return redirect(res, signinError('expired'));
        let who;
        try {
          who = await google.finishAuth(q.get('code'));
        } catch (err) {
          console.error(err.message);
          return redirect(res, signinError(/didn't grant/.test(err.message) ? 'scopes' : 'google'));
        }
        let existing = store.recruiter((x) => x.sub === who.sub);
        if (!existing) {
          const legacy = store.recruiter(
            (x) => !x.sub && x.google?.refreshToken && x.email.toLowerCase() === who.email.toLowerCase(),
          );
          if (legacy && (await google.ownsLegacyAccount(legacy, who.sub))) {
            legacy.sub = who.sub;
            existing = legacy;
          }
        }
        if (!who.refreshToken && !existing?.google?.refreshToken) {
          return redirect(res, signinError('no-calendar'));
        }
        const r = signInRecruiter(res, who);
        google.remember(r, who.accessToken, who.expiresIn);
        return redirect(res, r.setUp ? '/app' : '/app/setup');
      }
    }
    if (post) {
      if (path === '/auth/local') {
        // Local form sign-in must originate at the loopback site. A phone tunnel serves candidate pages too.
        if (
          !LOCAL_SIGNIN ||
          req.headers.host !== new URL(ctx.localOrigin).host ||
          (req.headers.origin ?? new URL(req.headers.referer || 'about:blank').origin) !== ctx.localOrigin
        )
          return notFound(res);
        const f = await form(req);
        const email = f.get('email')?.trim();
        if (!/^[^\s@]+@[^\s@]+$/.test(email ?? '')) return redirect(res, signinError('email'));
        const r = signInRecruiter(res, { email, name: f.get('name')?.trim() });
        return redirect(res, r.setUp ? '/app' : '/app/setup');
      }
      if (path === '/signout') {
        auth.signOut(res);
        return redirect(res, '/');
      }
    }
    return false;
  };
}
