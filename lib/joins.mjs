// Joining: the in-memory join attempts, the join window, and recording a check's outcome on the booking.
import { evaluate } from './rules.mjs';
import { freeSlots } from './slots.mjs';

export function joins({ store, octet, google, PUBLIC_URL }) {
  const QR_SECONDS = 60;
  const EARLY_MIN = 15; // candidates can join from 15 minutes before the start...
  const LATE_MIN = 10; // ...to 10 minutes after it

  // Join attempts live in memory: a visit = one open join page (its computer check); an attempt = one QR code (its phone check).
  const visits = new Map();
  const attempts = new Map();
  const lfaLogins = new Map(); // LFA state -> { visitId, nonce, verifier, country, laptop, created }
  setInterval(() => {
    const old = Date.now() - 30 * 60e3;
    for (const [id, v] of visits) if (v.created < old) visits.delete(id);
    for (const [id, a] of attempts) if (a.created < old) attempts.delete(id);
    for (const [id, l] of lfaLogins) if (l.created < old) lfaLogins.delete(id);
  }, 60e3).unref();

  // Share in-flight room creation between host and candidate, and persist the result before issuing the URL.
  const creating = new Map();
  async function roomFor(b) {
    if (b.room) return b.room;
    if (!creating.has(b.id)) {
      creating.set(
        b.id,
        google
          .for(ownerOf(b))
          .createRoom(b)
          .then((room) => {
            b.room = room;
            store.save();
            return room;
          })
          .finally(() => creating.delete(b.id)),
      );
    }
    return creating.get(b.id);
  }

  const ownerOf = (b) => store.recruiter((r) => r.id === b.recruiterId);
  const slotsFor = async (r) =>
    freeSlots(r, store.bookingsOf(r), { busy: await google.for(r).busy(Date.now(), Date.now() + 15 * 864e5) });

  function joinWindow(b) {
    if (b.cancelled) return { ok: false, message: 'This interview was cancelled.' };
    const start = Date.parse(b.start);
    const opens = start - EARLY_MIN * 60e3;
    const closes = start + LATE_MIN * 60e3;
    if ((b.openNow || Date.now() >= opens) && Date.now() <= closes) return { ok: true };
    if (Date.now() < opens)
      return { ok: false, message: `You can join from ${EARLY_MIN} minutes before the start.`, opens };
    return { ok: false, message: 'The time to join this interview has passed. Contact the recruiter.' };
  }

  const brief = (v) =>
    v && {
      country: v.country,
      geofence: v.geofence,
      claimedRegion: v.claimedRegion,
      confidence: v.confidence,
      alarm: v.alarm,
      deviceKey: v.deviceKey,
      kid: v.kid,
      at: v.at,
      method: v.method,
    };

  /** Record a check's outcome on the booking (with the signed verdicts), notify on failure, and return it. */
  function recordCheck(visit, { phone, laptop, result, tokens }) {
    const b = store.booking((x) => x.id === visit.bookingId);
    const r = ownerOf(b);
    const record = {
      at: new Date().toISOString(),
      mode: visit.mode,
      ...result,
      policy: r.policy,
      phone: brief(phone),
      laptop: brief(laptop),
      tokens,
    };
    (b.checks ??= []).push(record);
    if (visit.mode === 'join') {
      if (result.pass) b.status = 'verified';
      else if (b.status !== 'verified') b.status = 'failed';
      if (!result.pass) {
        store.send({
          recruiterId: r.id,
          to: r.email,
          subject: `Location check failed: ${b.name}`,
          body: `${b.name} tried to join and the location check failed: ${result.detail}\n\nDetails: ${PUBLIC_URL}/app/interviews/${b.id}`,
        });
      }
    }
    store.save();
    if (result.pass) {
      visit.evidence = { phone: brief(phone), laptop: brief(laptop) };
      visit.validUntil = Math.min(
        Date.now() + 300_000,
        (laptop?.expires ?? Infinity) * 1000,
        (phone?.expires ?? Infinity) * 1000,
      );
    }
    visit.result = result;
    visit.country = result.pass ? (phone?.country ?? laptop?.country) : undefined;
    visit.state = result.pass ? 'pass' : 'fail';
    console.log(
      `check ${b.id} (${visit.mode}): ${result.pass ? 'PASS' : `FAIL ${result.reason}`} phone=${phone?.country}/${phone?.alarm}${phone?.method === 'lfa' ? '/lfa' : ''} computer=${laptop?.country}/${laptop?.alarm}`,
    );
    return result;
  }

  const safe = (p) => p.catch((err) => (console.error('octet:', err.message), null));

  /** Octet Browser on both devices: phone and computer verdicts → pass or fail. */
  async function check(visit, attempt) {
    const r = ownerOf(store.booking((x) => x.id === visit.bookingId));
    const [phone, laptop] = await Promise.all([
      safe(octet.verdict(attempt.sessionRef)),
      safe(octet.verdict(visit.laptopRef)),
    ]);
    return recordCheck(visit, {
      phone,
      laptop,
      result: r.requireApp
        ? {
            pass: false,
            reason: 'app-required',
            detail: 'This interview requires the Octet Location app. Reopen the join link.',
          }
        : evaluate(phone, laptop, r.policy),
      tokens: { phone: phone?.token ?? null, laptop: laptop?.token ?? null },
    });
  }

  return { QR_SECONDS, visits, attempts, lfaLogins, ownerOf, slotsFor, roomFor, joinWindow, recordCheck, safe, check };
}
