// The candidate's pages: booking, the join and test pages, the phone step, the stand-in call.
import { ics } from '../google.mjs';
import { token } from '../store.mjs';

// Phones, not tablets: an iPad can be the computer for the call.
const ON_PHONE = /iPhone|iPod|Android.+Mobile|Windows Phone/i;

export function candidateRoutes(ctx) {
  const {
    store,
    google,
    ui,
    site,
    needsApp,
    PUBLIC_URL,
    EDGE_FOR_BROWSERS,
    collectorTag,
    visits,
    attempts,
    ownerOf,
    slotsFor,
    send,
    redirect,
    notFound,
    form,
    limited,
  } = ctx;
  return async ({ req, res, path, q, me, m, get, post }) => {
    let p;
    if (get) {
      if ((p = m(/^\/book\/([\w-]+)$/))) {
        const r = store.recruiter((x) => x.slug === p[1] && x.setUp);
        if (!r) return notFound(res, 'This booking link is not valid.');
        return send(res, 200, ui.bookPage({ r, slots: await slotsFor(r), site }));
      }
      if ((p = m(/^\/booked\/([\w-]+)$/))) {
        const b = store.booking((x) => x.token === p[1]);
        if (!b) return notFound(res);
        return send(
          res,
          200,
          ui.bookedPage({ b, r: ownerOf(b), publicUrl: PUBLIC_URL, site, app: needsApp(ownerOf(b)) }),
        );
      }
      if ((p = m(/^\/invite\/([\w-]+)\.ics$/))) {
        const b = store.booking((x) => x.token === p[1]);
        if (!b) return send(res, 404, 'not found', 'text/plain');
        return send(res, 200, ics(b, ownerOf(b), `${PUBLIC_URL}/j/${b.token}`), 'text/calendar; charset=utf-8', {
          'content-disposition': 'attachment; filename="interview.ics"',
        });
      }
      if ((p = m(/^\/([jt])\/([\w-]+)$/))) {
        const b = store.booking((x) => x.token === p[2]);
        if (!b) return notFound(res, 'This join link is not valid.');
        // The join and test pages run on the computer, and the phone scans their code. Opened on a phone, say so.
        if (ON_PHONE.test(req.headers['user-agent'] ?? '')) {
          const mode = p[1] === 'j' ? 'join' : 'test';
          return send(
            res,
            200,
            ui.onPhonePage({ b, r: ownerOf(b), mode, publicUrl: PUBLIC_URL, site, app: needsApp(ownerOf(b)) }),
          );
        }
        const done = visits.get(q.get('visit') ?? '');
        const outcome =
          done && done.bookingId === b.id && ['pass', 'fail'].includes(done.state)
            ? { pass: done.state === 'pass', detail: done.result?.detail, country: done.country, visit: done.id }
            : null;
        return send(
          res,
          200,
          ui.joinPage({
            b,
            r: ownerOf(b),
            mode: p[1] === 'j' ? 'join' : 'test',
            edge: EDGE_FOR_BROWSERS,
            collectorTag,
            site,
            outcome,
            app: needsApp(ownerOf(b)),
          }),
        );
      }
      if ((p = m(/^\/p\/([\w-]+)\/([\w-]+)$/))) {
        const a = attempts.get(p[1]);
        const bad = (message) => send(res, 200, ui.phonePage({ ok: false, message, site }));
        if (!a || a.secret !== p[2]) return bad('This code is not valid. Scan the code on your computer again.');
        if (a.claimed) return bad('This code was already used. Scan the new code on your computer.');
        const v = visits.get(a.visitId);
        if (!v || v.activeAttempt !== a.id || v.state !== 'waiting' || Date.now() >= a.expiresAt)
          return bad('This code expired. Scan the new code on your computer.');
        a.claimed = true;
        Object.assign(v, { state: 'scanned', scannedAt: Date.now() });
        const b = v && store.booking((x) => x.id === v.bookingId);
        return send(
          res,
          200,
          ui.phonePage({
            ok: true,
            attempt: { path: `${a.id}/${a.secret}`, sessionRef: a.sessionRef, challenge: a.challenge },
            b,
            r: b && ownerOf(b),
            edge: EDGE_FOR_BROWSERS,
            collectorTag,
            site,
          }),
        );
      }
      if ((p = m(/^\/meet\/([\w-]+)$/))) {
        const b = store.booking((x) => x.id === p[1]);
        if (!b?.room?.standIn || b.cancelled) return notFound(res);
        return send(res, 200, ui.meetPage({ b, r: ownerOf(b), site }));
      }
    }
    if (post) {
      if ((p = m(/^\/book\/([\w-]+)$/))) {
        const r = store.recruiter((x) => x.slug === p[1] && x.setUp);
        if (!r) return notFound(res, 'This booking link is not valid.');
        if (limited(req, 'book', 20))
          return send(
            res,
            429,
            ui.messagePage('Too many bookings', 'Too many bookings from here. Try again in a few minutes.', site),
          );
        const f = await form(req);
        const slot = (await slotsFor(r)).find((s) => s.start === f.get('start'));
        const name = f.get('name')?.trim().slice(0, 100);
        const email = f.get('email')?.trim().slice(0, 200);
        if (!slot || store.bookingsOf(r).some((b) => !b.cancelled && b.start < slot.end && slot.start < b.end))
          return send(res, 409, ui.messagePage('That time was just taken', 'Go back and pick another time.', site));
        if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email ?? ''))
          return send(res, 400, ui.messagePage('Missing details', 'Go back and enter your name and email.', site));
        if (f.get('adult') !== 'on')
          return send(
            res,
            400,
            ui.messagePage(
              'Confirm your age',
              "Verified Interviews is for people 18 or older. Go back and confirm you're 18 or older.",
              site,
            ),
          );
        const b = {
          id: token(9),
          recruiterId: r.id,
          token: token(18),
          hostToken: token(18),
          name,
          email,
          ...slot,
          status: 'booked',
          created: new Date().toISOString(),
          checks: [],
          joins: [],
        };
        store.data.bookings.push(b);
        store.save();
        try {
          await google.for(r).invite(b, `${PUBLIC_URL}/j/${b.token}`);
        } catch (err) {
          console.error(err.message);
          b.inviteError = `The Google Calendar invite failed (${err.message}). Send the candidate their join link: ${PUBLIC_URL}/j/${b.token}`;
        }
        store.save();
        return redirect(res, `/booked/${b.token}`);
      }
    }
    return false;
  };
}
