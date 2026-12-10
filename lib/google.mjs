// Where the app touches Google: the calendar invite and the Meet room. Until a Google Cloud project is connected,
// placeholders stand in: invites go to the local outbox (/outbox) as emails plus an .ics file, and the "Meet room"
// is a local page. The rest of the app does not know the difference.

/** An iCalendar invite for a booking, with our Join link where a Meet link would be. */
export function ics(b, recruiter, joinUrl) {
  const stamp = (iso) => iso.replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const esc = (s) =>
    String(s)
      .replace(/[\\;,]/g, (c) => `\\${c}`)
      .replace(/\r\n?|\n/g, '\\n');
  // RFC 6868 parameter encoding for quoted display names.
  const cn = (s) =>
    '"' +
    String(s)
      .replace(/\^/g, '^^')
      .replace(/"/g, "^'")
      .replace(/\r\n?|\n/g, '^n') +
    '"';
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//verified-interviews//EN',
    'METHOD:REQUEST',
    'BEGIN:VEVENT',
    `UID:${b.id}@verified-interviews`,
    `DTSTAMP:${stamp(new Date().toISOString())}`,
    `DTSTART:${stamp(b.start)}`,
    `DTEND:${stamp(b.end)}`,
    `SUMMARY:${esc(`${recruiter.title}: ${b.name} and ${recruiter.name}`)}`,
    `LOCATION:${esc(joinUrl)}`,
    `DESCRIPTION:${esc(`Join: ${joinUrl}\n\nWhen you join, you'll scan a QR code with your phone to confirm your location. It takes a few seconds.`)}`,
    `ORGANIZER;CN=${cn(recruiter.name)}:mailto:${recruiter.email}`,
    `ATTENDEE;CN=${cn(b.name)};RSVP=TRUE:mailto:${b.email}`,
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].join('\r\n');
}

// Google's endpoints. GOOGLE_TEST_BASE points them all at a fake Google, for tests only.
const T = process.env.GOOGLE_TEST_BASE;
const URLS = {
  auth: T ? `${T}/auth` : 'https://accounts.google.com/o/oauth2/v2/auth',
  token: T ? `${T}/token` : 'https://oauth2.googleapis.com/token',
  userinfo: T ? `${T}/userinfo` : 'https://openidconnect.googleapis.com/v1/userinfo',
  calendar: T ? `${T}/calendar/v3` : 'https://www.googleapis.com/calendar/v3',
  meet: T ? `${T}/meet/v2` : 'https://meet.googleapis.com/v2',
};
// Sign-in (which is also sign-up), create events in the recruiter's calendar, read their busy times, create Meet rooms
// and read who joined them.
const SCOPES = [
  'openid',
  'email',
  'profile',
  'https://www.googleapis.com/auth/calendar.events.owned',
  'https://www.googleapis.com/auth/calendar.freebusy',
  'https://www.googleapis.com/auth/meetings.space.created',
].join(' ');

const when = (b, r) =>
  new Date(b.start).toLocaleString('en-US', {
    timeZone: r.tz,
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  });
const inviteText = (r, joinUrl) =>
  `${r.name}${r.company ? ` (${r.company})` : ''} invited you to an interview.\n\nJoin: ${joinUrl}\n\n${
    r.requireApp
      ? "When you join, you'll scan a code with the Octet Location app on your phone to confirm your location. Install it before the interview: iPhone https://apps.apple.com/app/octet-location/id6780920912 · Android https://play.google.com/store/apps/details?id=com.octetproof.location"
      : "When you join, you'll scan a QR code with your phone to confirm your location. It takes a few seconds."
  }\n\nTest your setup any time before: ${joinUrl.replace('/j/', '/t/')}`;

/**
 * Google for the whole app. `client` = the OAuth client JSON downloaded from Google Cloud ({ web: {...} }), or null
 * (then recruiters sign in locally and invites/rooms are stand-ins: the outbox and a local "room" page).
 * `for(recruiter)` gives that recruiter's calendar and Meet, through their own Google sign-in.
 */
export function google({ store, publicUrl, client, redirectUri }) {
  const web = client?.web ?? null;
  const access = new Map(); // recruiter id -> { token, expires }
  const busyCache = new Map(); // recruiter id -> { at, busy }

  const form = (body) => ({
    signal: AbortSignal.timeout(10_000),
    redirect: 'error',
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(body),
  });

  async function tokenFor(r) {
    const a = access.get(r.id);
    if (a && a.expires > Date.now() + 60e3) return a.token;
    const res = await fetch(
      URLS.token,
      form({
        client_id: web.client_id,
        client_secret: web.client_secret,
        refresh_token: r.google.refreshToken,
        grant_type: 'refresh_token',
      }),
    );
    const body = await res.json();
    if (!res.ok) {
      // invalid_grant: revoked, or expired (apps in Google's "Testing" mode get 7-day sign-ins). Stand-ins until they sign in again.
      if (body.error === 'invalid_grant') {
        r.google = {
          refreshToken: null,
          problem: 'Your Google connection expired. Sign in again to reconnect your calendar.',
        };
        store.save();
      }
      throw new Error(`Google token refresh failed: ${body.error ?? res.status}`);
    }
    access.set(r.id, { token: body.access_token, expires: Date.now() + body.expires_in * 1000 });
    return body.access_token;
  }

  async function call(r, method, url, body) {
    const res = await fetch(url, {
      method,
      signal: AbortSignal.timeout(15_000),
      redirect: 'error',
      headers: {
        authorization: `Bearer ${await tokenFor(r)}`,
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    const data = text ? JSON.parse(text) : {};
    if (!res.ok) {
      const err = new Error(
        `Google ${method} ${url.replace(/\?.*/, '')} failed: ${res.status} ${String(data.error?.message ?? text).slice(0, 200)}`,
      );
      err.status = res.status;
      throw err;
    }
    return data;
  }

  return {
    configured: Boolean(web),

    authUrl(state, { loginHint } = {}) {
      return `${URLS.auth}?${new URLSearchParams({
        client_id: web.client_id,
        redirect_uri: redirectUri,
        response_type: 'code',
        scope: SCOPES,
        access_type: 'offline',
        prompt: 'consent',
        include_granted_scopes: 'true',
        state,
        ...(loginHint ? { login_hint: loginHint } : {}),
      })}`;
    },

    async ownsLegacyAccount(r, sub) {
      if (r.sub || !web || !r.google?.refreshToken) return false;
      try {
        const res = await fetch(URLS.userinfo, {
          headers: { authorization: `Bearer ${await tokenFor(r)}` },
          signal: AbortSignal.timeout(8000),
        });
        return res.ok && (await res.json()).sub === sub;
      } catch {
        return false;
      }
    },

    /** Finish Google sign-in: who they are, plus a refresh token for their calendar and Meet. */
    async finishAuth(code) {
      const res = await fetch(
        URLS.token,
        form({
          code,
          client_id: web.client_id,
          client_secret: web.client_secret,
          redirect_uri: redirectUri,
          grant_type: 'authorization_code',
        }),
      );
      const body = await res.json();
      if (!res.ok) throw new Error(`Google sign-in failed: ${body.error_description ?? body.error ?? res.status}`);
      const missing = SCOPES.split(' ').filter((s) => s.startsWith('https://') && !(body.scope ?? '').includes(s));
      if (missing.length) {
        throw new Error(
          "Google didn't grant every permission the app needs (calendar events, free/busy, Meet rooms). Sign in again and leave every box ticked.",
        );
      }
      const profile = await fetch(URLS.userinfo, {
        signal: AbortSignal.timeout(8000),
        headers: { authorization: `Bearer ${body.access_token}` },
      });
      if (!profile.ok) throw new Error('Google profile request failed');
      const me = await profile.json();
      if (
        typeof me.sub !== 'string' ||
        !me.sub ||
        typeof me.email !== 'string' ||
        !me.email ||
        me.email_verified !== true
      )
        throw new Error('Google did not return a verified account');
      return {
        sub: me.sub,
        email: me.email,
        name: me.name,
        picture: me.picture,
        refreshToken: body.refresh_token ?? null,
        accessToken: body.access_token,
        expiresIn: body.expires_in,
      };
    },
    remember(r, accessToken, expiresIn) {
      access.set(r.id, { token: accessToken, expires: Date.now() + expiresIn * 1000 });
    },

    /** One recruiter's calendar and Meet. */
    for(r) {
      const linked = Boolean(web && r.google?.refreshToken);
      return {
        connected: linked,

        /** Busy times in the recruiter's calendar: [[startMs, endMs], ...]. Empty when not connected. */
        async busy(from, to) {
          if (!linked) return [];
          const c = busyCache.get(r.id);
          if (c && Date.now() - c.at < 60e3) return c.busy;
          try {
            const data = await call(r, 'POST', `${URLS.calendar}/freeBusy`, {
              timeMin: new Date(from).toISOString(),
              timeMax: new Date(to).toISOString(),
              items: [{ id: 'primary' }],
            });
            const busy = (data.calendars?.primary?.busy ?? []).map((x) => [Date.parse(x.start), Date.parse(x.end)]);
            busyCache.set(r.id, { at: Date.now(), busy });
            return busy;
          } catch (err) {
            console.error(err.message);
            return [];
          }
        },

        /** The calendar invite. Google: an event in the recruiter's calendar, and Google emails the candidate. */
        async invite(b, joinUrl) {
          if (linked) {
            const ev = await call(
              r,
              'POST',
              `${URLS.calendar}/calendars/primary/events?sendUpdates=all&conferenceDataVersion=1`,
              {
                summary: `${r.title}: ${b.name} and ${r.name}`,
                location: joinUrl,
                description: inviteText(r, joinUrl),
                start: { dateTime: b.start },
                end: { dateTime: b.end },
                attendees: [{ email: b.email, displayName: b.name }],
                guestsCanInviteOthers: false,
                guestsCanSeeOtherGuests: false,
              },
            );
            b.calendar = { eventId: ev.id, link: ev.htmlLink };
            // Calendar can add its own Meet link (the "automatically add Google Meet" setting); that link would skip the check.
            if (ev.hangoutLink || ev.conferenceData) {
              b.calendar.warning =
                'Google Calendar added its own Meet link to this invite, which skips the check. Turn off "Automatically add Google Meet video conferences" in Google Calendar settings.';
            }
            busyCache.delete(r.id);
            return;
          }
          store.send({
            recruiterId: r.id,
            to: b.email,
            subject: `Invitation: ${r.title} with ${r.name}, ${when(b, r)}`,
            body: inviteText(r, joinUrl),
            ics: `${publicUrl}/invite/${b.token}.ics`,
          });
          store.send({
            recruiterId: r.id,
            to: r.email,
            subject: `New booking: ${b.name}, ${when(b, r)}`,
            body: `${b.name} <${b.email}> booked ${r.title}.\n\n${publicUrl}/app`,
            ics: `${publicUrl}/invite/${b.token}.ics`,
          });
        },

        /** Cancel the invite (Google tells the candidate). */
        async cancel(b) {
          if (b.calendar?.eventId && !linked) throw new Error('Reconnect Google to cancel the calendar event');
          if (linked && b.calendar?.eventId) {
            try {
              await call(
                r,
                'DELETE',
                `${URLS.calendar}/calendars/primary/events/${encodeURIComponent(b.calendar.eventId)}?sendUpdates=all`,
              );
            } catch (err) {
              if (err.status !== 410 && err.status !== 404) throw err;
            }
            busyCache.delete(r.id);
            return;
          }
          store.send({
            recruiterId: r.id,
            to: b.email,
            subject: `Cancelled: ${r.title}, ${when(b, r)}`,
            body: 'This interview was cancelled.',
          });
        },

        /**
         * The Meet room, created on first use. Restricted: everyone except the recruiter asks to join, so someone given a
         * forwarded Meet link or the room's dial-in number can't walk in. If Google refuses that setting, the room gets
         * the account's default access, and the interview page says so.
         */
        async createRoom(b) {
          if (!linked) return { id: b.id, url: `${publicUrl}/meet/${b.id}`, standIn: true };
          let space;
          let restricted = true;
          try {
            space = await call(r, 'POST', `${URLS.meet}/spaces`, { config: { accessType: 'RESTRICTED' } });
          } catch (err) {
            if (err.status !== 400 && err.status !== 403) throw err;
            console.error(`${err.message}; creating a Meet room with the account's default access instead`);
            space = await call(r, 'POST', `${URLS.meet}/spaces`, {});
            restricted = false;
          }
          return { id: space.name, url: space.meetingUri, code: space.meetingCode, restricted };
        },

        /** Who joined the booking's Meet room and when, from Google's conference records. null when unavailable. */
        async participants(b) {
          if (!linked || !b.room || b.room.standIn) return null;
          try {
            const recs = await call(
              r,
              'GET',
              `${URLS.meet}/conferenceRecords?filter=${encodeURIComponent(`space.name = "${b.room.id}"`)}`,
            );
            const out = [];
            for (const rec of recs.conferenceRecords ?? []) {
              const ps = await call(r, 'GET', `${URLS.meet}/${rec.name}/participants?pageSize=100`);
              for (const p of ps.participants ?? []) {
                const who =
                  p.signedinUser?.displayName ?? p.anonymousUser?.displayName ?? p.phoneUser?.displayName ?? 'Someone';
                out.push({ name: who, joined: p.earliestStartTime, left: p.latestEndTime ?? null });
              }
            }
            return out.sort((x, y) => Date.parse(x.joined) - Date.parse(y.joined));
          } catch (err) {
            console.error(err.message);
            return null;
          }
        },
      };
    },
  };
}
