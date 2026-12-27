// Public pages: sign-in, privacy, terms, and the plain message page.
import { esc, ICON, layout, footer } from './layout.mjs';

export function signInPage({ site, error }) {
  return layout(
    'Sign in',
    `<main class="page"><div class="narrow w440">
      <div class="card pad center">
        <div class="mb16"><img src="/static/brand/octet-icon-white.svg" alt="Octet" class="h32"></div>
        <h1 class="fs24">Sign in or create your account</h1>
        <p class="muted">Sign in with Google to get your booking link. Interviews go into your Google Calendar and run on Google Meet.</p>
        ${error ? `<div class="banner my14 left">${esc(error)}</div>` : ''}
        ${
          site.googleSignIn
            ? `<a class="btn lg block g-btn" href="/auth/google">${ICON.google} Continue with Google</a>
          <p class="small faint t12">Google will ask you to let the app add interviews to your calendar, see when you're busy, and create Meet rooms.</p>`
            : ''
        }
        ${
          site.localSignIn
            ? `${site.googleSignIn ? '<div class="or">or, for local testing</div>' : '<div class="banner info small left mt8">Google isn\'t set up on this copy, so sign in with a name and email. Invites go to an outbox and the call is a stand-in page.</div>'}
          <form method="post" action="/auth/local" class="stack left mt16">
            <div><label class="f" for="n">Your name</label><input id="n" name="name" required autocomplete="name"></div>
            <div><label class="f" for="e">Email</label><input id="e" name="email" type="email" required autocomplete="email"></div>
            <button class="block">Continue</button>
          </form>`
            : ''
        }
      </div>
      <p class="small faint center mt14">By continuing you confirm you're 18 or older and agree to the <a href="/terms">terms</a> and <a href="/privacy">privacy policy</a>.</p>
    </div></main>`,
    { site },
  );
}

export function privacyPage(site) {
  return layout(
    'Privacy policy',
    `<main class="page wrap"><div class="prose">
      <h1>Privacy policy</h1><p class="faint">Last updated December 2026</p>
      <p>Verified Interviews lets recruiters book interviews where joining the video call requires a location check by Octet. This page explains what it collects and why.</p>
      <h2>Recruiters</h2>
      <ul><li><b>Google account:</b> your name, email address and profile picture, to sign you in.</li>
      <li><b>Google Calendar:</b> we create an event in your calendar for each booking (Google emails the invite to the candidate) and read your free/busy times so candidates only see times you're free. We don't read your events' contents.</li>
      <li><b>Google Meet:</b> we create a Meet room for each interview and read who joined it and when, to show you when the candidate joined relative to their location check.</li>
      <li><b>Your settings:</b> availability, time zone, interview details and which countries may join.</li></ul>
      <p>Google data is used only to provide these features, isn't sold or used for advertising, and is handled in line with the Google API Services User Data Policy, including its Limited Use requirements. It isn't used to train AI or machine-learning models, and isn't sent to any service that does.</p>
      <p><b>Who sees it:</b> your name, and your company if you add one, appear on your booking page and in the invites sent to your candidates. Google receives what it needs to create the event and the Meet room. We don't share Google data with anyone else, and Octet's location check never receives it.</p>
      <h2>Candidates</h2>
      <ul><li><b>Booking details:</b> your name and email, to send the invite.</li>
      <li><b>Location checks:</b> when you join, Octet checks your phone and computer and returns a signed verdict: country, confidence, and whether the connection looks like a VPN or proxy. We keep these verdicts with the booking and show them to the recruiter. We don't receive your precise location. The browser check never asks for location permission. If the recruiter requires the Octet Location app, that app asks for it on your phone.</li>
      <li><b>What the check reads:</b> on the join and phone pages only, while the check runs, Octet's script and server read your connection (IP address, connection and TLS properties, network timing, browser headers) and your browser and device settings (time zone, language, screen properties, how the device draws graphics and plays audio, signs of automation or extensions). It reads no page content and no cookies. Octet keeps this data in memory for up to 2 minutes, and a hash of each check and the network's location and type, without your IP address, for up to an hour. Details: <a href="https://octetproof.com/docs/browser/concepts/privacy/" rel="noopener">Octet Browser privacy and data</a>.</li>
      <li><b>Octet Location app:</b> if the recruiter requires it, your phone's check is made by the Octet Location app, under Octet's own terms.</li></ul>
      <h2>In your browser</h2>
      <p>No advertising, tracking pixels, analytics services or session recording. Fonts and scripts are served from this site. The only other services involved are Google (sign-in, Calendar and Meet) and Octet (the location check). The only cookies are a sign-in cookie for recruiters and a short-lived one during Google sign-in. On the join and phone pages, Octet's script also keeps a device key in your browser's storage for this site, so it can recognise the same device on a later check; clearing this site's data removes it.</p>
      <h2>Page counts</h2>
      <p>We count how many times the home, booking and join pages are loaded. For each day we keep a total for each kind of page and for the site people came from, such as linkedin.com. We don't store IP addresses, names, cookies or which booking it was with these totals, and they aren't linked to anyone. We delete them after a year.</p>
      <h2>Age</h2>
      <p>Verified Interviews is for people 18 or older. We don't knowingly collect data from anyone younger. If you believe someone under 18 has used it, contact us and we'll delete their data.</p>
      <h2>How data is protected</h2>
      <p>Verified Interviews runs on one server in Helsinki, Finland, hosted by Hetzner. Every connection uses HTTPS. Your data, including the tokens Google issues so the app can reach your calendar and Meet, is stored on that server in a folder that only the app and the server's administrators can read. Pages are served with a strict Content-Security-Policy, and forms only accept requests from the app's own pages.</p>
      <h2>Retention and deletion</h2>
      <ul><li><b>Bookings and their checks:</b> kept for 90 days after the interview, then deleted.</li>
      <li><b>Recruiter accounts</b> (name, email, picture, settings and Google tokens): kept while you use Verified Interviews. To delete your account and all its data, email <a href="mailto:support@octetproof.com">support@octetproof.com</a>, and we delete it within 30 days.</li>
      <li><b>Google access:</b> you can remove the app's access at any time from your Google account's third-party access page. The app then can't reach your calendar or Meet.</li>
      <li><b>Backups:</b> deleted data can stay in the server's backups for up to 7 days.</li></ul>
      <h2>Contact</h2>
      <p>To ask about or delete your data, email <a href="mailto:support@octetproof.com">support@octetproof.com</a>. Candidates can also contact the recruiter who invited them. Verified Interviews is run by Octet (Understone, Inc.).</p>
    </div></main>${footer()}`,
    { site },
  );
}

export function termsPage(site) {
  return layout(
    'Terms',
    `<main class="page wrap"><div class="prose">
      <h1>Terms</h1><p class="faint">Last updated November 2026</p>
      <p>Verified Interviews is a free beta app built on Octet proof of location, provided as is, without warranties.</p>
      <p>A location check reports where a device appears to be, at the country level, with a confidence. Regions within a country, such as Crimea, can't be told apart from the rest of it. It is not identity verification, and it does not prove who is using a device. Use it as one signal among others in your hiring process, in line with the laws that apply to you, including employment, privacy and anti-discrimination law.</p>
      <p>You must be 18 or older to use Verified Interviews, as a recruiter or as a candidate.</p>
      <p>Recruiters are responsible for the interviews they book and for telling candidates that joining includes a location check. Don't use the service to track people or for anything other than verifying interview joins.</p>
    </div></main>${footer()}`,
    { site },
  );
}

export const messagePage = (title, text, site = {}) =>
  layout(
    title,
    `<main class="page"><div class="narrow"><div class="card pad center"><h1 class="fs22">${esc(title)}</h1><p class="muted">${esc(text)}</p><a class="btn ghost" href="/">Home</a></div></div></main>`,
    { site },
  );
