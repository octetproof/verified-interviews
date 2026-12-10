#!/usr/bin/env bash
# The server's helper, installed as /usr/local/bin/verified-interviews by setup.sh.
#
#   sudo verified-interviews status                 services up? Octet accepts the edge? what's missing?
#   sudo verified-interviews octet                  the edge's certificate and signing key, step by step (with Octet)
#   sudo verified-interviews octet csr [LICENCE_ID] 1. make the certificate request to send to Octet
#   sudo verified-interviews octet cert [FILE]      2. install the certificate Octet sends back (paste it, or a file)
#   sudo verified-interviews octet key              3. make the signing key, start the edge, print kid + public key
#   sudo verified-interviews octet prove CHALLENGE  4. answer Octet's challenge (paste the challenge or the command)
#   sudo verified-interviews octet check            the licence check: does Octet accept this edge?
#   sudo verified-interviews restart | logs | deploys | update
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "run as root (sudo)"; exit 1; }
CONF=/etc/verified-interviews
EDGE_CONF=/etc/octet-edge
# shellcheck source=/dev/null
. "$CONF/hosts"
say() { printf '\n\033[1m%s\033[0m\n' "$*"; }
die() { printf '\n\033[31m%s\033[0m\n' "$*" >&2; exit 1; }
has() { grep -qs "^$2=." "$1"; }
val() { sed -n "s/^$2=//p" "$1" 2>/dev/null | tail -1; }
edge_accepts() { curl -sS --max-time 20 -X POST "https://$EDGE_HOST:$EDGE_PORT/v1/signals" -H 'content-type: application/json' -d '{}' 2>/dev/null | grep -q unsealed_bundle; }
ok() { printf '  \033[32m✓\033[0m %s\n' "$*"; }
no() { printf '  \033[31m✕\033[0m %s\n' "$*"; }

status() {
  say "Services"
  for s in caddy octet-edge verified-interviews; do
    if systemctl is-active --quiet "$s"; then ok "$s running"; else no "$s not running"; fi
  done
  say "Octet's settings ($CONF/edge.env, $CONF/app.env)"
  for k in OCTET_URL LICENSE ALLOWED_ORIGIN PORT EDGE_SIGNING_KEY; do has "$CONF/edge.env" "$k" && ok "edge.env $k" || no "edge.env $k missing"; done
  for k in OCTET_READ_TOKEN LFA_ISSUER LFA_CLIENT_ID LFA_CLIENT_SECRET GOOGLE_CLIENT_ID GOOGLE_CLIENT_SECRET; do
    has "$CONF/app.env" "$k" && ok "app.env $k" || no "app.env $k missing"
  done
  [ "$(val "$CONF/edge.env" PORT)" = "$EDGE_PORT" ] || no "edge.env PORT should be $EDGE_PORT"
  [ "$(val "$CONF/edge.env" ALLOWED_ORIGIN)" = "https://$APP_HOST" ] || no "edge.env ALLOWED_ORIGIN should be https://$APP_HOST"
  say "Edge"
  [ -f "$EDGE_CONF/tls/client.crt" ] && ok "client certificate installed" || no "client certificate not installed yet (octet csr, then octet cert)"
  [ -f "$EDGE_CONF/tls/fullchain.pem" ] && ok "HTTPS certificate for $EDGE_HOST" || no "no HTTPS certificate for $EDGE_HOST yet"
  if edge_accepts; then ok "Octet accepts the edge (licence, certificate and signing key)"; else no "Octet doesn't accept the edge yet"; fi
  [ -f "$EDGE_CONF/VERSION" ] && echo "  $(cat "$EDGE_CONF/VERSION")"
  say "App"
  curl -fsS -o /dev/null --max-time 10 "https://$APP_HOST/signin" && ok "https://$APP_HOST answers" || no "https://$APP_HOST doesn't answer"
}

octet_csr() {
  local id="${1:-}"
  [ -n "$id" ] || read -rp "Licence ID (the lowercase UUID Octet gave you): " id
  [[ "$id" =~ ^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$ ]] || die "that isn't a licence ID (a lowercase UUID)"
  echo "$id" >"$EDGE_CONF/licence-id"
  openssl req -new -key "$EDGE_CONF/tls/client.key" -subj "/CN=$id" -out "$EDGE_CONF/tls/client.csr"
  say "Send this certificate request (client.csr) to Octet. The private key stays on this server."
  cat "$EDGE_CONF/tls/client.csr"
  echo
  echo "Saved as $EDGE_CONF/tls/client.csr. When Octet sends the certificate back: sudo verified-interviews octet cert"
}

octet_cert() {
  local pem id
  id=$(cat "$EDGE_CONF/licence-id" 2>/dev/null || true)
  if [ -n "${1:-}" ]; then
    pem=$(cat "$1")
  else
    echo "Paste the certificate Octet sent (from -----BEGIN CERTIFICATE----- to -----END CERTIFICATE-----):"
    pem=""
    while IFS= read -r line; do
      pem+="$line"$'\n'
      [[ "$line" == "-----END CERTIFICATE-----" ]] && break
    done
  fi
  printf '%s' "$pem" | openssl x509 -noout >/dev/null 2>&1 || die "that isn't a certificate"
  [ -z "$id" ] || printf '%s' "$pem" | openssl x509 -noout -subject | grep -q "$id" || die "that certificate isn't for licence $id"
  # It must match this server's key.
  [ "$(printf '%s' "$pem" | openssl x509 -noout -pubkey | openssl sha256)" = "$(openssl pkey -in "$EDGE_CONF/tls/client.key" -pubout | openssl sha256)" ] ||
    die "that certificate wasn't issued for this server's key (was the request made here?)"
  printf '%s' "$pem" >"$EDGE_CONF/tls/client.crt"
  chown root:octet-edge "$EDGE_CONF/tls/client.crt" && chmod 0644 "$EDGE_CONF/tls/client.crt"
  ok "certificate installed, valid until $(printf '%s' "$pem" | openssl x509 -noout -enddate | cut -d= -f2)"
  echo "Next: sudo verified-interviews octet key"
}

octet_key() {
  [ -f "$CONF/edge.env" ] || die "$CONF/edge.env doesn't exist yet: Octet puts the licence settings there first."
  [ -f "$EDGE_CONF/tls/client.crt" ] || die "install the client certificate first: sudo verified-interviews octet cert"
  if ! has "$CONF/edge.env" EDGE_SIGNING_KEY; then
    echo "EDGE_SIGNING_KEY=$(openssl rand -base64 32)" >>"$CONF/edge.env"
    ok "signing key created in $CONF/edge.env (it never leaves this server)"
  fi
  systemctl enable octet-edge >/dev/null 2>&1
  systemctl restart octet-edge
  sleep 3
  local line
  line=$(journalctl -u octet-edge --since "-2min" --no-pager | grep "S2 signing on" | tail -1 || true)
  [ -n "$line" ] || die "the edge didn't start; see: journalctl -u octet-edge -n 30"
  say "Send Octet this line (the kid and public key; the public key isn't secret):"
  echo "${line#*\[octet-edge\] }"
  echo
  echo "Octet registers it and sends a challenge (valid 30 minutes). Then: sudo verified-interviews octet prove <challenge>"
}

octet_prove() {
  local input="$*" challenge
  [ -n "$input" ] || read -rp "Challenge (or the whole 'octet-edge prove-key --challenge ...' command): " input
  challenge=$(sed -nE 's/.*--challenge[ =]+([^ ]+).*/\1/p' <<<"$input")
  [ -n "$challenge" ] || challenge=$(tr -d '[:space:]' <<<"$input")
  [ -n "$challenge" ] || die "no challenge given"
  local key
  key=$(val "$CONF/edge.env" EDGE_SIGNING_KEY)
  [ -n "$key" ] || die "no signing key yet: sudo verified-interviews octet key"
  say "Send Octet the line below:"
  EDGE_SIGNING_KEY="$key" /usr/local/bin/octet-edge prove-key --challenge "$challenge"
  echo
  echo "Once Octet confirms the key is registered: sudo verified-interviews octet check"
}

octet_check() {
  if edge_accepts; then
    ok "Octet accepts this edge (licence, certificate and signing key all OK)"
    systemctl restart verified-interviews 2>/dev/null || true
  else
    no "Octet doesn't accept the edge yet. Its answer:"
    curl -sS --max-time 20 -X POST "https://$EDGE_HOST:$EDGE_PORT/v1/signals" -H 'content-type: application/json' -d '{}' || true
    echo
    echo "Log: journalctl -u octet-edge -n 30"
    exit 1
  fi
}

case "${1:-}" in
  status) status ;;
  octet)
    case "${2:-}" in
      csr) octet_csr "${3:-}" ;;
      cert) octet_cert "${3:-}" ;;
      key) octet_key ;;
      prove) shift 2; octet_prove "$@" ;;
      check) octet_check ;;
      *)
        cat <<EOF
Connecting this server's edge to Octet (with your contact at Octet). Each step prints what to send:
  1. sudo verified-interviews octet csr <licence ID>   send Octet the certificate request
  2. sudo verified-interviews octet cert               install the certificate Octet sends back
  3. sudo verified-interviews octet key                send Octet the kid and public key (ping them first:
                                                       their challenge lasts 30 minutes)
  4. sudo verified-interviews octet prove <challenge>  send Octet the line it prints
  5. sudo verified-interviews octet check              done when it says Octet accepts the edge
EOF
        ;;
    esac
    ;;
  restart) systemctl restart octet-edge verified-interviews && ok "restarted" ;;
  logs) journalctl -f -u verified-interviews -u octet-edge ;;
  deploys) journalctl -u verified-interviews-update --no-pager -n 40 ;;
  update)
    # Pull the latest code, then re-run the full setup from it (picks up changes to the setup itself).
    /usr/local/sbin/verified-interviews-update
    REPO_URL="$REPO_URL" REPO_REF="$REPO_REF" AUTO_UPDATE="${AUTO_UPDATE:-$(systemctl is-enabled --quiet verified-interviews-update.timer && echo 1 || echo 0)}" bash "$APP/deploy/setup.sh" "$APP_HOST"
    ;;
  *) sed -n '3,11p' "$0" | sed 's/^# \{0,1\}//'; exit 1 ;;
esac
