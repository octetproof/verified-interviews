# Hosting Verified Interviews

What the team hosting it (Octet) sets up, and how. Everything runs on one small server. Keep provider credentials in root-owned files on the host (mode 0600). Store backups with restricted access.

## Who owns what

| Part | Owner | What it means |
| --- | --- | --- |
| The code repository | Octet (e.g. `octetproof/verified-interviews`), with the front-end owner as a collaborator | The front-end owner opens pull requests; Octet reviews and merges. Enable required code-owner approval on the production branch. |
| Front end: look, landing page, page wording and layout, images, video | Front-end owner | Octet reviews both `public/` and `lib/ui/`. Static content runs on the same origin as recruiter sessions. See `FRONTEND.md`. Merged changes go live by themselves. |
| Back end: location checks, Google, sessions, data | Octet reviews | `server.mjs` and `lib/`. |
| The server, domain and DNS | Octet | Rented and paid for by Octet; only Octet has a login. |
| Octet licence, edge certificate, signing key, read token | Octet | Entered on the server by someone at Octet. |
| Google Cloud project, Google's review | Octet | A company-owned project (under Octet's Google Workspace, if it has one). Its client secret stays on the server. |
| Privacy policy and terms | Octet (legal sign-off) | The pages are in `lib/ui/`; wording changes go through a pull request. |
| Candidates' and recruiters' data | Octet | `/var/lib/verified-interviews/data.json` on the server, plus backups. |

## Deploying from Octet's repository

Review the installer at the commit you intend to deploy. On the server, copy that reviewed script locally and run
`sudo bash setup.sh interviews.example.com`. It clones the public repository over HTTPS. Set `REPO_URL` and
`REPO_REF` to select another repository and branch. For a private repository, setup supports a read-only SSH deploy key.

The server then follows `main`: every merge goes live within about two minutes, with a compile check and an automatic
rollback if the new version doesn't start (`sudo verified-interviews deploys` shows the history). To deploy only by
hand instead, run setup with `AUTO_UPDATE=0` and use `sudo verified-interviews update`.

## What you need

| What | Details | Cost |
| --- | --- | --- |
| A server | Ubuntu 24.04, 2 GB RAM, public IPv4, region consistent with your privacy notice (e.g. Hetzner or DigitalOcean). Firewall: inbound TCP 22, 80, 443, 8443 | ~$5–12/month |
| Two DNS records | `A interviews.<domain>` and `A edge.interviews.<domain>`, both → the server's IP. No CDN or proxy in front (Octet's edge must see visitors' real connections) | Free |
| Octet Browser licence | Its portal is used for the edge certificate, signing key, read token and allowed origin | Existing |
| A Google Cloud project | Owned by the company (not a person): Calendar API, Meet REST API, sign-in. See below | Free |
| The code | This repository must be public, or fork it into your own GitHub and set `REPO_URL` when running setup | Free |

## Steps

1. **DNS:** A records (and AAAA, if the server has IPv6) for `interviews.<domain>` and `edge.interviews.<domain>`, pointing
   at the server. Wait until `dig +short interviews.<domain>` shows its IP.
2. **Octet's settings on the server.** Create both credential files as root with mode 0600. systemd reads them for the relevant service.
   - `/etc/verified-interviews/edge.env`: `OCTET_URL=https://geo.octetproof.com`, `LICENSE=...`,
     `ALLOWED_ORIGIN=https://interviews.<domain>`, `PORT=8443`
   - `/etc/verified-interviews/app.env`: `OCTET_READ_TOKEN`, `LFA_ISSUER`, `LFA_CLIENT_ID`, `LFA_CLIENT_SECRET`,
     `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`. Each LFA login uses the `any-country` policy with `octet_country` set
     to the computer's country (`LFA_POLICY_ID` overrides the policy). The app checks the token response's signed
     `octet_location_result` (decision allow, policy any-country, geofence = that country, our nonce). setup.sh adds `LFA_USER_KEY` to its own
     app.config.env: it keys each candidate's stable LFA user id, so never change it.
3. **Install** (from a copy of `deploy/setup.sh` on the server): `sudo bash setup.sh interviews.<domain>`.
   It installs Node.js, Caddy (HTTPS that renews itself), Octet's edge v1.10.0 (checksum-verified), the app, and
   services that restart on failure, on boot, and when new code is merged. For the private repo it prints a read-only
   deploy key and waits while it's added under the repo's Settings > Deploy keys. Re-running it is safe.
4. **The edge's certificate and signing key, with Octet** (`sudo verified-interviews octet` lists the steps):
   1. `sudo verified-interviews octet csr <licence ID>`: send Octet the certificate request.
   2. `sudo verified-interviews octet cert`: paste the certificate Octet sends back.
   3. `sudo verified-interviews octet key`: creates `EDGE_SIGNING_KEY` in edge.env, starts the edge, prints the kid
      and public key to send Octet. Ping Octet first: their challenge lasts 30 minutes.
   4. `sudo verified-interviews octet prove <challenge>`: send Octet the line it prints.
   5. `sudo verified-interviews octet check`: done when it says Octet accepts the edge.
5. **Google Cloud** (Octet's project): Calendar API and Meet REST API enabled; Google Auth Platform External and
   published, homepage `https://interviews.<domain>/`, privacy `/privacy`, terms `/terms`; a Web application client
   with redirect URI `https://interviews.<domain>/auth/google/callback`. Its ID and secret go in app.env.
6. **LFA** (Octet's client): redirect URI `https://interviews.<domain>/auth/lfa/callback`.
7. **Check:** `sudo verified-interviews status` lists anything missing. Then sign in at `https://interviews.<domain>`,
   set up a booking link, and book and join from a laptop and a phone with the Octet Location app.

Later: merged commits go live by themselves; `sudo verified-interviews update` also re-runs setup;
`status`, `logs`, `deploys`, `restart`.

## Google's review (to open sign-up to everyone)

The app asks for calendar and Meet permissions, which Google treats as sensitive.

- **Published but not yet reviewed:** any Google account can sign up, but sees a "Google hasn't verified this app"
  screen (Advanced → continue), and Google caps it at 100 users until review.
- **Testing** (not published): only listed test users, and their sign-ins expire after 7 days. Fine for a team demo.
- **Google Workspace alternative:** if only people in your own Workspace organization will use it, choose **Internal**
  audience: no review, no warning, no cap, no expiry.
- **Review** (removes the warning and the cap): in Google Auth Platform → Verification Center, submit with
  - the domain verified in Google Search Console,
  - homepage and privacy policy on that domain (the app serves both; have legal review `/privacy` and `/terms`),
  - a demo video (below), uploaded to YouTube as **Unlisted**, its link in the YouTube link field,
  - one line per scope, for example:
    - `calendar.events.owned`: creates the interview event in the recruiter's own calendar so Google sends the
      candidate the invite, and deletes it when the interview is cancelled. It can't touch calendars shared with them.
    - `calendar.freebusy`: reads the recruiter's busy times so the booking page only offers free slots.
    - `meetings.space.created`: creates the interview's Meet room when the candidate passes the location check, and
      reads who joined it and when, to show the recruiter join time versus check time.

  Sensitive-scope reviews typically take days to a few weeks.

### The demo video

Google's checklist: the full sign-in and consent flow in English, the app's name on the consent screen, the app's
OAuth client ID in the address bar of the consent screen, and each sensitive permission shown doing its job. Record it
on the live app with the Google account of a test user. You need a second browser window (the candidate) and a phone.

Before recording: put an event in the recruiter's Google Calendar during working hours this week, and remove
Verified Interviews from the recruiter's Google account (myaccount.google.com/connections) and sign out of the app.
If the app still has access, Google skips the consent screen and the video can't be used.

1. **Sign in.** Open `https://interviews.<domain>`, click **Get your booking link**, then **Continue with Google**.
   On Google's consent screen, stop and show three things: the app name (Verified Interviews), the `client_id=` part of
   the address bar (click into it so the whole address shows), and the list of permissions. The language picker at the
   bottom left must say English. Allow everything.
2. **Free/busy (`calendar.freebusy`).** Create the booking link, open it, and show that the time of the calendar event
   is not offered.
3. **Calendar event (`calendar.events.owned`).** In the second window, book a time as the candidate. Switch to Google
   Calendar and show the new event, with the join link in it.
4. **Meet room (`meetings.space.created`).** On the interview's page, click **Let them join now**. As the candidate,
   open the join link, scan the QR code with the phone, pass the check, and land in the Meet call, which is created
   at that moment.
5. **Who joined (`meetings.space.created`).** Back on the interview's page, show the proof timeline with the Meet join
   times Google reports.
6. **Cancel (`calendar.events.owned`).** Cancel the interview and show the event gone from Google Calendar.

Three or four minutes is enough. A caption or a spoken line naming the permission at each step speeds up the review.

## Deployment checks

Turn on "Require review from Code Owners" and the `check` job for `main`. The landing page runs on the same site as
recruiters' sessions, so a change to it can run code there. The app only listens on 127.0.0.1 (Caddy is in front), and
it won't start on a hosted server with any local test setting. Hosted servers enforce the Content-Security-Policy by
default; set `CSP_ENFORCE=0` only while diagnosing a blocked request.

Before real interviews, try one join with the browser phone check, one with the Octet Location app, and one that should
fail. Check the emailed invite holds only the Verified Interviews link, and that opening it in a fresh browser starts a
new check. Keep credentials and candidate data out of commits and logs.

## Data and operations

- Data: `/var/lib/verified-interviews/data.json` (recruiters, bookings, Octet's signed verdicts, Google refresh
  tokens). Back it up; keep it private. Config and secrets: `/etc/verified-interviews/` and `/etc/octet-edge/`.
- Page loads: `/var/lib/verified-interviews/pageloads.json` holds daily totals for the home, booking and join pages, by
  referring site. No addresses, names or cookies. Signed-in recruiters and bots that identify themselves aren't counted.
  To read them: `node /opt/verified-interviews-src/scripts/pageloads.mjs`.
- Each join costs Octet verdicts (one for the phone, one for the computer). The app rate-limits joins and bookings per
  address.
- The edge runs as its own user, without a proxy in front of it, on port 8443 with the edge hostname's certificate
  (copied from Caddy twice a day; it restarts when the certificate changes).
