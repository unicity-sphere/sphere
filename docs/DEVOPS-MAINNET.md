# Mainnet deployment — DevOps handoff

Exactly which variables to set, where, and what each one does. Written against
`main`; re-checked against `main` on 2026-12-02 and the pinned SDK
(`@unicitylabs/sphere-sdk@0.19.2`; mainnet was onboarded in `0.16.0`).

**Status (2026-12):** mainnet is live on staging and production
(`MAINNET_ROLLOUT_ENABLED=true`,
`WALLET_API_URL_MAINNET=https://wallet-api.mainnet.unicity.network`,
`SUBSCRIPTION_ENABLED=true`, as each deployment's `/runtime-config.js` shows).
The rest of this doc is the contract for any further deployment.

---

## TL;DR — what you actually add

Four container env vars, and no image rebuild is needed for them (they are read
at container start, not baked at build). Beyond them, check the CSP before you
enforce it (see [Content-Security-Policy](#content-security-policy)):

| Variable | Set it to | Effect |
|---|---|---|
| `WALLET_API_URL_TESTNET2` | your testnet2 wallet-api base | Serves testnet2. **Optional today** — if unset it is seeded from the legacy `WALLET_API_URL`, so existing task definitions keep working untouched. |
| `WALLET_API_URL_MAINNET` | your mainnet wallet-api base | Serves mainnet. **Empty/unset ⇒ this deployment does not offer mainnet at all** and the Settings → Network row stays greyed out. |
| `MAINNET_ROLLOUT_ENABLED` | `true` | The deliberate go-live switch. Anything but exactly `true` keeps mainnet unselectable even when everything else is configured. |
| `DEFAULT_NETWORK` | `mainnet` on a mainnet-only deployment; otherwise leave it unset | The network a wallet with no stored choice starts on (`testnet2` or `mainnet`; unset = `testnet2`). A mainnet-only deployment **must** set `DEFAULT_NETWORK=mainnet`, or the container refuses to start (`REQUIRE_WALLET_API` set) or every new visitor lands on testnet2, which this deployment does not serve, and `Sphere.init` throws `INVALID_CONFIG`. Any value other than `testnet2` or `mainnet` refuses to start; a value naming a network this deployment does not offer falls back to `testnet2` in the app (mainnet is offered only with its URL, `MAINNET_ROLLOUT_ENABLED=true` and `SUBSCRIPTION_ENABLED=true`, while the container's start check looks at the URL alone). **Do not change it on a live deployment:** every user who never picked a network would open an empty balance on the other network. Existing deployments invite users to mainnet in the app instead. |

A wallet only offers a network when **all four** are true:

```
the SDK knows the network
  AND  this deployment has its wallet-api URL
  AND  (real-value networks) SUBSCRIPTION_ENABLED=true
  AND  (mainnet only) the rollout switch is on
```

The third is the one operators miss, because nothing points at it: mainnet
refuses the shared build-time aggregator key — it ships readable to every
visitor — so with `SUBSCRIPTION_ENABLED` off the row stays greyed even when the
URL and the rollout switch are both set, and the UI gives no hint why.

**The first condition is now TRUE.** Up to `0.15.0` the pinned SDK shipped no
mainnet `networkId`, so mainnet rendered greyed out as "Coming soon" whatever
you set. `0.16.0` onboards it — `networkId: 1`, an embedded mainnet trust
base, the live `gateway.mainnet.unicity.network` and its own token registry — so
that gate opened **by itself**, with no change in this repo. Exactly the "it
disappears on its own" this section warned about; it has now happened.

What that changes for you: mainnet's greyed row no longer reads "Coming soon"
but **"Not available here"**, because the reason is now the deployment's. What
still holds it is `WALLET_API_URL_MAINNET`, `SUBSCRIPTION_ENABLED=true` (a
real-value network refuses the shared build-time aggregator key) and
`MAINNET_ROLLOUT_ENABLED`. Before the launch, that meant:

- setting `WALLET_API_URL_MAINNET` early was safe: on its own it only made the
  deployment *capable* of serving mainnet;
- setting `MAINNET_ROLLOUT_ENABLED=true` early was **not** safe. It armed a
  go-live that an unrelated dependency bump would then have triggered silently.
  Both are now set on staging and production (see Status above).

## Why per-network URLs at all

The wallet now lets a user switch networks at runtime, and the SDK's wallet-api
client is **bound to the active network**: it refuses a challenge naming a
different one. So a mainnet session pointed at a testnet2 backend does not
degrade — it dies at sign-in and takes the whole asset/custody path with it.
One URL per deployment cannot serve two networks.

## Where each value goes

| Variable | Where | Notes |
|---|---|---|
| `WALLET_API_URL_TESTNET2` · `WALLET_API_URL_MAINNET` · `MAINNET_ROLLOUT_ENABLED` · `DEFAULT_NETWORK` · `REQUIRE_WALLET_API` | **ECS task definition / `docker -e`** | Read at container start into `window.__SPHERE_RUNTIME_CONFIG__`. No Dockerfile ARG, no rebuild. They gate branches, so none of them may ever become a `__RUNTIME_*__` placeholder (`REQUIRE_WALLET_API` was one, and it folded to a hardcoded `true`). |
| `SPHERE_API_URL` · `WALLET_API_URL` · `DEV_PORTAL_URL` · `AGGREGATOR_API_KEY` | ECS task definition / `docker -e` | Sed-substituted into the built JS (the `__RUNTIME_*__` placeholders). |
| `SUBSCRIPTION_ENABLED` · `PAID_PLANS_ENABLED_TESTNET` · `PAID_PLANS_ENABLED_MAINNET` | ECS task definition / `docker -e` | Runtime flags. The paid-plans pair replaces the deployment-wide `PAID_PLANS_ENABLED`, which is still honoured for mainnet while `_MAINNET` is unset. |

**Why the new ones do not use the `__RUNTIME_*__` placeholder mechanism:** they
decide whether a network is *offered*, and an availability decision is a branch.
Rollup evaluates branch conditions against the baked placeholder at build time
and prunes the dead side — and this fold goes the **dangerous** way:
`Boolean('__RUNTIME_…__')` is `true`, so mainnet would look available in every
container regardless of your task definition. Worse, the fold *erases* the
placeholder, so the CI guard that greps for surviving `__RUNTIME_` strings
cannot see it. This was verified empirically against this repo's toolchain. A
`window` global read cannot be folded, so these values ride that instead — the
same mechanism the subscription flags already use.

## Full variable reference for a mainnet deployment

| Variable | testnet2 deployment | mainnet deployment |
|---|---|---|
| `SPHERE_API_URL` | quest-api URL | **same** — quests are network-blind (the identity address is identical on every network, so XP carries over) |
| `WALLET_API_URL_TESTNET2` | testnet2 wallet-api | set only if this deployment also offers testnet2 (if it does not, set `DEFAULT_NETWORK=mainnet`) |
| `WALLET_API_URL_MAINNET` | *unset* (hides mainnet) | **mainnet wallet-api** |
| `MAINNET_ROLLOUT_ENABLED` | *unset* | **`true`** |
| `DEFAULT_NETWORK` | *unset* (`testnet2`) | **`mainnet`** if this deployment does not serve testnet2; leave it unset on one that serves both |
| `REQUIRE_WALLET_API` | as today | as today |
| `SUBSCRIPTION_ENABLED` | `true` | **`true` — required, see below** |
| `AGGREGATOR_API_KEY` | non-secret testnet2 key | **leave UNSET** — see below |
| `PAID_PLANS_ENABLED_MAINNET` | `true` on staging and production | same |
| `PAID_PLANS_ENABLED_TESTNET` | staging `true` (to rehearse purchases), production `false` | same: production never sells where the tokens are worthless |
| `DEV_PORTAL_URL` | unchanged | unchanged |

The paid-plans pair is set per deployment tier (staging, production), not per
network the deployment serves: each flag answers for the network the user is on
(`deploy/runtime-config.sh`, `src/config/runtimeConfig.ts`).

### `SUBSCRIPTION_ENABLED=true` is mandatory on mainnet
Not for convenience. `AGGREGATOR_API_KEY` is substituted **into the JS the
browser downloads**, so a static aggregator key is **not a secret on any
client** — every visitor can read it from devtools and spend the operator's
quota. With subscriptions on the app uses no shared key: each wallet signs a
challenge for its own SGW key, metered and revocable per key. A value set in
`AGGREGATOR_API_KEY` is still substituted into the bundle whatever
`SUBSCRIPTION_ENABLED` says, which is why mainnet leaves it unset.
The app now **refuses to start** on a real-value network with subscriptions off,
rather than leak the key.

### What you must NOT configure — it follows the network by itself
`NETWORKS[network]` in the pinned SDK (0.19.2) carries eight things: `name`,
`networkId` (now present on every network in the table), `aggregatorUrl`,
`nostrRelays`, `groupRelays`, `tokenRegistryUrl`, `nftTokenType`,
`nativeCoinIds`. Two more values follow the network without
being fields in it: the **SGW base URL**, which the app derives from
`aggregatorUrl` because the SGW *is* the gateway (`src/config/subscription.ts`),
and the **trust base**, which the SDK embeds per network. None of them takes an
env var, and adding one re-breaks the switcher.

(An earlier revision of this list also named *IPFS gateways*. The SDK's network
table has no IPFS field. The wallet's only IPFS traffic is NFT media: `ipfs://`
links, like Arweave `ar://` links, are fetched through a fixed public gateway
(`ipfs.io`, `arweave.net`; `src/components/wallet/shared/nft/media.ts`) and
hash-checked, so there is no per-network or per-deployment IPFS setting.)

## Mainnet SGW (subscription gateway)

Mainnet needs its **own SGW instance with its own Postgres**. Keys are bearer
tokens scoped to one instance — a testnet2 key is unknown to a mainnet SGW
(401/404), and free keys re-provision per network automatically.

**Critical setting:** `GATEWAY_AUTH_NETWORK=mainnet`.

The gateway embeds this string in every auth challenge, and the wallet **refuses
to sign a challenge whose network differs from its active one** (anti
cross-network key harvesting). A mainnet SGW left at the default `testnet2`
means **no wallet can provision a key** — it fails client-side with "network
mismatch", which looks like a wallet bug, not a config one.

## Fail-closed behaviour — the container refuses to start if:
- **there is no wallet-api URL for _any_ network** — unconditional, regardless
  of `REQUIRE_WALLET_API`. There is no local-custody mode left to fall back to:
  `Sphere.init` refuses to compose money without a wallet-api config
  (`INVALID_CONFIG`), so such a container would start cleanly and then fail in
  every browser;
- `REQUIRE_WALLET_API` is truthy but the start network (`DEFAULT_NETWORK`,
  default `testnet2`) has no wallet-api URL: `WALLET_API_URL_TESTNET2` (or the
  legacy `WALLET_API_URL`) for testnet2, `WALLET_API_URL_MAINNET` for mainnet
  (#351). Since the fallback disappeared this
  flag no longer decides *whether* such a deployment breaks, only *where*: with
  it set the container refuses to start (and a build without a container throws
  a named error at provider composition) instead of every browser hitting the
  SDK's generic `INVALID_CONFIG` a step later;
- `DEFAULT_NETWORK` is set to anything other than `testnet2` or `mainnet`;
- `MAINNET_ROLLOUT_ENABLED=true` but `WALLET_API_URL_MAINNET` is empty, and
  `REQUIRE_WALLET_API` is truthy (you would believe mainnet is live while the
  row stays greyed out). Without that flag the container starts, and only the
  `wallet-api networks offered:` log shows that mainnet is missing;
- `AGGREGATOR_API_KEY` is empty while `SUBSCRIPTION_ENABLED` is not `true`;
- any of the runtime-config values contains a CR/LF (it would break the
  generated `runtime-config.js` and silently revert *every* flag — a trailing
  `\r` from a CRLF paste is exactly how that happens).

A **missing** `WALLET_API_URL_MAINNET` is deliberately **not** an error:
offering fewer networks is legitimate. The container logs which networks it
offers at start — grep for `wallet-api networks offered:` when a network is
unexpectedly greyed out. That log is the intended first stop for
"why can't I select mainnet". It considers only the URLs and the rollout
switch. If it lists mainnet but the row still reads "Not available here", check
`SUBSCRIPTION_ENABLED` (exactly `true`); the log does not report it.

If that line lists **no networks**, the container cannot run a wallet at all,
even though it started: every network it could offer is either missing a URL or
held by the rollout switch, and there is no custody model that works without a
wallet-api backend. The commonest way to get there is a mainnet-only task
definition with `MAINNET_ROLLOUT_ENABLED` left off.

Flags are compared against **exactly `true`**; `TRUE`, `1`, `yes` mean off (the
script warns).

### After changing any value
Filenames are content-hashed and these values are patched **inside** the hashed
JS, so filenames do not change: **invalidate the CDN/CloudFront** or clients
keep the old config.

## Content-Security-Policy

`deploy/runtime-config.sh` regenerates the CSP at container start. Its
`connect-src` takes the origins of `SPHERE_API_URL`, the legacy
`WALLET_API_URL`, `AGGREGATOR_URL`, `SUBSCRIPTION_API_URL`, `TRUSTBASE_URL` and
`BRIDGE_RETURN_SERVICE_URL_SEPOLIA_USDC`, plus a fixed list. It does not take
`WALLET_API_URL_TESTNET2` or `WALLET_API_URL_MAINNET`, and no wallet-api origin
as `wss://`: the SDK opens its wallet-api wake socket on the same base URL with
the scheme rewritten, and an `https://` source does not cover `wss://`. The
fixed list names no network gateway (`gateway.testnet2.unicity.network`,
`gateway.mainnet.unicity.network`, which also serve the SGW) and not the token
registry host (`raw.githubusercontent.com`). The policy ships as
`Content-Security-Policy-Report-Only` (`SPHERE_CSP_HEADER_NAME`) with no report
endpoint, so violations show only in browser consoles. Do not switch it to
`Content-Security-Policy` until those origins are in `connect-src`, or mainnet
wallet-api sign-in, the wallet-api wake socket on every network, SGW key
provisioning, every other gateway call and the token registry load are blocked.

## Traps

1. **Never pin `VITE_SUBSCRIPTION_API_URL`** in a deployed build. It is a
   local-dev override only. Pinned, it keeps calling the old network's SGW after
   a switch and key provisioning dies with "network mismatch". Unset, it follows
   the network.
2. **Never point `WALLET_API_URL_MAINNET` at a testnet backend** (or vice
   versa). It fails at sign-in, not at request time, so the whole asset path
   dies at once.
3. **Do not commit a mainnet `AGGREGATOR_API_KEY`** — and prefer not to set it
   at all on mainnet (see above).
4. **Never set `VITE_AGGREGATOR_URL` / `VITE_TRUSTBASE_URL` in a deployed
   image.** They are a local/e2e stack override. A gateway and the trust base it
   serves are one pair, so the override describes exactly one network — the
   deployment's start network, and `getEngineOverride` now ignores it on every
   other one rather than mixing trust bases across a switch. Set in a deployed
   image it would still override the start network's real gateway.
5. **Do not add a `NETWORK` variable** to the sed contract expecting it to
   work — Vite const-folds branch conditions against baked literals. Values that
   gate a branch belong on `window.__SPHERE_RUNTIME_CONFIG__` (as the new
   per-network vars do). Network *selection* itself is the persisted user choice
   (`sphere_active_network` in localStorage) while that network is offered, else
   the deployment default `DEFAULT_NETWORK`, which already rides the runtime
   global (`testnet2` when unset or not offered).

## Blocking prerequisites (not DevOps, but they gated the rollout)

These had to land before `MAINNET_ROLLOUT_ENABLED` was flipped; both are
money-safety:

- ~~**Network-scoped relay cursors** (SDK)~~ — **moot, and moot because the
  mechanism was DELETED, not because it was fixed.** Tokens no longer travel
  over Nostr relays at all: the asset event kinds (31113/31115/31116) are gone
  from the SDK, and delivery is the wallet-api mailbox. Its cursor lives in the
  per-(network, address) KV under `pv2g2:{network}:{chainPubkey}:cursor:*`, so
  it is network-scoped by construction and no switch can share one. Written out
  rather than deleted so nobody re-adds the blocker: there is no relay cursor
  left to scope.
- **Self-mint gating** (wallet), done on `main`: Sphere's own Top Up and Swap
  are hidden and refused off test networks (`canSelfMint`,
  `src/config/networkCapabilities.ts`), because they mint free assets and on
  mainnet would create real coinIds for nothing. The Connect `mint` and
  `mint_nft` intents are **not** network-gated, by design
  (`src/components/connect/intentValidation.ts`): minting through a dApp runs
  on the user's own gateway key and needs an explicit `mint:request` /
  `nft:mint` approval. Approvals are stored per network, so one given on
  testnet does not carry over to mainnet.

Plus the SDK/protocol side, none of which this repo can supply — each one is
observable in the pinned SDK, so check it there rather than in a plan doc.
Two of these shipped in `0.16.0` (the networkId with its trust base, and the
gateway). The mainnet registry is deliberately without fungible coins, and the
wallet-api backend was settled outside the SDK:

- ~~a mainnet **`networkId`** and a mainnet **trust base**~~ — shipped:
  `networkId: 1`, root trust base embedded in `assets/trustbase.ts` and pinned
  by an integrity test against the published `bft-trustbase.mainnet.json`;
- ~~a **mainnet gateway**~~ — shipped: `NETWORKS.mainnet.aggregatorUrl` is
  `https://gateway.mainnet.unicity.network` (the old
  `aggregator.unicity.network/rpc` placeholder was a v1 host that no longer
  resolves);
- **fungible definitions in the mainnet token registry** — **deliberately empty,
  and NOT a rollout blocker.** `unicity-ids.mainnet.json` holds exactly one
  entry, the non-fungible base type. Mainnet launches with no fungible assets at
  all; ids arrive with bridging, once real crypto can be brought in from other
  networks. A wallet on mainnet therefore shows an empty balance, which is the
  expected state rather than a fault.

  It becomes a prerequisite **at bridging time**, and the reason is worth
  recording now so it is not rediscovered then: `PaymentRequestIntentModal`
  reads `def?.decimals ?? 0` and formats the approval amount from it, so the
  first fungible id that exists without a registry entry would have a user
  approve a **raw base-unit number with no symbol** — `100000000` where they
  mean `1.00 UCT` — on real money. Balances and the send confirmation degrade
  the same way. Define the coins before shipping the bridge, not after;
- a **mainnet wallet-api backend** to put in `WALLET_API_URL_MAINNET` — **DONE,
  2026-09-04:** `https://wallet-api.mainnet.unicity.network`. Confirmed serving
  networkId 1, and confirmed by construction rather than by inspection:
  wallet-api#137 makes `NETWORK_ID` a required fail-closed assertion against the
  parsed trust base's `networkId` at boot, so a mismatch crash-loops instead of
  serving. A healthy task IS the proof. (`/v1/health` reports status, build
  sha and `networkId`. `networkId` 1 is the direct check; an identical sha
  across environments is expected, because one network-agnostic image takes its
  network from env.)

Note also that mainnet shares testnet's Nostr relay until a dedicated one is
stood up, so nametag bindings for both networks live in one namespace.

(This used to link `docs/superpowers/plans/2026-07-15-mainnet-readiness-roadmap.md`.
That pointer is dropped: `docs/superpowers/` is gitignored, so the file was never
committed and the link resolved to nothing for anyone who cloned the repo.)

## Smoke checklist for a mainnet deployment

1. Container starts; logs show `wallet-api networks offered:` with `mainnet` in
   the list (`testnet2 mainnet` on a deployment that serves both).
2. `GET /runtime-config.js` shows the per-network URLs and
   `MAINNET_ROLLOUT_ENABLED`.
3. Settings → Network shows **Mainnet — Current** (a greyed row reading
   "Not available here" means this deployment cannot serve it — no
   `WALLET_API_URL_MAINNET`, or `SUBSCRIPTION_ENABLED` is not `true`;
   "Coming soon" now means only the rollout switch, since the SDK gate is open).
4. Onboard a fresh wallet → a subscription key provisions (no "network
   mismatch") → Settings → Subscription shows a plan.
5. Wallet actions show only **Send**, plus any module action offered on this
   network (the bridge's assets serve test networks only, so there is no Bridge
   button on mainnet today). A **Top Up or Swap button** on mainnet, enabled or
   disabled, is a release blocker.
6. Send a small amount between two wallets; confirm receipt.

