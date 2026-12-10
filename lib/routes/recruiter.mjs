// The recruiter's app: interviews, settings, hosting the call.
import { SANCTIONED } from '../rules.mjs';

export function recruiterRoutes(ctx) {
  const { store, google, ui, site, LFA, PUBLIC_URL, ZONES, roomFor, send, redirect, notFound, form } = ctx;
  return async ({ req, res, path, q, me, m, get, post }) => {
    let p;
    if (get) {
      if (path === '/app') {
        const list = store.bookingsOf(me);
        return send(
          res,
          200,
          ui.dashboardPage({ me, bookings: list, publicUrl: PUBLIC_URL, connected: google.for(me).connected, site }),
        );
      }
      if (path === '/app/setup')
        return send(res, 200, ui.setupPage({ me, zones: ZONES, publicUrl: PUBLIC_URL, site, sanctioned: SANCTIONED }));
      if (path === '/app/outbox')
        return send(
          res,
          200,
          ui.outboxPage({ me, mail: store.data.outbox.filter((x) => x.recruiterId === me.id), site }),
        );
      if ((p = m(/^\/app\/interviews\/([\w-]+)$/))) {
        const b = store.booking((x) => x.id === p[1] && x.recruiterId === me.id);
        if (!b) return notFound(res);
        const participants = await google.for(me).participants(b);
        return send(res, 200, ui.interviewPage({ me, b, participants, publicUrl: PUBLIC_URL, site }));
      }
      if ((p = m(/^\/host\/([\w-]+)$/))) {
        const b = store.booking((x) => x.hostToken === p[1]);
        if (!b) return notFound(res);
        if (!me || me.id !== b.recruiterId) return redirect(res, `/signin?next=${encodeURIComponent(path)}`);
        if (b.cancelled) return notFound(res);
        const room = await roomFor(b);
        if (b.cancelled) return notFound(res);
        return redirect(res, room.url);
      }
    }
    if (post) {
      if (path === '/app/setup') {
        const f = await form(req);
        const hhmm = (v, d) => (/^\d{2}:\d{2}$/.test(v ?? '') ? v : d);
        const wantSlug = f.get('slug')?.trim();
        Object.assign(me, {
          name: f.get('name')?.trim().slice(0, 80) || me.name,
          company: (f.get('company') ?? me.company).trim().slice(0, 80),
          title: f.get('title')?.trim().slice(0, 80) || me.title,
          duration: [15, 20, 30, 45, 60].includes(Number(f.get('duration'))) ? Number(f.get('duration')) : me.duration,
          tz: ZONES.includes(f.get('tz')) ? f.get('tz') : me.tz,
          days: f
            .getAll('days')
            .map(Number)
            .filter((d) => d >= 0 && d <= 6),
          start: hhmm(f.get('start'), me.start),
          end: hhmm(f.get('end'), me.end),
          policy: {
            mode: f.get('mode') === 'block' ? 'block' : 'allow',
            countries: [
              ...new Set(
                (f.get('countries') ?? '')
                  .toUpperCase()
                  .split(/[^A-Z]+/)
                  .filter((c) => c.length === 2),
              ),
            ],
          },
          requireApp: LFA ? f.get('requireApp') === 'on' : Boolean(me.requireApp),
          slug: wantSlug ? store.uniqueSlug(wantSlug, me) : (me.slug ?? store.uniqueSlug(me.name, me)),
          setUp: true,
        });
        store.save();
        return redirect(res, '/app?saved=1');
      }
      if ((p = m(/^\/app\/interviews\/([\w-]+)\/(open|cancel)$/))) {
        const b = store.booking((x) => x.id === p[1] && x.recruiterId === me.id);
        if (!b) return notFound(res);
        if (p[2] === 'open') b.openNow = !b.openNow;
        if (p[2] === 'cancel' && (!b.cancelled || b.calendar?.cancelPending)) {
          b.cancelled = true;
          if (b.calendar) b.calendar.cancelPending = true;
          store.save();
          await google.for(me).cancel(b);
          if (b.calendar) delete b.calendar.cancelPending;
        }
        store.save();
        return redirect(res, q.get('back') === 'list' ? '/app' : `/app/interviews/${b.id}`);
      }
    }
    return false;
  };
}
