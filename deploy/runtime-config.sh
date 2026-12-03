#!/bin/sh
# Per-environment public config at container start — two jobs:
#   1. sed the baked __RUNTIME_*__ placeholders in the built JS (string values);
#   2. write /runtime-config.js (window.__SPHERE_RUNTIME_CONFIG__) for values
#      that must gate feature branches at runtime (the subscription flags).
#
# Why this exists: Vite *inlines* `import.meta.env.VITE_*` into the static
# bundle at `vite build`, so a normal build is environment-locked — a runtime
# env (ECS task def, `docker -e`) cannot change an already-built bundle. To get
# ONE image we can promote staging -> prod, the Docker build bakes unique
# sentinel placeholders (the Dockerfile ARG defaults, e.g.
# `__RUNTIME_SPHERE_API_URL__`) instead of real values, and this script rewrites
# them to the real per-environment values when the container starts.
#
# This mirrors the sphere-dev-portal convention (entrypoint sed's env vars into
# the built JS). Vite's content-hashed filenames stay identical across env-var
# changes, so a CDN/CloudFront cache in front of this MUST be invalidated after
# changing any of these values.
#
# Runtime contract — set these on the ECS task definition / `docker -e`:
#   SPHERE_API_URL         sphere-api base: marketplace, ratings and metrics,
#                          auth and installed apps, announcements, maintenance
#                          status, page-view telemetry (off when empty)
#   WALLET_API_URL         legacy single-network form, still honoured: it means
#                          the testnet2 backend (the one network the app ran
#                          when it was introduced) and seeds
#                          WALLET_API_URL_TESTNET2 below
#   WALLET_API_URL_TESTNET2  wallet-api backend for testnet2
#   WALLET_API_URL_MAINNET   wallet-api backend for mainnet; EMPTY/UNSET means
#                          this deployment does not offer mainnet at all (the
#                          Settings → Network row stays unselectable). One URL
#                          cannot serve two networks: the SDK client is bound to
#                          the active network and its sign-in is refused by a
#                          backend configured for another one.
#                          The CSP connect-src below does not read these two
#                          vars: it reads only the legacy WALLET_API_URL, as its
#                          http(s) origin and not as wss. So a testnet2 origin
#                          is covered only when set through WALLET_API_URL, and
#                          a mainnet origin never is. Before the policy is
#                          enforced, both must join it as https and as wss (the
#                          SDK's wake socket rides the same base URL).
#   MAINNET_ROLLOUT_ENABLED  deliberate mainnet switch (EXACTLY 'true'); off
#                          keeps mainnet unselectable even when everything else
#                          is configured. Mainnet is offered only when ALL of
#                          these hold: WALLET_API_URL_MAINNET is set,
#                          MAINNET_ROLLOUT_ENABLED is exactly 'true', and
#                          SUBSCRIPTION_ENABLED is exactly 'true' (a real-value
#                          network refuses the shared aggregator key).
#                          DEFAULT_NETWORK=mainnet passes the #351
#                          start-network check whenever WALLET_API_URL_MAINNET
#                          is set. If the rollout switch or
#                          SUBSCRIPTION_ENABLED is not exactly 'true',
#                          fresh wallets silently start on testnet2 instead, and
#                          on a dead wallet if testnet2 has no URL either. The
#                          "wallet-api networks offered" log line does not check
#                          SUBSCRIPTION_ENABLED, so it can list mainnet while the
#                          app keeps it unselectable.
#   DEFAULT_NETWORK        which network a wallet with no stored choice starts
#                          on (testnet2 | mainnet; default testnet2). ⚠️ Changing
#                          it on a LIVE deployment moves every user who never
#                          chose a network — they would open an empty balance on
#                          another network. To take existing users to mainnet,
#                          ship the in-app invitation instead.
#   REQUIRE_WALLET_API     #351 fail-closed custody flag ('' / false / 0 = off)
#   DEV_PORTAL_URL         developer-portal link target
#   BRIDGE_RETURN_SERVICE_URL_SEPOLIA_USDC
#                          bridge return service for the Sepolia USDC deployment.
#                          It checks burns against the testnet2 trust base, and the
#                          asset is offered on test networks only, so a mainnet
#                          session never reaches it. EMPTY/UNSET = the asset is
#                          offered for bridging in only. Its origin joins the CSP
#                          connect-src below.
#   BRIDGE_RETURN_FEE_RECIPIENT_SEPOLIA_USDC
#                          the one Ethereum account a Sepolia USDC return fee may
#                          be paid to; it must match that service's
#                          BRIDGE_RETURN_FEE_RECIPIENT. The wallet refuses, before
#                          burning, a service that asks for a fee to any other
#                          account. EMPTY/UNSET = the account the service names
#                          is paid.
#   WALLETCONNECT_PROJECT_ID
#                          Reown (WalletConnect) project ID: the bridge offers
#                          wallet apps on a phone, by QR code or by a link to the
#                          app. Not a secret; the project's allowlist names the
#                          origins that may use it, so this deployment's origin
#                          must be on it. EMPTY/UNSET = WalletConnect is not
#                          offered. When set, its relay, wallet list, analytics
#                          and font origins join the CSP below.
#   AGGREGATOR_API_KEY     shared aggregator API key for test networks
#                          (non-secret on testnet2). REQUIRED only when
#                          SUBSCRIPTION_ENABLED != 'true'. With subscriptions on
#                          the app never uses it (per-wallet keys), but any value
#                          set is still substituted into the JS every visitor
#                          downloads, so leave it unset there and never put a
#                          secret in it.
#   SUBSCRIPTION_ENABLED   per-wallet SGW subscription keys — the app checks
#                          for EXACTLY 'true'; anything else leaves it off
#   PAID_PLANS_ENABLED_TESTNET / _MAINNET
#                          sell paid plans on that kind of network (EXACTLY
#                          'true'). Which network answers to which is an
#                          allowlist in the app, so a future testnet needs no
#                          new variable here.
#                            staging:    _TESTNET=true   _MAINNET=true
#                            production: _TESTNET=false  _MAINNET=true
#   PAID_PLANS_ENABLED     legacy, deployment-wide. Still honoured for MAINNET
#                          when _MAINNET is unset, so the build can ship before
#                          the env is renamed. Never covers test networks.
#   SEO_NOINDEX            keep this deployment out of search results (EXACTLY
#                          'true'): staging, which serves the same pages as
#                          production. Writes a Disallow-all robots.txt over the
#                          baked one, sends X-Robots-Tag: noindex on every
#                          response, and every route says noindex in the app.
#                          UNSET on production (docs/SEO.md).
#
# The SGW base URL is NOT part of this contract: the SGW is the aggregator
# gateway, so the app derives it from the SDK's per-network config (see
# src/config/subscription.ts) — all SGW endpoints serve CORS for direct
# browser calls (unicitynetwork/aggregator-subscription#57).
# (VITE_SUBSCRIPTION_MOCK is intentionally NOT part of this contract either —
# mock mode is dev-only and stays a build-time constant.)
#
# CSP-only inputs: AGGREGATOR_URL, SUBSCRIPTION_API_URL and TRUSTBASE_URL add
# their origins to connect-src and do nothing else in a Docker image (it has no
# ARG or placeholder for their VITE_ forms). SPHERE_CSP_HEADER_NAME (default
# Content-Security-Policy-Report-Only) sets the CSP header name. SPHERE_WEBROOT
# (default /usr/share/nginx/html) and SPHERE_HEADERS_CONF (default
# /etc/nginx/sphere-security-headers.conf) override the web root and the
# generated headers file.
#
# The per-network wallet-api URLs, DEFAULT_NETWORK, MAINNET_ROLLOUT_ENABLED,
# REQUIRE_WALLET_API and the bridge return-service URL ride the
# window.__SPHERE_RUNTIME_CONFIG__ global, NOT the sed placeholders, and have no
# Dockerfile ARG on purpose: they decide whether a network (or bridge-out) is
# OFFERED, and a branch condition folds against a baked placeholder at build
# time. That fold goes the dangerous way — `Boolean('__RUNTIME_…__')`
# is TRUE — and it erases the placeholder that the docker-validate guard greps
# for, so nothing catches it. REQUIRE_WALLET_API was exactly that bug: as a
# placeholder it folded to a hardcoded `true`, so the flag was inert and this
# script's fail-closed check and the bundle disagreed about it. See
# src/config/runtimeConfig.ts. The bridge fee recipient rides the same global:
# it decides whether a burn is refused.
#
# Runs as a stock-nginx `/docker-entrypoint.d/` hook (POSIX sh, BusyBox-safe)
# and is also invoked from deploy/entrypoint.sh in the SSL image.
set -eu

WEBROOT="${SPHERE_WEBROOT:-/usr/share/nginx/html}"
log() { echo "sphere-runtime-config: $*" >&2; }

# ── Legacy single-URL compat ─────────────────────────────────────────────────
# Existing task definitions set only WALLET_API_URL, which meant "the backend
# for the network this build runs" — i.e. the build default, testnet2. Seed the
# per-network var from it so those deployments keep working untouched. Done
# HERE, in the shell, deliberately: the same defaulting written in JS would be
# an env term the bundler can fold (see src/config/walletApiNetworks.ts).
: "${WALLET_API_URL_TESTNET2:=${WALLET_API_URL-}}"

# ── Fail-closed (#351) ───────────────────────────────────────────────────────
# A bundle that DECLARES wallet-api custody (REQUIRE_WALLET_API truthy) but has
# no backend URL must not boot. When #351 was filed (the 2026-06-12 incident)
# the danger was a SILENT swap to the legacy local-custody bundle — a changed
# custody model, not a degraded feature. That fallback is gone (see the
# unconditional check below), so today this check only makes the same failure
# loud and early, at the start network, before a browser reaches Sphere.init.
# Truthiness matches src/config/walletApi.ts exactly: only '', 'false', '0'
# count as off.
case "${REQUIRE_WALLET_API-}" in
  '' | false | 0) require_wallet_api=0 ;;
  *)              require_wallet_api=1 ;;
esac
# The START network must be serveable, or every fresh visitor lands on a
# network this deployment cannot run. Which network that is is a deployment
# choice (DEFAULT_NETWORK), so the check follows it rather than assuming
# testnet2 — assuming it made a mainnet-only deployment impossible to start.
start_network="${DEFAULT_NETWORK:-testnet2}"
case "$start_network" in
  testnet2) start_url="${WALLET_API_URL_TESTNET2-}" ;;
  mainnet)  start_url="${WALLET_API_URL_MAINNET-}" ;;
  *)
    log "ERROR: DEFAULT_NETWORK='$start_network' is not a network this app offers"
    log "       (testnet2, mainnet) — refusing to start."
    exit 1 ;;
esac
if [ "$require_wallet_api" = 1 ] && [ -z "$start_url" ]; then
  log "ERROR: REQUIRE_WALLET_API is set but there is no wallet-api URL for the start"
  log "       network '$start_network' — refusing to start (#351: every fresh visitor"
  log "       would land on a network this deployment cannot compose money for)."
  exit 1
fi
# A network is only OFFERED when it has a URL, so mainnet cannot be selected
# without one — no fail-closed check is needed for it. Rollout on with no
# mainnet URL is a misconfiguration: refuse to start when REQUIRE_WALLET_API is
# truthy. (Otherwise the container starts and the offered-networks line simply
# omits mainnet.)
# Whitespace is a MISSING value, not a configured one. `-z` accepts ' ', which
# then reaches `new URL(' ', origin)` in the browser and resolves to the wallet's
# own origin — a network launched with its custody backend pointing at the app.
# Squeeze every wallet-api URL, and the bridge return-service URL for the same
# reason, before any check reads it. The bridge fee recipient and the WalletConnect
# project ID are squeezed too, so a blank one is announced below as unset, which is
# how the wallet reads it.
for _k in WALLET_API_URL WALLET_API_URL_TESTNET2 WALLET_API_URL_MAINNET BRIDGE_RETURN_SERVICE_URL_SEPOLIA_USDC \
          BRIDGE_RETURN_FEE_RECIPIENT_SEPOLIA_USDC WALLETCONNECT_PROJECT_ID; do
  eval "_v=\${$_k-}"
  # shellcheck disable=SC2086
  _v=$(printf '%s' "$_v" | tr -d '[:space:]')
  eval "$_k=\$_v"
done

if [ "${MAINNET_ROLLOUT_ENABLED-}" = "true" ] && [ -z "${WALLET_API_URL_MAINNET-}" ] && [ "$require_wallet_api" = 1 ]; then
  log "ERROR: MAINNET_ROLLOUT_ENABLED=true but WALLET_API_URL_MAINNET is empty —"
  log "       refusing to start (mainnet would stay unselectable and the rollout"
  log "       would silently do nothing)."
  exit 1
fi
# No wallet-api URL for ANY network is NOT a legacy deployment — it is a dead
# container. There is no local-custody fallback left to compose: sphere-sdk
# 0.15.0's Sphere.init calls resolvePaymentsV2Composition() before anything else
# and throws INVALID_CONFIG ("Sphere requires a wallet-api composition for
# money") without a `walletApi` config, and the Nostr asset rail that used to
# back local custody (event kinds 31113/31115/31116) no longer exists in the
# SDK at all. So this container would pass every start-up check and then die in
# every browser, on every network, whatever REQUIRE_WALLET_API says — which is
# why this is unconditional and the #351 check above is not: that flag now only
# decides whether the failure surfaces earlier, at provider composition.
# Gate on all of them being empty: a deployment that sets only the per-network
# vars is correctly configured and must not be failed. (The old text here was a
# WARNING and also claimed the app would target its own origin — that part was
# accurate while getWalletApiBaseUrl's unset-branch was compile-eliminated
# against the placeholder; per-network resolution goes through a function call
# now, so the branch survives and returns null. Null is the INVALID_CONFIG
# above, not a fallback.)
if [ -z "${WALLET_API_URL_TESTNET2-}" ] && [ -z "${WALLET_API_URL_MAINNET-}" ]; then
  log "ERROR: no wallet-api URL for any network — refusing to start. The SDK has"
  log "       no local-custody fallback: Sphere.init throws INVALID_CONFIG without"
  log "       a wallet-api composition, so this image would boot and then fail in"
  log "       every browser. Set WALLET_API_URL_TESTNET2 (or the legacy"
  log "       WALLET_API_URL) and/or WALLET_API_URL_MAINNET."
  exit 1
fi

# ── Subscription flag sanity ─────────────────────────────────────────────────
# The app enables these flags only on EXACTLY 'true' (src/config/subscription.ts),
# so catch near-miss spellings ('TRUE', '1', 'yes') an operator would expect
# to work — for BOTH flags; PAID_PLANS_ENABLED's flip is the one-shot mainnet
# switch where a silent no-op costs the most.
for flag in SUBSCRIPTION_ENABLED PAID_PLANS_ENABLED PAID_PLANS_ENABLED_TESTNET PAID_PLANS_ENABLED_MAINNET MAINNET_ROLLOUT_ENABLED SEO_NOINDEX; do
  eval "fv=\${$flag-}"
  case "$fv" in
    '' | true | false | 0) ;;
    *) log "WARNING: $flag='$fv' does NOT enable it — the app checks for exactly 'true'" ;;
  esac
done

# ── AGGREGATOR_API_KEY requirement (conditional on subscriptions) ─────────────
# The two oracle-key modes are mutually exclusive (src/sdk/oracleKey.ts):
#   Subscriptions ON  → the per-wallet SGW key is the oracle credential and the
#                       static AGGREGATOR_API_KEY is IGNORED (not required).
#   Subscriptions OFF → AGGREGATOR_API_KEY is the ONLY oracle credential, so it
#                       is REQUIRED — without it the app has no key to sign L3
#                       state transitions; fail closed rather than ship a wallet
#                       that can't send.
# Either way, a key set here is substituted into the bundle: the `add` below runs
# whatever SUBSCRIPTION_ENABLED says.
if [ "${SUBSCRIPTION_ENABLED-}" = "true" ]; then
  [ -n "${AGGREGATOR_API_KEY-}" ] && \
    log "NOTE: AGGREGATOR_API_KEY is set but ignored — SUBSCRIPTION_ENABLED=true uses per-wallet keys."
elif [ -z "${AGGREGATOR_API_KEY-}" ]; then
  log "ERROR: AGGREGATOR_API_KEY is empty and SUBSCRIPTION_ENABLED is not 'true' —"
  log "       refusing to start (the app would have no aggregator key to send with)."
  exit 1
fi

# ── Build the substitution program ───────────────────────────────────────────
# Escape the replacement for a sed `s|...|...|` command: backslash, the `|`
# delimiter, and `&` (whole-match backreference) are the only specials.
sed_escape() { printf '%s' "$1" | sed -e 's/[\\&|]/\\&/g'; }

SED_SCRIPT="$(mktemp)"
trap 'rm -f "$SED_SCRIPT"' EXIT
add() { printf 's|%s|%s|g\n' "$1" "$(sed_escape "$2")" >> "$SED_SCRIPT"; }

add __RUNTIME_SPHERE_API_URL__     "${SPHERE_API_URL-}"
add __RUNTIME_WALLET_API_URL__     "${WALLET_API_URL-}"
add __RUNTIME_DEV_PORTAL_URL__     "${DEV_PORTAL_URL-}"
add __RUNTIME_AGGREGATOR_API_KEY__ "${AGGREGATOR_API_KEY-}"

# ── Runtime config global (window.__SPHERE_RUNTIME_CONFIG__) ────────────────
# The subscription flags do NOT ride the sed mechanism above: Rollup
# statically evaluates branch conditions against baked literals at build time
# and prunes every `if (FLAG)` in the app, so a substituted placeholder can
# never turn a feature ON (see src/config/subscription.ts). Instead they are
# served as a tiny classic script the app loads before the bundle
# (src/index.html), rewritten here from the container env on every start.
# Empty values fall back to the build-time VITE_* env, except
# BRIDGE_RETURN_SERVICE_URL_SEPOLIA_USDC, BRIDGE_RETURN_FEE_RECIPIENT_SEPOLIA_USDC
# and WALLETCONNECT_PROJECT_ID, where an empty container value means "not
# configured here" (src/config/runtimeConfig.ts).
# LF *and* CR are rejected: both are JS LineTerminators, and a raw one inside
# the generated string literal would SyntaxError the whole file — the global
# would never be assigned and every value here would silently fall back (a
# trailing \r from a CRLF .env paste is exactly how that happens).
nl='
'
cr=$(printf '\r')
for v in SUBSCRIPTION_ENABLED PAID_PLANS_ENABLED PAID_PLANS_ENABLED_TESTNET PAID_PLANS_ENABLED_MAINNET MAINNET_ROLLOUT_ENABLED \
         WALLET_API_URL_TESTNET2 WALLET_API_URL_MAINNET \
         REQUIRE_WALLET_API DEFAULT_NETWORK BRIDGE_RETURN_SERVICE_URL_SEPOLIA_USDC \
         BRIDGE_RETURN_FEE_RECIPIENT_SEPOLIA_USDC WALLETCONNECT_PROJECT_ID SEO_NOINDEX; do
  eval "val=\${$v-}"
  case "$val" in
    *"$nl"* | *"$cr"*)
      log "ERROR: \$$v contains a line break (CR or LF) — refusing to write runtime-config.js."
      exit 1 ;;
  esac
done
json_escape() { printf '%s' "$1" | sed -e 's/[\\"]/\\&/g'; }
cat > "$WEBROOT/runtime-config.js" <<EOF
// Generated at container start by sphere-runtime-config — do not edit.
// Empty values fall back to the build-time VITE_* env, except the bridge and WalletConnect keys, where empty means "not configured here" (src/config/runtimeConfig.ts).
window.__SPHERE_RUNTIME_CONFIG__ = {
  "SUBSCRIPTION_ENABLED": "$(json_escape "${SUBSCRIPTION_ENABLED-}")",
  "PAID_PLANS_ENABLED": "$(json_escape "${PAID_PLANS_ENABLED-}")",
  "PAID_PLANS_ENABLED_TESTNET": "$(json_escape "${PAID_PLANS_ENABLED_TESTNET-}")",
  "PAID_PLANS_ENABLED_MAINNET": "$(json_escape "${PAID_PLANS_ENABLED_MAINNET-}")",
  "MAINNET_ROLLOUT_ENABLED": "$(json_escape "${MAINNET_ROLLOUT_ENABLED-}")",
  "WALLET_API_URL_TESTNET2": "$(json_escape "${WALLET_API_URL_TESTNET2-}")",
  "WALLET_API_URL_MAINNET": "$(json_escape "${WALLET_API_URL_MAINNET-}")",
  "REQUIRE_WALLET_API": "$(json_escape "${REQUIRE_WALLET_API-}")",
  "DEFAULT_NETWORK": "$(json_escape "${DEFAULT_NETWORK-}")",
  "BRIDGE_RETURN_SERVICE_URL_SEPOLIA_USDC": "$(json_escape "${BRIDGE_RETURN_SERVICE_URL_SEPOLIA_USDC-}")",
  "BRIDGE_RETURN_FEE_RECIPIENT_SEPOLIA_USDC": "$(json_escape "${BRIDGE_RETURN_FEE_RECIPIENT_SEPOLIA_USDC-}")",
  "WALLETCONNECT_PROJECT_ID": "$(json_escape "${WALLETCONNECT_PROJECT_ID-}")",
  "SEO_NOINDEX": "$(json_escape "${SEO_NOINDEX-}")"
};
EOF
log "wrote $WEBROOT/runtime-config.js"

# ── Search indexing (SEO_NOINDEX) ────────────────────────────────────────────
# The baked robots.txt (public/robots.txt) is production's: crawl allowed, with a
# sitemap. Staging serves the same pages from the same image, so it opts out here:
# a Disallow-all robots.txt now, and an X-Robots-Tag header in the security headers
# below. The app reads the same key from runtime-config.js and marks every route
# noindex (src/config/seo.ts). Exactly 'true', like every flag in this file.
if [ "${SEO_NOINDEX-}" = true ]; then
  seo_noindex=1
  cat > "$WEBROOT/robots.txt" <<'ROBOTS_EOF'
# Generated at container start by sphere-runtime-config (SEO_NOINDEX=true).
# This deployment is not for search engines. Production: https://sphere.unicity.network
User-agent: *
Disallow: /
ROBOTS_EOF
  log "SEO_NOINDEX: wrote a Disallow-all robots.txt; X-Robots-Tag noindex follows"
else
  seo_noindex=0
  log "search indexing allowed (SEO_NOINDEX is not 'true'): serving the baked robots.txt"
fi

# ── Announce the capability set ──────────────────────────────────────────────
# Offering fewer networks is legitimate (a testnet deployment need not serve
# mainnet), so ONE missing URL is not an error — all of them missing is, and is
# refused above. Silence is the worst outcome either way: "why is mainnet greyed
# out" is otherwise unanswerable from the container. Say out loud which networks
# this container can actually offer.
#
# NOTE: an empty list here still means a dead wallet even though the refusal
# above passed — e.g. only WALLET_API_URL_MAINNET set with the rollout switch
# off. The refusal deliberately does not cover that (it would entangle the
# rollout switch); this line is the operator's signal, and the mainnet smoke
# checklist in docs/DEVOPS-MAINNET.md checks it explicitly.
offered=""
[ -n "${WALLET_API_URL_TESTNET2-}" ] && offered="$offered testnet2"
if [ -n "${WALLET_API_URL_MAINNET-}" ]; then
  if [ "${MAINNET_ROLLOUT_ENABLED-}" = "true" ]; then
    offered="$offered mainnet"
  else
    log "NOTE: WALLET_API_URL_MAINNET is set but MAINNET_ROLLOUT_ENABLED is not 'true' — mainnet stays unselectable."
  fi
fi
[ -z "$offered" ] && offered=" (none — this container cannot run a wallet on any network)"
log "wallet-api networks offered:$offered"
if [ -n "${BRIDGE_RETURN_SERVICE_URL_SEPOLIA_USDC-}" ]; then
  log "bridge return service (Sepolia USDC): $BRIDGE_RETURN_SERVICE_URL_SEPOLIA_USDC"
  if [ -n "${BRIDGE_RETURN_FEE_RECIPIENT_SEPOLIA_USDC-}" ]; then
    log "bridge return fee recipient (Sepolia USDC): $BRIDGE_RETURN_FEE_RECIPIENT_SEPOLIA_USDC"
  else
    log "NOTE: BRIDGE_RETURN_FEE_RECIPIENT_SEPOLIA_USDC is unset — a Sepolia USDC return fee is paid to the account the service names."
  fi
else
  log "NOTE: BRIDGE_RETURN_SERVICE_URL_SEPOLIA_USDC is unset — Sepolia USDC is offered for bridging in only."
fi
if [ -n "${WALLETCONNECT_PROJECT_ID-}" ]; then
  log "WalletConnect project: $WALLETCONNECT_PROJECT_ID (this origin must be on its allowlist)"
else
  log "NOTE: WALLETCONNECT_PROJECT_ID is unset — the bridge offers browser wallets only, no wallet apps on a phone."
fi

# Visibility: warn (don't fail) when a public var is unset — it substitutes to
# an empty string, which is almost always an operator mistake worth seeing.
# (AGGREGATOR_API_KEY is handled by the conditional requirement above, not here.)
for v in SPHERE_API_URL DEV_PORTAL_URL; do
  eval "val=\${$v-}"
  [ -z "$val" ] && log "WARNING: \$$v is unset; substituting empty string"
done

# ── Apply over the built JS (one sed program, all files) ─────────────────────
# `-exec ... \;` (not `+`) for portability across BusyBox (alpine image) and
# GNU (SSL image) find. A handful of hashed JS files — per-file cost is nil.
find "$WEBROOT" -type f -name '*.js' -exec sed -i -f "$SED_SCRIPT" {} \;

log "applied runtime config to JS assets in $WEBROOT"

# ── Content-Security-Policy ──────────────────────────────────────────────────
# Regenerated here rather than baked, because connect-src carries per-environment
# backend origins and this image is built once and promoted unchanged.
#
# The file COPYed at build time holds `.invalid` placeholders (RFC 2606, can never
# resolve), so if this block does not run the failure mode is a blocked-and-reported
# request rather than a silent bypass.
#
# nginx has not started yet — the stock entrypoint runs /docker-entrypoint.d hooks
# first — so rewriting an included conf file here is safe and needs no reload.
HEADERS_CONF="${SPHERE_HEADERS_CONF:-/etc/nginx/sphere-security-headers.conf}"

if [ -w "$(dirname "$HEADERS_CONF")" ]; then
  # Origin (scheme://host[:port]) of a URL — CSP matches origins, not paths, and a
  # trailing path in a source expression silently narrows the match.
  origin_of() {
    printf '%s' "$1" | sed -n 's|^\(https\{0,1\}://[^/]*\).*|\1|p'
  }

  CONNECT="'self'"
  for u in "${SPHERE_API_URL-}" "${WALLET_API_URL-}" "${AGGREGATOR_URL-}" \
           "${SUBSCRIPTION_API_URL-}" "${TRUSTBASE_URL-}" \
           "${BRIDGE_RETURN_SERVICE_URL_SEPOLIA_USDC-}"; do
    o=$(origin_of "$u")
    [ -n "$o" ] && CONNECT="$CONNECT $o"
  done

  # Fixed destinations the SDK reaches regardless of environment: Nostr relays over
  # websocket, the price feed, IPFS, the market API, and Sentry's ingest host.
  CONNECT="$CONNECT wss://relay.unicity.network wss://sphere-relay.unicity.network"
  CONNECT="$CONNECT wss://nostr-relay.testnet.unicity.network"
  CONNECT="$CONNECT wss://relay.damus.io wss://relay.nostr.band wss://nos.lol"
  CONNECT="$CONNECT https://api.coingecko.com https://market-api.unicity.network"
  # The market client derives its feed socket by rewriting the API scheme
  # (SDK: apiUrl.replace(/^http/,'ws') + '/ws/feed'), and CSP treats wss:// as a
  # DIFFERENT origin than https:// — the https entry above does not cover it.
  CONNECT="$CONNECT wss://market-api.unicity.network"
  CONNECT="$CONNECT https://unicity-ipfs1.dyndns.org"
  CONNECT="$CONNECT https://o4511695062237184.ingest.de.sentry.io"
  # NFT links (#785): ipfs:// and ar:// files are fetched through these fixed gateways
  # (src/components/wallet/shared/nft/media.ts) and hash-checked before display.
  # arweave.net answers with a redirect to a per-transaction subdomain, and CSP checks
  # every redirect target too. An https:// NFT link is fetched from a host its minter
  # chose, only when the user asks; no list can name those hosts, so an enforced policy
  # blocks them.
  CONNECT="$CONNECT https://ipfs.io https://arweave.net https://*.arweave.net"
  # Bridge (src/modules/bridge/assets): the Sepolia RPC in the USDC manifest. The return
  # service's origin comes from BRIDGE_RETURN_SERVICE_URL_SEPOLIA_USDC in the loop above.
  CONNECT="$CONNECT https://sepolia.gateway.tenderly.co"
  # Network page (src/pages/NetworkPage.tsx): reads the public gateway of every network
  # it offers (the active one plus any rolled out), which AGGREGATOR_URL above names
  # only for the active network, and only when it is set.
  CONNECT="$CONNECT https://gateway.testnet2.unicity.network https://gateway.mainnet.unicity.network"
  # WalletConnect (src/modules/bridge/assets/evm-usdc/walletConnect.ts), only where a
  # project ID is set: the relay, the wallet list and pings of its modal, and the
  # modal's font. Its Verify iframe (verify.walletconnect.org) is covered by frame-src
  # https:, and wallet logos by img-src https:.
  FONT="'self'"
  if [ -n "${WALLETCONNECT_PROJECT_ID-}" ]; then
    CONNECT="$CONNECT wss://relay.walletconnect.org https://api.web3modal.org https://pulse.walletconnect.org"
    FONT="$FONT https://fonts.reown.com"
  fi

  # Report-Only. The policy has no report-uri, so violations show only in browser
  # consoles. Before enforcing (SPHERE_CSP_HEADER_NAME=Content-Security-Policy),
  # connect-src must also cover at least the per-network wallet-api origins (https
  # and wss), the SDK's per-network aggregator gateways (which also serve the SGW)
  # and the token registry host (raw.githubusercontent.com). Enforce only once a
  # staging session on every offered network shows no violations.
  CSP_HEADER="${SPHERE_CSP_HEADER_NAME:-Content-Security-Policy-Report-Only}"

  cat > "$HEADERS_CONF" <<EOF
# Generated at container start by sphere-runtime-config — do not edit.
add_header $CSP_HEADER "default-src 'self'; base-uri 'self'; object-src 'none'; worker-src 'none'; form-action 'self'; frame-ancestors 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src $FONT; img-src 'self' data: blob: https:; media-src 'self' blob: https:; frame-src https: http://localhost:* http://127.0.0.1:*; connect-src $CONNECT; upgrade-insecure-requests" always;
add_header X-Frame-Options "DENY" always;
add_header X-Content-Type-Options "nosniff" always;
add_header Referrer-Policy "strict-origin-when-cross-origin" always;
EOF
  if [ "$seo_noindex" = 1 ]; then
    # Every response, not only documents: images and the sitemap stay out of an index too.
    echo 'add_header X-Robots-Tag "noindex, nofollow" always;' >> "$HEADERS_CONF"
  fi
  log "wrote $HEADERS_CONF ($CSP_HEADER)"
else
  log "WARNING: $(dirname "$HEADERS_CONF") not writable — keeping the baked policy with .invalid placeholders"
fi
