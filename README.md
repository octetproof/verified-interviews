# Verified Interviews

Booking links, like Calendly, for interviews where joining the call needs a location check. Any recruiter signs up
with Google and shares their booking link. Candidates pick a time and get a normal Google Calendar invite. When they
join, they scan a QR code with their phone: Octet checks the phone and the computer, and only if both are in an
allowed country, the same one, the computer goes straight into the Google Meet call. A VPN doesn't block the join:
Octet's VPN flag is shown to the recruiter, who can ask the candidate to turn it off.

It targets remote-hiring fraud: candidates in sanctioned or disallowed countries interviewing through VPNs, or through
remotely controlled computers kept in the US ("laptop farms"). The phone stays with the person, so a US computer with
its user abroad fails.

## What's in it

- **Landing page and sign-up** with Google (any Google account; see `deploy/HOSTING.md` for Google's review).
- **Recruiter app:** booking link, availability (Google Calendar busy times hidden automatically), interview length,
  and who can join: **only these countries** (default US) or **anywhere except these**.
- **Booking page:** month calendar and times in the candidate's time zone; the invite comes from the recruiter's
  Google Calendar, with our Join link instead of a Meet link.
- **Optional extra check, Octet LFA:** by default the candidate's phone is checked with Octet Browser (scan a QR code
  with the camera, nothing to install). A recruiter can turn on "Require the Octet Location app" in their settings:
  their candidates then prove the phone's country with the app, hardware-attested. The booking page and invite say so.
- **Join:** a QR code that refreshes every 60 s and works once; the phone page runs Octet's check; on a pass the
  computer goes straight into a Meet room created at that moment (open to anyone with the link, if Google allows it for
  the account). A join window (15 min before to 10 min after the start), a setup test, and clear failure messages.
- **Proof timeline per interview:** each check (both devices' country, confidence, VPN flag), when the candidate was
  sent into the call, and when people actually joined the Meet call according to Google, with the gap since the
  passing check. **Signed receipts:** Octet's signed verdicts, verified against Octet's published keys, for anyone to
  re-check (`node scripts/verify-checks.mjs`).
- **Notifications** when a check fails (outbox; email is a later addition), rate limits, privacy and terms pages.

## Run it locally

```bash
cd verified-interviews
./local.sh                  # real Octet: needs a local Octet Browser setup in .local/octet (or OCTET_SETUP=<folder>)
./local.sh phone            # same, and scan the QR code with your real phone (temporary Cloudflare tunnel)
./local.sh rehearsal        # no Octet: the pages let you pretend where each device is (add "phone" too if you like)
./local.sh stop
```

Sign in at http://localhost:3001 (always localhost, even with `phone`). With a Google client JSON in your Downloads
(`client_secret_*.json`, a Web application client with redirect URI `http://localhost:3001/auth/google/callback`),
sign-in is Google's, and invites and Meet rooms are real. Without one, sign in with a name and email: invites go to an
outbox and the call is a stand-in page.

For the real phone check with the Octet Location app, put Octet's LFA test client in `.local/lfa.env` (two lines,
`LFA_CLIENT_ID=...` and `LFA_CLIENT_SECRET=...`; Octet registers `http://localhost:3001/auth/lfa/callback` for it). It
works in rehearsal too: the computer's country is pretend, the phone's check is real.

Locally, every check reports your computer's public IP (Octet's `EXIT_IP` local-test setting), phone included, so a
"phone abroad" can't be staged for real; use VPNs, or rehearsal mode. On a server, the edge sees each device's real
connection.

## Change the front end

See [`FRONTEND.md`](FRONTEND.md): the look is `public/app.css`, the landing page is `public/index.html`, the other
pages are `lib/ui.mjs`. `./local.sh dev` runs it with no Octet or Google and reloads as you edit.

## Host it

See [`deploy/HOSTING.md`](deploy/HOSTING.md): one server, two DNS records, then
`curl -fsSL .../deploy/setup.sh | sudo bash -s -- interviews.<domain>` and `sudo verified-interviews configure`.

## Limits

- It checks where the phone and computer are, not who the person is. A helper in an allowed country could scan the
  code for someone abroad; the 60 s single-use code forces that to happen live, and the proof timeline shows the gap
  between the check and the actual join.
- Octet's verdicts are country-level: regions such as Crimea can't be told apart from the rest of a country.

## Files

`server.mjs` routes and the join logic · `lib/rules.mjs` pass/fail · `lib/octet.mjs` Octet (and the rehearsal
stand-in) · `lib/google.mjs` Google sign-in, Calendar, Meet (and stand-ins) · `lib/auth.mjs` sessions ·
`lib/slots.mjs` free times · `lib/store.mjs` storage · `lib/ui.mjs` pages · `public/` landing page, CSS, assets · `deploy/` server setup ·
`scripts/verify-checks.mjs` re-verify saved Octet verdicts.

## Licence

The code in this repository is MIT-licensed, copyright Understone, Inc. (d/b/a Octet). See [LICENSE](LICENSE).

The MIT licence covers this repository's files only. Octet Browser (the collector and edge that `deploy/setup.sh`
downloads), Octet's other software, its APIs and hosted services, and the Octet name and brand are not covered. They
are licensed only under Octet's own agreements, starting with the
[Octet Browser licence agreement](https://octetproof.com/terms/browser/). To run this with real Octet checks you need
your own licence from Octet. See [NOTICE](NOTICE) for the full list.
