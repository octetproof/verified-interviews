// Everything the app keeps, in one JSON file: recruiters (each signs in with Google), their bookings, and the outbox
// (notifications, and invites while Google isn't connected). Writes are atomic (temp file + rename).
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { DEFAULT_POLICY } from './rules.mjs';

export const token = (bytes = 12) => randomBytes(bytes).toString('base64url');

/** A booking-link name from a person's name: "Sam Rivera" -> "sam-rivera". */
export const slugify = (s) =>
  String(s ?? '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'interviews';

export function newRecruiter({ email, name, picture, sub, tz }) {
  return {
    id: token(9),
    sub: sub ?? null, // Google's stable account id
    email,
    name: name || email.split('@')[0],
    picture: picture ?? null,
    company: '',
    title: 'Interview',
    duration: 30,
    tz: tz || 'UTC',
    days: [1, 2, 3, 4, 5],
    start: '09:00',
    end: '17:00',
    policy: DEFAULT_POLICY,
    slug: null, // set on sign-up (unique)
    setUp: false,
    google: null, // { refreshToken, problem }
    created: new Date().toISOString(),
  };
}

export function openStore(file) {
  mkdirSync(dirname(file), { recursive: true });
  const data = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { recruiters: [], bookings: [], outbox: [] };
  data.recruiters ??= [];
  data.bookings ??= [];
  data.outbox ??= [];
  data.secret ??= token(32); // signs session cookies when SESSION_SECRET isn't set

  // Files from the single-recruiter version: that recruiter becomes the first account, with their bookings.
  if (data.recruiter) {
    const old = data.recruiter;
    const r = { ...newRecruiter({ email: data.google?.email ?? old.email, name: old.name, tz: old.tz }), ...old };
    r.id = r.id ?? token(9);
    r.email = data.google?.email ?? old.email;
    r.policy = old.policy ?? DEFAULT_POLICY;
    r.google = data.google?.refreshToken ? { refreshToken: data.google.refreshToken, problem: null } : null;
    delete r.restricted;
    data.recruiters.push(r);
    for (const b of data.bookings) b.recruiterId ??= r.id;
    for (const m of data.outbox) m.recruiterId ??= r.id;
    delete data.recruiter;
    delete data.google;
  }

  const save = () => {
    writeFileSync(`${file}.tmp`, JSON.stringify(data, null, 2), { mode: 0o600 });
    renameSync(`${file}.tmp`, file);
  };
  save();
  return {
    data,
    save,
    recruiter: (pred) => data.recruiters.find(pred),
    booking: (pred) => data.bookings.find(pred),
    bookingsOf: (r) => data.bookings.filter((b) => b.recruiterId === r.id),
    uniqueSlug(base, except) {
      let s = slugify(base);
      for (let i = 2; data.recruiters.some((r) => r.slug === s && r !== except); i++) s = `${slugify(base)}-${i}`;
      return s;
    },
    send(mail) {
      data.outbox.unshift({ at: new Date().toISOString(), ...mail });
      data.outbox.length = Math.min(data.outbox.length, 500);
      save();
    },
  };
}
