// Bookable slots from the recruiter's weekly hours, in the recruiter's time zone.

/** Milliseconds that `tz` is ahead of UTC at instant `ts`. */
function offset(ts, tz) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
      .formatToParts(new Date(ts))
      .map((x) => [x.type, x.value]),
  );
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ts / 1000) * 1000;
}

/** The instant when the wall clock in `tz` reads date (YYYY-MM-DD) at minutes after midnight. */
function zoned(date, minutes, tz) {
  const [y, m, d] = date.split('-').map(Number);
  const guess = Date.UTC(y, m - 1, d, 0, minutes);
  const first = guess - offset(guess, tz);
  return guess - offset(first, tz); // second pass settles daylight-saving edges
}

const minutesOf = (hhmm) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

/** Free slots for the next `days` days: [{ start, end }] as ISO strings, soonest first. */
export function freeSlots(recruiter, bookings, { days = 14, now = Date.now(), notice = 60 * 60e3, busy = [] } = {}) {
  const { tz, duration } = recruiter;
  const len = duration * 60e3;
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' });
  const weekday = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short' });
  const dayIndex = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  // Our own bookings, plus anything else in the recruiter's calendar (busy, from Google).
  const taken = [...bookings.filter((b) => !b.cancelled).map((b) => [Date.parse(b.start), Date.parse(b.end)]), ...busy];
  const out = [];
  for (let i = 0; i < days; i++) {
    const noon = now + i * 864e5;
    if (!recruiter.days.includes(dayIndex[weekday.format(noon)])) continue;
    const date = fmt.format(noon);
    for (let t = minutesOf(recruiter.start); t + duration <= minutesOf(recruiter.end); t += duration) {
      const start = zoned(date, t, tz);
      const end = start + len;
      if (start < now + notice) continue;
      if (taken.some(([a, b]) => start < b && a < end)) continue;
      out.push({ start: new Date(start).toISOString(), end: new Date(end).toISOString() });
    }
  }
  return out;
}
