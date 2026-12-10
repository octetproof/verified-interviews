#!/usr/bin/env bash
# Verified Interviews on a fresh Ubuntu server (24.04 or later) with a public IPv4 address. One command:
#
#   sudo bash setup.sh interviews.octetproof.com          (from a copy of this file, e.g. scp'd to the server)
#
# The code comes from REPO_URL (default: Octet's public repo over HTTPS). For a private repo the script makes a read-only
# deploy key, prints it, and waits while it's added under the repository's Settings > Deploy keys. A public repo can
# use its https address instead: sudo REPO_URL=https://github.com/<org>/verified-interviews.git bash setup.sh ...
#
# Before running it: DNS records for interviews.<domain> AND edge.interviews.<domain> pointing at this server (A, and
# AAAA if the server has IPv6), and inbound TCP 22, 80, 443 and 8443 open in the server's firewall.
#
# Secrets are Octet's and never come from this script. Octet puts them in:
#   /etc/verified-interviews/edge.env  OCTET_URL, LICENSE, ALLOWED_ORIGIN, PORT (and EDGE_SIGNING_KEY, added by
#                                      'verified-interviews octet key')
#   /etc/verified-interviews/app.env   OCTET_READ_TOKEN, LFA_ISSUER, LFA_CLIENT_ID, LFA_CLIENT_SECRET, GOOGLE_CLIENT_ID,
#                                      GOOGLE_CLIENT_SECRET
# This script writes only its own non-secret settings, next to them: app.config.env and /etc/octet-edge/edge.config.env.
#
# What it sets up, all on this server:
#   - the app at https://interviews.example.com (Caddy in front: HTTPS certificates that renew themselves)
#   - Octet's edge at https://edge.interviews.example.com:8443, reached directly so it sees each visitor's real
#     connection (no proxy in front of it), from Octet's public release, checksum-verified
#   - services that start on boot and restart on failure; the app's data in /var/lib/verified-interviews
# Then the edge's certificate and signing key, with Octet: `sudo verified-interviews octet` lists the steps.
# Safe to re-run: it updates the app and skips what is already done.
set -euo pipefail

APP_HOST="${1:-${APP_HOST:-}}"
EDGE_HOST="${EDGE_HOST:-edge.$APP_HOST}"
REPO_URL="${REPO_URL:-https://github.com/octetproof/verified-interviews.git}"
REPO_REF="${REPO_REF:-main}"   # the branch the server runs, and auto-updates from
AUTO_UPDATE="${AUTO_UPDATE:-1}" # 1: pick up new commits on that branch every 2 minutes (0: only on 'verified-interviews update')
NODE_MAJOR="${NODE_MAJOR:-24}" # Node.js LTS line: the newest release in it is installed, checksum-verified
CHECKOUT=/opt/verified-interviews-src
CONF=/etc/verified-interviews
EDGE_CONF=/etc/octet-edge
DATA=/var/lib/verified-interviews
EDGE_PORT=8443
EDGE_VERSION="${EDGE_VERSION:-v1.10.0}" # Octet Browser release for the edge and collector (same release for both)
REL=https://github.com/octetproof/octet-browser/releases/download/$EDGE_VERSION
# npm ci runs as root here and in the auto-update, so dependencies' install scripts never run.
# The app's one dependency (qrcode) needs none.
NPM_CI="npm ci --omit=dev --ignore-scripts --no-audit --no-fund --silent"

say() { printf '\n\033[1m%s\033[0m\n' "$*"; }
die() { printf '\n\033[31m%s\033[0m\n' "$*" >&2; exit 1; }
[ "$(id -u)" = 0 ] || die "run as root: ... | sudo bash -s -- interviews.example.com"
[ -n "$APP_HOST" ] || die "say which address the app lives at: ... | sudo bash -s -- interviews.example.com"
[[ "$APP_HOST" =~ ^[a-z0-9.-]+\.[a-z]{2,}$ ]] || die "'$APP_HOST' doesn't look like a hostname"
command -v apt-get >/dev/null || die "this script expects Ubuntu or Debian"

say "1/6 Packages"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq curl git openssh-client openssl ca-certificates xz-utils dnsutils gnupg >/dev/null
# Caddy from Caddy's own repository (caddyserver.com/docs/install), not the distribution's, which can be years old.
# Recent builds use hybrid post-quantum key exchange (X25519MLKEM768) for HTTPS by default.
if [ ! -f /etc/apt/sources.list.d/caddy-stable.list ]; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' >/etc/apt/sources.list.d/caddy-stable.list
  chmod o+r /usr/share/keyrings/caddy-stable-archive-keyring.gpg /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -qq
fi
apt-get install -y -qq -o Dpkg::Options::=--force-confold caddy >/dev/null
echo "Caddy $(caddy version | cut -d' ' -f1)"
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt "$NODE_MAJOR" ]; then
  case "$(uname -m)" in x86_64) ARCH=x64 ;; aarch64) ARCH=arm64 ;; *) die "unsupported CPU $(uname -m)" ;; esac
  TMP=$(mktemp -d)
  DIST="https://nodejs.org/dist/latest-v$NODE_MAJOR.x"
  curl -fsSL -o "$TMP/SHASUMS256.txt" "$DIST/SHASUMS256.txt"
  TARBALL=$(grep -oE "node-v[0-9.]+-linux-$ARCH\.tar\.xz\$" "$TMP/SHASUMS256.txt" | head -1)
  [ -n "$TARBALL" ] || die "no Node.js $NODE_MAJOR release for linux-$ARCH"
  curl -fsSL -o "$TMP/$TARBALL" "$DIST/$TARBALL"
  (cd "$TMP" && grep " $TARBALL\$" SHASUMS256.txt | sha256sum -c - >/dev/null) || die "Node.js checksum did not match"
  tar -xJf "$TMP/$TARBALL" -C /usr/local --strip-components=1
  rm -rf "$TMP"
fi
echo "Node.js $(node -v)"

say "2/6 DNS"
IP=$(curl -fsS -4 --max-time 15 https://api.ipify.org) || die "could not look up this server's public IP"
IP6=$(curl -fsS -6 --max-time 8 https://api64.ipify.org 2>/dev/null || true)
for h in "$APP_HOST" "$EDGE_HOST"; do
  got=$(dig +short A "$h" | tail -1)
  [ "$got" = "$IP" ] || die "$h points at '${got:-nothing}', not this server ($IP). Add an A record for $h → $IP, wait a few minutes, and run again."
  # An AAAA record must point here too, or visitors on IPv6 reach some other machine (or nothing).
  got6=$(dig +short AAAA "$h" | tail -1)
  if [ -n "$got6" ] && [ "$got6" != "$IP6" ]; then
    die "$h has an IPv6 (AAAA) record '$got6', but this server's IPv6 address is '${IP6:-none}'. Point the AAAA record here, or remove it."
  fi
done
echo "$APP_HOST and $EDGE_HOST point here ($IP${IP6:+, $IP6})."

say "3/6 The app"
id vi >/dev/null 2>&1 || useradd --system --home-dir "$DATA" --shell /usr/sbin/nologin vi
id octet-edge >/dev/null 2>&1 || useradd --system --no-create-home --shell /usr/sbin/nologin octet-edge
install -d -m 0750 -o vi -g vi "$DATA"
install -d -m 0750 -o root -g vi "$CONF"
# systemd reads EnvironmentFile as root; the app does not need filesystem access to edge credentials.
for f in "$CONF/app.env" "$CONF/edge.env"; do
  if [ -f "$f" ]; then chown root:root "$f" && chmod 0600 "$f"; fi
done
install -d -m 0750 -o root -g octet-edge "$EDGE_CONF" "$EDGE_CONF/tls"
# Private repositories over SSH: a read-only deploy key that never leaves this server.
if [[ "$REPO_URL" == git@* || "$REPO_URL" == ssh://* ]]; then
  if [ ! -f "$CONF/deploy_key" ]; then
    ssh-keygen -q -t ed25519 -N '' -C "verified-interviews@$APP_HOST" -f "$CONF/deploy_key"
    echo
    echo "Add this read-only deploy key to the repository (GitHub: Settings > Deploy keys > Add deploy key; leave"
    echo "'Allow write access' unticked):"
    echo
    cat "$CONF/deploy_key.pub"
    echo
    read -rp "Press Enter once it's added..." </dev/tty
  fi
  export GIT_SSH_COMMAND="ssh -i $CONF/deploy_key -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new"
fi
if [ ! -d "$CHECKOUT/.git" ]; then
  git clone --quiet --depth 1 --branch "$REPO_REF" "$REPO_URL" "$CHECKOUT" || die "could not download $REPO_URL ($REPO_REF)"
fi
git -C "$CHECKOUT" fetch --quiet --depth 1 origin "$REPO_REF" && git -C "$CHECKOUT" reset --quiet --hard FETCH_HEAD
APP=$CHECKOUT
[ -f "$APP/server.mjs" ] || die "no Verified Interviews app found in $REPO_URL" 
(cd "$APP" && $NPM_CI)
install -m 0755 "$APP/deploy/admin.sh" /usr/local/bin/verified-interviews

say "4/6 Octet's edge and collector ($EDGE_VERSION, checksum-verified)"
case "$(uname -m)" in x86_64) EDGE_BIN=octet-edge-linux-amd64 ;; aarch64) EDGE_BIN=octet-edge-linux-arm64 ;; esac
TMP=$(mktemp -d)
(cd "$TMP" && curl -fsSLO "$REL/$EDGE_BIN" && curl -fsSLO "$REL/SHA256SUMS" &&
  curl -fsSLO "$REL/octet-collector.js" && curl -fsSLO "$REL/octet-collector.js.sri" &&
  for asset in "$EDGE_BIN" octet-collector.js; do
    awk -v f="$asset" '($2 == f || $2 == "*" f) {print; n++} END {if (n != 1) exit 1}' SHA256SUMS | sha256sum -c - >/dev/null || exit 1
  done) || die "Octet release download failed"
install -m 0755 "$TMP/$EDGE_BIN" /usr/local/bin/octet-edge
echo "octet-edge $EDGE_VERSION sha256 $(sha256sum /usr/local/bin/octet-edge | cut -d' ' -f1)" | tee "$EDGE_CONF/VERSION"
install -d -m 0755 "$CONF/collector"
install -m 0644 "$TMP/octet-collector.js" "$TMP/octet-collector.js.sri" "$CONF/collector/"
rm -rf "$TMP"
# The edge's mTLS key: Octet signs a certificate for it ('verified-interviews octet csr'). It never leaves this server.
if [ ! -f "$EDGE_CONF/tls/client.key" ]; then
  openssl ecparam -name prime256v1 -genkey -noout -out "$EDGE_CONF/tls/client.key"
  chown root:octet-edge "$EDGE_CONF/tls/client.key" && chmod 0640 "$EDGE_CONF/tls/client.key"
fi

say "5/6 HTTPS (Caddy) and services"
cat >/etc/caddy/Caddyfile <<EOF
# Managed by verified-interviews setup.sh
$APP_HOST {
	encode gzip
	reverse_proxy 127.0.0.1:3001
}
# Caddy only fetches this name's certificate; Octet's edge serves it on :$EDGE_PORT itself (no proxy in front).
$EDGE_HOST {
	respond "Octet edge: https://$EDGE_HOST:$EDGE_PORT" 404
}
EOF
systemctl enable --now caddy >/dev/null 2>&1
systemctl reload caddy
# Copy the edge's certificate from Caddy (and again whenever Caddy renews it), then restart the edge if it changed.
cat >/usr/local/sbin/octet-edge-cert-sync <<EOF
#!/bin/sh
set -e
src=\$(ls -d /var/lib/caddy/.local/share/caddy/certificates/*/$EDGE_HOST 2>/dev/null | head -1)
[ -n "\$src" ] || exit 0
if ! cmp -s "\$src/$EDGE_HOST.crt" $EDGE_CONF/tls/fullchain.pem; then
  install -m 0640 -o root -g octet-edge "\$src/$EDGE_HOST.crt" $EDGE_CONF/tls/fullchain.pem
  install -m 0640 -o root -g octet-edge "\$src/$EDGE_HOST.key" $EDGE_CONF/tls/privkey.pem
  systemctl try-restart octet-edge || true
fi
EOF
chmod 0755 /usr/local/sbin/octet-edge-cert-sync
cat >/etc/systemd/system/octet-edge-cert-sync.service <<'EOF'
[Unit]
Description=Copy the edge's HTTPS certificate from Caddy
[Service]
Type=oneshot
ExecStart=/usr/local/sbin/octet-edge-cert-sync
EOF
cat >/etc/systemd/system/octet-edge-cert-sync.timer <<'EOF'
[Unit]
Description=Copy the edge's HTTPS certificate from Caddy, twice a day
[Timer]
OnBootSec=2min
OnUnitActiveSec=12h
[Install]
WantedBy=timers.target
EOF
cat >/etc/systemd/system/octet-edge.service <<EOF
[Unit]
Description=Octet edge
After=network-online.target
Wants=network-online.target
[Service]
User=octet-edge
Group=octet-edge
# Our file sets where the certificates are; Octet's file (loaded second) has the licence, origin, port and signing key.
EnvironmentFile=$EDGE_CONF/edge.config.env
EnvironmentFile=$CONF/edge.env
ExecStart=/usr/local/bin/octet-edge
Restart=on-failure
RestartSec=2
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
[Install]
WantedBy=multi-user.target
EOF
cat >/etc/systemd/system/verified-interviews.service <<EOF
[Unit]
Description=Verified Interviews
After=network-online.target
Wants=network-online.target
[Service]
User=vi
Group=vi
WorkingDirectory=$APP
# App settings and generated secrets first, then Octet's credentials (app.env), which win if a name appears in both.
EnvironmentFile=$CONF/app.config.env
EnvironmentFile=-$CONF/app.env
ExecStart=$(command -v node) server.mjs
Restart=on-failure
RestartSec=3
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=$DATA
PrivateTmp=true
[Install]
WantedBy=multi-user.target
EOF
# Keep the values a previous run saved. On a first install the file doesn't exist yet (sed fails), so they're made new.
SECRET=$(sed -n 's/^SESSION_SECRET=//p' "$CONF/app.config.env" 2>/dev/null || true)
USERKEY=$(sed -n 's/^LFA_USER_KEY=//p' "$CONF/app.config.env" 2>/dev/null || true)
(umask 027 && cat >"$CONF/app.config.env" <<EOF
# Contains the session signing secret and LFA user key. Keep private.
PORT=3001
HOSTED=1
PUBLIC_URL=https://$APP_HOST
OCTET_EDGE_URL=https://$EDGE_HOST:$EDGE_PORT
COLLECTOR_DIR=$CONF/collector
DATA_FILE=$DATA/data.json
GOOGLE_REDIRECT_URI=https://$APP_HOST/auth/google/callback
LFA_REDIRECT_URI=https://$APP_HOST/auth/lfa/callback
SESSION_SECRET=${SECRET:-$(openssl rand -hex 32)}
# Keys the candidate's stable LFA user id (an HMAC of their email). Never change it: phones are bound to those ids.
LFA_USER_KEY=${USERKEY:-$(openssl rand -hex 32)}
EOF
)
chown root:vi "$CONF/app.config.env" && chmod 0640 "$CONF/app.config.env"
(umask 027 && cat >"$EDGE_CONF/edge.config.env" <<EOF
# Written by setup.sh. Octet's settings (licence, origin, port, signing key) are in $CONF/edge.env.
EDGE_TLS_CERT_FILE=$EDGE_CONF/tls/fullchain.pem
EDGE_TLS_KEY_FILE=$EDGE_CONF/tls/privkey.pem
EDGE_CLIENT_CERT_FILE=$EDGE_CONF/tls/client.crt
EDGE_CLIENT_KEY_FILE=$EDGE_CONF/tls/client.key
EOF
)
chown root:octet-edge "$EDGE_CONF/edge.config.env" && chmod 0640 "$EDGE_CONF/edge.config.env"
cat >"$CONF/hosts" <<EOF
APP_HOST=$APP_HOST
EDGE_HOST=$EDGE_HOST
EDGE_PORT=$EDGE_PORT
REPO_URL=$REPO_URL
REPO_REF=$REPO_REF
AUTO_UPDATE=$AUTO_UPDATE
APP=$APP
EOF

# Auto-update: new commits on $REPO_REF go live by themselves. Checks the code compiles, restarts, and rolls back to
# the previous commit if the app doesn't come back up. Log: journalctl -u verified-interviews-update
cat >/usr/local/sbin/verified-interviews-update <<EOF
#!/bin/bash
set -uo pipefail
cd $CHECKOUT || exit 1
[ -f $CONF/deploy_key ] && export GIT_SSH_COMMAND="ssh -i $CONF/deploy_key -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new"
git fetch --quiet --depth 1 origin $REPO_REF || exit 1
new=\$(git rev-parse FETCH_HEAD); old=\$(git rev-parse HEAD)
[ "\$new" = "\$old" ] && exit 0
echo "updating \$old -> \$new"
rollback() { echo "rolling back: \$1"; git reset --quiet --hard "\$old"; (cd $APP && $NPM_CI); systemctl restart verified-interviews; exit 1; }
git reset --quiet --hard "\$new"
(cd $APP && $NPM_CI) || rollback "npm ci failed"
for f in $APP/server.mjs $APP/lib/*.mjs $APP/lib/*/*.mjs; do node --check "\$f" || rollback "\$f does not compile"; done
systemctl restart verified-interviews
for i in \$(seq 1 20); do curl -fsS -o /dev/null http://127.0.0.1:3001/signin && { echo "live: \$new"; exit 0; }; sleep 1; done
rollback "the app did not answer after the update"
EOF
chmod 0755 /usr/local/sbin/verified-interviews-update
cat >/etc/systemd/system/verified-interviews-update.service <<'EOF'
[Unit]
Description=Pick up new commits of Verified Interviews
[Service]
Type=oneshot
ExecStart=/usr/local/sbin/verified-interviews-update
EOF
cat >/etc/systemd/system/verified-interviews-update.timer <<'EOF'
[Unit]
Description=Check for new commits of Verified Interviews every 2 minutes
[Timer]
OnBootSec=3min
OnUnitActiveSec=2min
[Install]
WantedBy=timers.target
EOF
systemctl daemon-reload
systemctl enable --now octet-edge-cert-sync.timer >/dev/null 2>&1
if [ "$AUTO_UPDATE" = 1 ]; then systemctl enable --now verified-interviews-update.timer >/dev/null 2>&1; else systemctl disable --now verified-interviews-update.timer >/dev/null 2>&1 || true; fi

say "6/6 Waiting for HTTPS certificates (up to a minute)"
for _ in $(seq 1 30); do
  /usr/local/sbin/octet-edge-cert-sync
  [ -f "$EDGE_CONF/tls/fullchain.pem" ] && break
  sleep 2
done
[ -f "$EDGE_CONF/tls/fullchain.pem" ] || die "Caddy didn't get a certificate for $EDGE_HOST yet. Check ports 80/443 are open, then: journalctl -u caddy -n 50"
systemctl enable verified-interviews octet-edge >/dev/null 2>&1
has() { grep -qs "^$2=." "$1"; }
if has "$CONF/app.env" OCTET_READ_TOKEN; then systemctl restart verified-interviews; fi
if has "$CONF/edge.env" LICENSE && has "$CONF/edge.env" EDGE_SIGNING_KEY && [ -f "$EDGE_CONF/tls/client.crt" ]; then
  systemctl restart octet-edge
fi
say "Installed: https://$APP_HOST"
verified-interviews status || true
echo
echo "Next, if not done yet: sudo verified-interviews octet   (the edge's certificate and signing key, with Octet)"
