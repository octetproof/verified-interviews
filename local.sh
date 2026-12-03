#!/usr/bin/env bash
# Run Verified Interviews on your own computer (macOS or Linux).
#
#   ./local.sh                 with real Octet: needs a local Octet Browser setup (licence, edge certificate, signing key,
#                              tokens), in .local/octet/ or the folder OCTET_SETUP names
#   ./local.sh rehearsal       no Octet at all: pages let you pretend where each device is
#   ./local.sh dev             front-end work: rehearsal, and the app restarts whenever you save a file
#   ./local.sh phone           also scan the QR code with your real phone (either mode: ./local.sh rehearsal phone)
#   ./local.sh stop            stop it
#
# The phone check uses Octet LFA (the Octet Location app) when .local/lfa.env has Octet's test client (see below). That
# works in rehearsal too: the computer's country is pretend, the phone's check is real.
#
# Without "phone", the phone step opens on this computer (a link under the QR code): a phone can't reach localhost,
# and Octet's check needs HTTPS. "phone" opens a free, temporary Cloudflare tunnel (no account) that gives this
# computer an https://...trycloudflare.com address while it runs; the app and Octet's edge are both reached through
# it. Anyone with that address could open the app, so don't share it; it's random and gone when you stop.
set -euo pipefail
cd "$(dirname "$0")"
STATE="$PWD/.local"
# A local Octet Browser setup (edge binary, certificate, signing key, licence and read tokens). OCTET_SETUP overrides.
OCTET="${OCTET_SETUP:-$PWD/.local/octet}"
PORT=3001
EDGE_PORT=8081
mkdir -p "$STATE" && chmod 700 "$STATE"

say() { printf '\n\033[1m%s\033[0m\n' "$*"; }
die() { printf '\n\033[31m%s\033[0m\n' "$*" >&2; exit 1; }
OS=$(uname -s)

stop() {
  [ -f "$STATE/app.pid" ] && kill "$(cat "$STATE/app.pid")" 2>/dev/null || true
  [ -f "$STATE/edge.pid" ] && kill "$(cat "$STATE/edge.pid")" 2>/dev/null || true
  command -v docker >/dev/null && docker rm -f octet-edge-interviews >/dev/null 2>&1 || true
  [ -f "$STATE/tunnel.pid" ] && kill "$(cat "$STATE/tunnel.pid")" 2>/dev/null || true
  rm -f "$STATE/app.pid" "$STATE/edge.pid" "$STATE/tunnel.pid"
}
if [ "${1:-}" = stop ]; then stop && echo stopped; exit 0; fi
REHEARSAL=; PHONE=; WATCH=
for a in ${@+"$@"}; do case "$a" in rehearsal) REHEARSAL=1 ;; phone) PHONE=1 ;; dev) REHEARSAL=1 WATCH=1 ;; *) die "unknown option: $a" ;; esac; done

command -v node >/dev/null || die "Install Node.js 18 or later first: https://nodejs.org"
[ -d node_modules ] || npm ci --ignore-scripts --no-audit --no-fund --silent
stop

# The address browsers use: localhost, or a temporary https tunnel so a real phone can reach it.
BASE="http://localhost:$PORT"
APP_ENV=()
if [ -n "$PHONE" ]; then
  if ! command -v cloudflared >/dev/null; then
    if command -v brew >/dev/null; then
      echo "Installing cloudflared (Cloudflare's free tunnel tool) with Homebrew..."
      brew install cloudflared >/dev/null || die "could not install cloudflared; try: brew install cloudflared"
    else
      die "Install cloudflared first: https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/"
    fi
  fi
  say "Opening a temporary https address for this computer (Cloudflare quick tunnel)"
  (nohup cloudflared tunnel --no-autoupdate --url "http://localhost:$PORT" >"$STATE/tunnel.log" 2>&1 & echo $! >"$STATE/tunnel.pid")
  for _ in $(seq 1 30); do
    BASE=$(grep -oE 'https://[a-z0-9-]+\.trycloudflare\.com' "$STATE/tunnel.log" | head -1 || true)
    [ -n "$BASE" ] && break
    sleep 1
  done
  [ -n "$BASE" ] || { tail -20 "$STATE/tunnel.log"; die "the tunnel did not open (log above)"; }
  APP_ENV=(PUBLIC_URL="$BASE" EDGE_PROXY=1)
fi

# Octet LFA (the real phone check with the Octet Location app): Octet's test client, in .local/lfa.env (never committed):
#   LFA_CLIENT_ID=...
#   LFA_CLIENT_SECRET=...
# Octet registers its callback as http://localhost:3001/auth/lfa/callback. LFA_ISSUER defaults to factor.octetproof.com.
if [ -f "$STATE/lfa.env" ]; then
  chmod 600 "$STATE/lfa.env"
  LFA_ID=$(sed -n 's/^LFA_CLIENT_ID=//p' "$STATE/lfa.env" | tr -d '\r' | tail -1)
  LFA_SECRET=$(sed -n 's/^LFA_CLIENT_SECRET=//p' "$STATE/lfa.env" | tr -d '\r' | tail -1)
  LFA_ISS=$(sed -n 's/^LFA_ISSUER=//p' "$STATE/lfa.env" | tr -d '\r' | tail -1)
  [ -n "$LFA_ID" ] && [ -n "$LFA_SECRET" ] || die "$STATE/lfa.env needs LFA_CLIENT_ID= and LFA_CLIENT_SECRET= lines"
  # Always localhost: the browser comes back here even with "phone", and it's the address Octet registered.
  APP_ENV+=(LFA_ISSUER="${LFA_ISS:-https://factor.octetproof.com}" LFA_CLIENT_ID="$LFA_ID" LFA_CLIENT_SECRET="$LFA_SECRET"
    LFA_REDIRECT_URI="http://localhost:$PORT/auth/lfa/callback")
  echo "Phone check: Octet LFA (test client $LFA_ID). Open the app on http://localhost:$PORT, not the tunnel address."
else
  echo "(No .local/lfa.env: the phone check is Octet Browser on the phone, or pretend in rehearsal.)"
fi

# Google: the OAuth client JSON downloaded from Google Cloud (client_secret_*.json), picked up from Downloads once.
if [ ! -f "$STATE/google-client.json" ]; then
  F=$(ls -t "$HOME"/Downloads/client_secret_*.json 2>/dev/null | head -1 || true)
  if [ -n "$F" ]; then
    (umask 077 && cp "$F" "$STATE/google-client.json")
    echo "Using the Google client from $F (copied into verified-interviews/.local/; you can delete the download)."
  fi
fi
if [ -f "$STATE/google-client.json" ]; then
  node -e "
    const c = JSON.parse(require('fs').readFileSync(process.argv[1], 'utf8')).web;
    if (!c) { console.error('That Google client is not a Web application client. Create a Web application client.'); process.exit(1); }
    const want = 'http://localhost:$PORT/auth/google/callback';
    if (!(c.redirect_uris || []).includes(want)) console.log('Warning: the Google client does not list the redirect URI ' + want + '. Add it under Clients in Google Cloud, or sign-in will fail.');
  " "$STATE/google-client.json" || die "fix the Google client, delete verified-interviews/.local/google-client.json, and run again"
  APP_ENV+=(GOOGLE_CLIENT_FILE="$STATE/google-client.json")
else
  echo "(No Google client found in Downloads: invites go to the Outbox and the call is a stand-in page.)"
fi

start_app() {
  (PORT=$PORT DATA_FILE="$STATE/data.json" "$@" ${APP_ENV[@]+"${APP_ENV[@]}"} nohup node ${WATCH:+--watch-path=lib --watch-path=server.mjs} server.mjs >"$STATE/app.log" 2>&1 & echo $! >"$STATE/app.pid")
  sleep 2
  curl -fsS -o /dev/null "http://localhost:$PORT/" || { tail -20 "$STATE/app.log"; die "the app did not start (log above)"; }
}

if [ -n "$REHEARSAL" ]; then
  start_app env MOCK_OCTET=1
  say "Ready (rehearsal, no real Octet): open $BASE"
else
  [ -f "$OCTET/edge/registered" ] && [ -f "$OCTET/tokens.env" ] ||
    die "Real Octet needs a local Octet Browser setup, and this computer doesn't have one. For front-end work you
don't need it: ./local.sh dev (or ./local.sh rehearsal). The hosted app at interviews.octetproof.com uses real Octet."
  set -a && . "$OCTET/tokens.env" && set +a
  EXIT_IP=$(curl -fsS -4 --max-time 15 https://api.ipify.org || curl -fsS -4 --max-time 15 https://ifconfig.me) ||
    die "could not look up your public IP"
  say "Starting Octet's edge on localhost:$EDGE_PORT (reporting your public IP $EXIT_IP)"
  if [ "$OS" = Darwin ]; then
    if ! docker info >/dev/null 2>&1; then
      open -a Docker 2>/dev/null || true
      echo "Waiting for Docker Desktop to start..."
      for _ in $(seq 1 60); do docker info >/dev/null 2>&1 && break; sleep 2; done
      docker info >/dev/null 2>&1 || die "Docker Desktop isn't running. Start it, then run ./local.sh again."
    fi
    docker run -d --name octet-edge-interviews --platform "linux/$(uname -m | sed 's/x86_64/amd64/')" \
      -p "127.0.0.1:$EDGE_PORT:$EDGE_PORT" \
      -v "$OCTET/octet-edge:/octet-edge:ro" -v "$OCTET/edge:/edge:ro" \
      -e PORT="$EDGE_PORT" -e OCTET_URL=https://geo.octetproof.com -e LICENSE \
      -e ALLOWED_ORIGIN="$BASE" -e EXIT_IP="$EXIT_IP" \
      -e EDGE_CLIENT_CERT_FILE=/edge/client.crt -e EDGE_CLIENT_KEY_FILE=/edge/client.key \
      -e EDGE_SIGNING_KEY="$(cat "$OCTET/edge/signing.key")" \
      --entrypoint /octet-edge gcr.io/distroless/static-debian12 >/dev/null
    logs() { docker logs octet-edge-interviews 2>&1; }
  else
    (PORT=$EDGE_PORT OCTET_URL=https://geo.octetproof.com ALLOWED_ORIGIN="$BASE" EXIT_IP="$EXIT_IP" \
      EDGE_CLIENT_CERT_FILE="$OCTET/edge/client.crt" EDGE_CLIENT_KEY_FILE="$OCTET/edge/client.key" \
      EDGE_SIGNING_KEY="$(cat "$OCTET/edge/signing.key")" \
      nohup "$OCTET/octet-edge" >"$STATE/edge.log" 2>&1 & echo $! >"$STATE/edge.pid")
    logs() { cat "$STATE/edge.log"; }
  fi
  for _ in $(seq 1 15); do curl -fsS --max-time 2 "http://localhost:$EDGE_PORT/health" >/dev/null 2>&1 && break; sleep 1; done
  curl -fsS --max-time 2 "http://localhost:$EDGE_PORT/health" >/dev/null || { logs | tail -20; die "the edge did not start (log above)"; }
  start_app env OCTET_EDGE_URL="http://localhost:$EDGE_PORT" COLLECTOR_DIR="$OCTET/collector"
  say "Ready: open $BASE"
fi
if [ -n "$PHONE" ]; then
  echo "  Open that address on this computer (not localhost). Your phone scans the QR code and opens the same address."
  echo "  It changes every time you run ./local.sh phone, and old booking links stop working."
fi
cat <<EOF
  1. Sign in on http://localhost:$PORT (with Google if its client JSON was found; always localhost, even with
     "phone"), then set up your booking link. Anyone else who signs in gets their own.
  2. Open your booking link (shown on the Interviews page) and book a time as the candidate.
  3. On the interview's page, "Let them join now" skips the wait until 15 minutes before the start.
  4. Open the candidate's join link and scan the QR code with your phone (with "phone"), or use the link under the
     QR code. Pass: straight into the call. The interview's page shows the proof timeline and Octet's signed receipts.
  Logs: verified-interviews/.local/app.log. Stop: ./local.sh stop
EOF
