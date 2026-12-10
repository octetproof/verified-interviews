// The join flow's API (computer check, QR codes, phone results), the LFA callback, and CSP reports.
import QRCode from 'qrcode';
import { lfaProblem } from '../lfa.mjs';
import { sessionRefFor } from '../octet.mjs';
import { countryName, evaluate, precheckComputer } from '../rules.mjs';
import { token } from '../store.mjs';

export function apiRoutes(ctx) {
  const {
    store,
    roomFor,
    octet,
    ui,
    site,
    LFA,
    needsApp,
    PUBLIC_URL,
    visits,
    attempts,
    lfaLogins,
    ownerOf,
    joinWindow,
    recordCheck,
    check,
    safe,
    QR_SECONDS,
    send,
    json,
    redirect,
    limited,
  } = ctx;
  return async ({ req, res, path, q, me, m, get, post }) => {
    let p;
    if (post && path === '/csp-report') {
      // Browsers send these without an Origin we can rely on, so they come before the check below. Logged, never stored.
      if (limited(req, 'csp', 60)) return send(res, 204, '', 'text/plain');
      let raw = '';
      for await (const c of req) if ((raw += c).length > 1e4) break;
      try {
        const r = JSON.parse(raw)['csp-report'] ?? {};
        const directive = r['effective-directive'] ?? r['violated-directive'];
        // Log the blocked origin only (no path or query) and the page with booking tokens removed.
        const origin = (u) => {
          try {
            return new URL(u).origin;
          } catch {
            return /^[a-z-]{1,20}$/.test(u ?? '') ? u : '?';
          }
        };
        const page = (() => {
          try {
            return new URL(r['document-uri']).pathname.replace(/\/[\w-]{12,}/g, '/…');
          } catch {
            return '?';
          }
        })();
        if (typeof directive === 'string' && /^[a-z-]{1,40}$/.test(directive))
          console.log(`csp: ${directive} blocked ${origin(r['blocked-uri'])} on ${page}`.replace(/[^\x20-\x7e…]/g, ''));
      } catch {}
      return send(res, 204, '', 'text/plain');
    }
    if (get) {
      if ((p = m(/^\/api\/visit\/([\w-]+)$/))) {
        const v = visits.get(p[1]);
        if (!v) return json(res, { state: 'fail', detail: 'This page expired. Reload it.' });
        // Scanned but the phone never finished (page closed, no signal): back to showing a fresh code.
        if (v.state === 'scanned' && Date.now() - v.scannedAt > QR_SECONDS * 1000) v.state = 'waiting';
        return json(res, { state: v.state, detail: v.result?.detail, country: v.country });
      }
      if (path === '/auth/lfa/callback') {
        const l = lfaLogins.get(q.get('state') ?? '');
        lfaLogins.delete(q.get('state') ?? '');
        const v = l && visits.get(l.visitId);
        if (!v)
          return send(
            res,
            400,
            ui.messagePage('That check expired', 'Go back to your join link and start again.', site),
          );
        const b = store.booking((x) => x.id === v.bookingId);
        const back = `/${v.mode === 'join' ? 'j' : 't'}/${b.token}?visit=${v.id}`;
        // The browser supplies these parameters, so only a well-formed error code reaches the recruiter. The
        // description goes to the server log, trimmed and with control characters removed.
        if (q.get('error'))
          console.error(
            `lfa callback: ${q.get('error')} ${q.get('error_description') ?? ''}`
              .replace(/[^\x20-\x7e]/g, '')
              .slice(0, 300),
          );
        const errorCode = /^[a-z_]{1,40}$/.test(q.get('error') ?? '') ? q.get('error') : 'an error';
        const fail = (result) => {
          result.debug ??= q.get('error') ? `LFA returned ${errorCode}` : undefined;
          recordCheck(v, {
            phone: null,
            laptop: l.laptop,
            result,
            tokens: { phone: null, laptop: l.laptop?.token ?? null },
          });
          return redirect(res, back);
        };
        if (q.get('error')) {
          return fail({
            pass: false,
            reason: q.get('error') === 'access_denied' ? 'phone-denied' : 'phone-error',
            detail:
              q.get('error') === 'access_denied'
                ? `Your phone couldn't confirm you're in ${countryName(l.country)}. Make sure your phone is with you, with location on, and try again.`
                : "The phone check didn't go through. Try again.",
          });
        }
        let out;
        try {
          out = await LFA.finish({
            code: q.get('code'),
            verifier: l.verifier,
            nonce: l.nonce,
            userId: LFA.userIdFor(b.email),
            country: l.country,
          });
        } catch (err) {
          console.error('lfa:', err.message);
          const debug = 'Phone verification did not complete.';
          if (/decision is/.test(err.message)) {
            return fail({
              pass: false,
              reason: 'phone-denied',
              debug,
              detail: `Your phone couldn't confirm you're in ${countryName(l.country)}. Make sure your phone is with you, with location on, and try again.`,
            });
          }
          if (/location result/.test(err.message))
            return fail({
              pass: false,
              reason: 'phone-result-invalid',
              debug,
              detail: "The phone check didn't match this computer's check. Start again from this page.",
            });
          return fail({ pass: false, reason: 'phone-error', debug, detail: lfaProblem(err) });
        }
        // The country checked is the geofence Octet signed (it equals the country we sent); the phone's own claim is shown too.
        const phone = {
          country: out.geofence,
          geofence: out.geofence,
          claimedRegion: out.claimedRegion,
          confidence: 1,
          alarm: 'none',
          method: 'lfa',
          kid: JSON.parse(Buffer.from(out.result.split('.')[0], 'base64url')).kid,
          at: out.resultClaims.iat ?? out.claims.auth_time,
          expires: Math.min(out.claims.exp, out.resultClaims.exp ?? Infinity),
        };
        const r = ownerOf(b);
        const result = evaluate(phone, l.laptop, r.policy);
        recordCheck(v, {
          phone,
          laptop: l.laptop,
          result,
          tokens: {
            phone: out.result,
            laptop: l.laptop?.token ?? null,
          },
        });
        // Back to the join page either way: on a pass it shows the signed moment, then goes into the call (/go).
        return redirect(res, back);
      }
    }
    if (post) {
      if (path === '/api/visit') {
        const b = store.booking((x) => x.token === q.get('token'));
        if (!b) return json(res, { error: 'This join link is not valid.' });
        if (limited(req, 'visit', 60)) return json(res, { error: 'Too many attempts from here. Wait a few minutes.' });
        const mode = q.get('mode') === 'test' ? 'test' : 'join';
        const window =
          mode === 'test'
            ? b.cancelled
              ? { ok: false, message: 'This interview was cancelled.' }
              : { ok: true }
            : joinWindow(b);
        if (!window.ok) return json(res, { window });
        const v = { id: token(12), bookingId: b.id, mode, created: Date.now(), state: 'waiting', attempts: 0 };
        v.laptopRef = sessionRefFor(b.id, v.id, 'computer');
        octet.pretend?.(v.laptopRef, q.get('pretend'));
        visits.set(v.id, v);
        return json(res, {
          id: v.id,
          window,
          laptop: { sessionRef: v.laptopRef, challenge: await octet.challenge(v.laptopRef) },
        });
      }
      if ((p = m(/^\/api\/visit\/([\w-]+)\/(attempt|pretend|go|lfa)$/))) {
        const v = visits.get(p[1]);
        if (!v) return json(res, { error: 'This page expired. Reload it.' });
        if (p[2] === 'lfa') {
          // LFA: check the computer first; the phone must then prove the computer's country (octet_country).
          if (v.state !== 'waiting') return json(res, { error: 'Reload this page to try again.' });
          const b = store.booking((x) => x.id === v.bookingId);
          const r = ownerOf(b);
          if (!LFA) return json(res, { error: 'The required phone verification service is unavailable.' }, 503);
          if (!needsApp(r))
            return json(res, { error: "This interview doesn't use the Octet Location app. Reload this page." });
          v.state = 'checking';
          const laptop = await safe(octet.verdict(v.laptopRef));
          const result = precheckComputer(laptop, r.policy);
          if (!result.pass) {
            recordCheck(v, { phone: null, laptop, result, tokens: { phone: null, laptop: laptop?.token ?? null } });
            return json(res, { error: result.detail, failed: true });
          }
          let login;
          try {
            login = await LFA.start({ country: laptop.country, loginHint: b.id });
          } catch (err) {
            console.error(err.message);
            v.state = 'waiting';
            return json(res, { error: "The phone check couldn't start. Try again in a moment." });
          }
          lfaLogins.set(login.state, {
            visitId: v.id,
            nonce: login.nonce,
            verifier: login.verifier,
            country: laptop.country,
            laptop,
            created: Date.now(),
          });
          v.state = 'phone';
          return json(res, { url: login.url });
        }
        if (p[2] === 'pretend') {
          octet.pretend?.(v.laptopRef, q.get('value'));
          return json(res, { ok: true });
        }
        if (p[2] === 'go') {
          const b = store.booking((x) => x.id === v.bookingId);
          if (v.state !== 'pass' || v.mode !== 'join' || !v.evidence) return json(res, { error: 'Not verified.' });
          const allowed = () => {
            if (!b || !joinWindow(b).ok || !(Date.now() < v.validUntil)) return false;
            const r = ownerOf(b);
            const { phone, laptop } = v.evidence;
            return (!needsApp(r) || phone.method === 'lfa') && evaluate(phone, laptop, r.policy).pass;
          };
          const denied = () =>
            json(res, { error: 'This join is no longer authorised. Reopen your interview link.' }, 403);
          if (!allowed()) return denied();
          const room = await roomFor(b);
          if (!allowed()) return denied();
          if (!v.sentAt) {
            v.sentAt = new Date().toISOString();
            (b.joins ??= []).push({ at: v.sentAt });
            store.save();
          }
          return json(res, { url: room.url });
        }
        if (v.state !== 'waiting') return json(res, { error: 'Reload this page to try again.' });
        // A recruiter who requires the Octet Location app gets no browser-only phone check.
        if (needsApp(ownerOf(store.booking((x) => x.id === v.bookingId))))
          return json(res, { error: 'This interview needs the Octet Location app. Reload this page.' });
        if (++v.attempts > 30) return json(res, { error: 'Too many codes. Reload this page.' });
        const a = {
          id: token(12),
          secret: token(12),
          visitId: v.id,
          created: Date.now(),
          expiresAt: Date.now() + QR_SECONDS * 1000,
        };
        a.sessionRef = sessionRefFor(v.bookingId, a.id, 'phone');
        v.activeAttempt = a.id;
        a.challenge = await octet.challenge(a.sessionRef);
        attempts.set(a.id, a);
        const phoneUrl = `${PUBLIC_URL}/p/${a.id}/${a.secret}`;
        const qrSvg = await QRCode.toString(phoneUrl, {
          type: 'svg',
          margin: 0,
          errorCorrectionLevel: 'M',
          color: { dark: '#0b1220', light: '#ffffff' },
        });
        return json(res, { phoneUrl, qrSvg, expiresAt: a.expiresAt });
      }
      if ((p = m(/^\/api\/phone\/([\w-]+)\/([\w-]+)\/done$/))) {
        const a = attempts.get(p[1]);
        if (!a || a.secret !== p[2] || !a.claimed || a.done)
          return json(res, { error: 'This code is no longer valid. Scan the new one.' });
        a.done = true;
        const v = visits.get(a.visitId);
        if (!v || v.activeAttempt !== a.id || v.state !== 'scanned' || Date.now() >= a.expiresAt)
          return json(res, { error: 'This check expired. Scan the new code.' });
        octet.pretend?.(a.sessionRef, q.get('pretend'));
        v.state = 'checking';
        const result = await check(v, a);
        return json(res, { pass: result.pass, detail: result.detail });
      }
    }
    return false;
  };
}
