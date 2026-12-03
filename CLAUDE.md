# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Unicity AgentSphere is a React wallet application for the Unicity network. It provides payments, DMs, group chat, an app marketplace and an iframe-based agent system that hosts dApps over the Sphere Connect protocol. All wallet operations go through `@unicitylabs/sphere-sdk` 0.19.2, with a React adapter layer in `src/sdk/`: payments ride the SDK's wallet-api composition (PaymentsV2), while DMs, nametags and NIP-29 group chat ride Nostr.

## Development Commands

```bash
npm run dev              # Vite dev server (host 0.0.0.0, proxies listed under Vite Configuration)
npm run build            # tsc -b, then vite build
npm run lint             # ESLint
npm run test             # Vitest watch mode
npm run test:run         # Vitest single run
npm run typecheck:tests  # Type-check tests/ (tsconfig.test.json); CI runs it
npm run test:e2e         # Playwright (tests/e2e); local only, needs the wallet-api dev stack
npm run preview          # Serve the production build (same local-stack proxies as dev)
npx tsc -b               # Type-check src/ and vite.config.ts (the same pass `npm run build` runs)
```

Plain `npx tsc --noEmit` checks nothing: the root `tsconfig.json` is solution-style (`"files": []` plus references), so it always passes.

CI (`.github/workflows/ci.yml`, Node 20) runs `npm ci`, then lint, `typecheck:tests`, `test:run` and `build`, in that order.

## Rules that bite

- **The wallet-api composition is mandatory.** In SDK 0.19.2, `Sphere.init` calls `resolvePaymentsV2Composition()` before any other work and throws `INVALID_CONFIG` without a `walletApi` config. There is no local-custody fallback (the app never uses the SDK's messaging-only `'none'` opt-out). A network with no wallet-api URL is never offered (`src/config/network.ts`), and the Docker entrypoint refuses to start when no network has one.
- **`src/instrument.ts` must stay the first import in `src/main.tsx`**, so Sentry initializes before any app module runs its side effects.
- **`UpgradeProvider` must wrap `ConnectProvider`.** ConnectProvider renders ConnectIntentHandler and its modals (SendIntentModal → useTransfer → useUpgrade) as a sibling of its children, so anything those modals consume has to be mounted above it (comment in `src/main.tsx`).
- **`VITE_*` values are baked at build time; flags ride `window.__SPHERE_RUNTIME_CONFIG__`.** A value that gates a branch (a feature flag, whether a network or feature is offered) must be read through `runtimeFlag` / `runtimeSetting` in `src/config/runtimeConfig.ts`. Never give such a value a Dockerfile `ARG` or a `__RUNTIME_*__` placeholder: Rollup folds the branch against the baked literal, and `Boolean('__RUNTIME_…__')` folds to true.
- **A real-value network requires subscriptions.** `buildProviders` in `src/sdk/SphereProvider.tsx` refuses any network outside the test-network allowlist (`allowsSharedAggregatorKey`, `src/config/networkCapabilities.ts`) while `SUBSCRIPTION_ENABLED` is off, because `VITE_AGGREGATOR_API_KEY` ships readable in the bundle.
- **Wallet storage changes must be non-destructive migrations.** The SDK owns wallet storage and the mnemonic format, but `src/sdk/walletLock/` writes into it (see Browser Storage).
- **Bumping the SDK pin means updating `src/config/sdkVersion.ts` too**: `tests/unit/config/sdkVersion.test.ts` asserts it equals the `package.json` pin. Check an SDK API in the SDK source at tag `v0.19.2` (or the installed `node_modules/@unicitylabs/sphere-sdk`) before using it.
- **No `file:` links left in `package.json` on main**: `tests/unit/dependency-hygiene.test.ts` fails when `@unicitylabs/sphere-ui` is a `file:` link, or when a bridge package is linked while `@unicitylabs/sphere-sdk` is on a published version.

## Architecture

### Tech Stack
- React 19 + TypeScript ~5.9 with Vite 7
- TanStack Query v5 for server state management
- Tailwind CSS 4 (via `@tailwindcss/vite` plugin)
- Framer Motion for animations
- React Router DOM v7 for routing
- Vitest 4 + jsdom for unit tests, Playwright for the local e2e smoke
- `@unicitylabs/sphere-sdk` 0.19.2, pinned exactly in `package.json`
- Lucide React for icons
- KaTeX for math rendering

### Routes (App.tsx)

```
/                    IntroPage (splash screen)
/connect             ConnectPage (Connect host for a dApp that opened the wallet in a popup)
--- everything below is nested in DashboardLayout ---
/home                HomePage            (in DesktopShell)
/agents/:agentId     AgentPage           (in DesktopShell; dm, group-chat, custom)
/developers          DevelopersPage (lazy)
/developers/docs     DocsPage (lazy)
/markets             MarketsPage (lazy)
/explore-agents      AgentsPage (lazy)
/about               AboutPage (lazy)
/explore             ExplorePage (lazy, app marketplace)
/apps/:slug          ProjectPage (lazy, app detail)
/network             NetworkPage (lazy, live network status from the public gateway; src/modules/network-status/)
```

`/home` and `/agents/:agentId` are nested in one `DesktopShell` route, so open iframe tabs stay mounted when navigating between them (#455). Lazy pages use `lazyWithRetry`, which reloads the page once when a chunk fails to load (stale deployment).

### Active Agents (src/config/activities.ts)

Three agents are defined, all enabled:
- `dm`: Messages (private DM via Nostr), requires wallet
- `group-chat`: Group Chat (NIP-29 relay channels), requires wallet
- `custom`: Sphere Agents (load any URL as iframe)

### Provider Tree (main.tsx)

```
installNetworkSync(SPHERE_NETWORK)   # runs before render: reload this tab when another tab switches network
StrictMode
  → QueryClientProvider
    → SphereProvider (network={SPHERE_NETWORK})
      → ServicesProvider (GroupChat connection)
        → UpgradeProvider (must stay above ConnectProvider)
          → ConnectProvider (dApp connection intents)
            → ThemeInitializer
              → BrowserRouter (basename = import.meta.env.BASE_URL)
                → Sentry.ErrorBoundary (fallback: ErrorFallback)
                  → App (useSphereEvents, page-view telemetry)
                    → AnnouncementsUIProvider
                      → AppRoutes
              → ToastContainer
```

`createRoot` also passes `Sentry.reactErrorHandler` as `onUncaughtError` and `onRecoverableError`.

`SPHERE_NETWORK` is resolved once at module load by `src/config/network.ts`: the stored choice (`sphere_active_network`) if that network is available, else `DEFAULT_NETWORK` (runtime config or `VITE_DEFAULT_NETWORK`), else `testnet2`. `SUPPORTED_NETWORKS` is `testnet2` and `mainnet`. A network is available only when it has a wallet-api URL, mainnet also needs `MAINNET_ROLLOUT_ENABLED`, and a real-value network also needs subscriptions. The legacy `'testnet'` value is treated as unknown and falls back. Switching writes the key and reloads the page.

### Source Structure

```
src/
├── index.html               # HTML entry (served via Vite plugin); loads /boot.js and /runtime-config.js first
├── main.tsx, App.tsx, index.css
├── instrument.ts            # Sentry init; must stay the first import in main.tsx
├── sdk/                     # React adapter layer over sphere-sdk
│   ├── SphereProvider.tsx, SphereContext.ts, types.ts, index.ts, queryKeys.ts
│   ├── networkSync.ts       # cross-tab reload after a network switch
│   ├── oracleKey.ts         # static aggregator key vs per-wallet subscription key
│   ├── welcomeDM.ts         # welcome trigger DMs
│   ├── payments.ts, diag.ts, errors.ts, ...
│   ├── hooks/core/          # useSphere, useWalletStatus, useIdentity, useNametag, useSphereEvents, useRealtimeStatus
│   ├── hooks/payments/      # useTokens, useBalance, useAssets, useTransfer, useTransactionHistory, useNfts,
│   │                        # usePendingTransfers, useTopUp, useTokenHolds, ...
│   ├── hooks/comms/         # useSendDM
│   ├── hooks/subscription/  # usePlans, useCheckout, useUtilization, useSubscriptionKeyGuard
│   ├── subscription/        # SGW key vault, checkout and order polling, plan memory
│   ├── walletLock/          # password re-encryption, remembered password, idle auto-lock, lock/logout broadcast
│   └── utils/format.ts
├── hooks/                   # app-level hooks: useTheme, useTutorial, useUIState, useDesktopState, useDesktopOrder,
│                            # useInstalledProjects, useMarketplace, useMaintenanceStatus, useDeepLinkNavigation,
│                            # useGlobalSyncStatus, useVisualViewport, useKeyboardScrollIntoView,
│                            # useMentionNavigation, useDebouncedValue
├── components/
│   ├── MaintenanceScreen.tsx
│   ├── agents/              # AgentCard, IframeAgent (Connect host for iframed dApps), WalletRequiredBlocker
│   ├── chat/                # ChatSection, draftStore
│   │   ├── dm/              # DMChatSection, DMConversationList, DMMessageList, ...
│   │   ├── group/           # GroupChatSection, GroupList, GroupMessageList, ...
│   │   ├── mini/            # MiniChatWindow, MiniChatBubbles, miniChatStore
│   │   ├── hooks/           # useChat, useDmUnreadCount, useGroupChat, useGroupUnreadCount
│   │   ├── data/            # chatTypes (CHAT_KEYS, GROUP_CHAT_KEYS)
│   │   └── utils/           # avatarColors, groupChatHelpers, requireSent
│   ├── wallet/
│   │   ├── WalletPanel.tsx
│   │   ├── L3/              # L3WalletView, modals (Send, TopUp, Swap, Settings, Network, Subscription, Security, ...),
│   │   │                    # hooks/useIncomingPaymentRequests
│   │   ├── onboarding/      # CreateWalletFlow, components, hooks
│   │   ├── shared/          # shared wallet components, modals, hooks, nft/ (NFT details and media)
│   │   └── ui/              # BaseModal, Button, ModalHeader, AlertMessage, EmptyState, MenuButton, ...
│   ├── layout/              # DashboardLayout, Header, Footer, PendingTransfersIndicator, WalletApiSessionIndicator
│   ├── desktop/             # DesktopShell, DesktopLayout, Sidebar, TabBar, Taskbar, DesktopShortcuts
│   ├── connect/             # ConnectProvider, ConnectIntentHandler, approval and intent modals
│   ├── marketplace/         # Explore and project cards, reviews, reports
│   ├── subscription/        # plans UI, AddressKeyPromptModal
│   ├── upgrade/             # UpgradeProvider, PlanScreen
│   ├── common/, icons/      # DragScrollRow, SocialIcons
│   ├── splash/              # SplashScreen
│   ├── theme/               # ThemeInitializer, ThemeToggle
│   ├── tutorial/            # TutorialOverlay
│   └── ui/                  # ComingSoonModal, ErrorFallback, Toast, toast-utils
├── modules/                 # Wallet modules, discovered by folder (docs/WALLET-MODULES.md)
│   ├── types.ts, registry.ts  # the contract + import.meta.glob('./*/module.ts')
│   └── bridge/              # bridging external assets in and out; assets/<name>/ per bridgeable asset
├── pages/                   # routed pages (see Routes), plus SkillDetailPage.tsx, which no route uses
├── contexts/                # ServicesContext/Provider, useServices, AnnouncementsUI*
├── services/                # marketplaceApi, userApi (quest-api), subscriptionApi (+ .mock), sgwChallenge,
│                            # announcementsClient, telemetry (first-party page views)
├── config/                  # activities, storageKeys, network (SPHERE_NETWORK, SUPPORTED_NETWORKS), runtimeConfig,
│                            # walletApi, walletApiNetworks, subscription, subscriptionKeyCache,
│                            # networkCapabilities, sentry, uiQueryKeys, sdkVersion, ...
├── lib/queryClient.ts       # TanStack Query client
├── types/                   # index.ts (ChatMode, IAgent, ICryptoPriceData)
└── utils/                   # markdown, mentionHandler, retry, deepLinkHandler, connected-sites, sentryScrub, ...
```

### SDK Event Bridging (`useSphereEvents`)

`src/sdk/hooks/core/useSphereEvents.ts` turns SDK events into TanStack Query invalidations, cache writes and DOM events. Payment invalidation is coalesced (300 ms, leading edge) over `SPHERE_KEYS.payments.all` and skips the transaction history, which has its own 2.5 s coalesce because a history refetch re-walks every page.

- When the `sphere` instance changes, the identity cache is written from `sphere.identity`, or identity queries are removed when there is none
- `transfer:incoming` → invalidates payments; deduplicated by transfer id (Nostr re-delivery); drives one grouped toast per sender and asset whose amount climbs as tokens land (#490), with NFT and unverified-token variants; writes the running total to `SPHERE_KEYS.incoming.progress`
- `transfer:updated` → invalidates payments (any transfer outcome, such as confirmed, delivery pending or failed)
- `inventory:updated` → invalidates payments, retries failed NFT reads, retries naming a pending single-NFT toast
- `history:updated` → invalidates transaction history (coalesced 2.5 s; the SDK emits it once per record)
- `connection:status` (`connected`) → retries failed NFT reads
- `transfer:attention` → a toast per code: `split:checkpoint-stuck` and `delivery:undeliverable` (error), `delivery:deferred` (info, once per transfer); other codes show nothing
- `identity:changed` → clears the toast dedup sets, refreshes the identity cache, invalidates identity and payments, removes (not invalidates) the chat and group-chat caches, sends welcome DMs
- `nametag:registered`, `nametag:recovered` → refreshes the identity cache + invalidates identity
- `message:dm` → for the current address only: invalidates chat and communications queries, dispatches `dm-received`
- `message:read` → invalidates chat queries
- `composing:started` → dispatches `dm-typing`
- `payment_request:incoming` → dispatches `payment-requests-updated`

`transfer:confirmed`, `sync:completed` and `sync:remote-update` are no longer `Sphere` events in SDK 0.19.2 (they survive only as Connect compatibility names the SDK re-emits to dApps), so a `sphere.on` listener for them never fires.

### Query Key Structure

```
SPHERE_KEYS (src/sdk/queryKeys.ts):
  wallet: { exists, status }
  identity: { current, nametag, addresses }
  incoming: { progress }                        # outside payments.* on purpose
  nft: { views, allViews, link, document, creator }   # outside payments.* on purpose
  payments: { tokens, balance, assets, transactions: { history, pending } }
  communications: { conversations }
  market: { prices, registry }                  # defined, unused
  subscription: { utilization, plans }

CHAT_KEYS (src/components/chat/data/chatTypes.ts):
  all: ['chat'], conversations(addressId), messages(addressId, peerPubkey), unreadCount(addressId)

GROUP_CHAT_KEYS:
  all: ['groupChat']
```

`incoming.*` and `nft.*` sit outside `payments.*` so payment invalidation never drops them. Query caches that hold localStorage-backed UI state (roots `desktop`, `ui`, `desktop-order`, `installed-projects`) are listed in `src/config/uiQueryKeys.ts` and must survive a wallet lock; a new UI-state query adds its root there.

### Custom Events

| Event | Dispatched from | Detail | Listened in |
|-------|-----------------|--------|-------------|
| `dm-received` | useSphereEvents | `DmReceivedDetail` | useChat, MiniChatBubbles, MiniChatWindow |
| `dm-typing` | useSphereEvents | composing data | useChat |
| `payment-requests-updated` | useSphereEvents | none | DesktopLayout (opens the wallet panel) |
| `show-toast` | toast-utils | `ShowToastDetail` | Toast |
| `sphere:wallet-logout` | SphereProvider (wallet deletion, here or in another tab) | none | IframeAgent, ConnectPage (revoke dApp sessions) |
| `subscription-address-prompt` | SphereProvider | none | AddressKeyPromptModal |
| `maintenance:forced` | marketplaceApi, userApi (503 `under_maintenance`) | `{ message }` | useMaintenanceStatus |
| `dev-config-changed` | Header (dev settings) | none | Header |
| `wallet-updated` | onboarding, AddressSelector, RegisterNametagModal, useNewAddressFlow | none | no listener |
| `wallet-loaded` | onboarding flow | none | no listener |

Nothing listens for `wallet-updated` or `wallet-loaded`, so dispatching them refreshes nothing: use query invalidation instead.

### Browser Storage

The app's localStorage keys use the `sphere_` prefix, so `clearAllSphereData()` (called on wallet deletion) wipes them all.

- **Core keys** are in `src/config/storageKeys.ts`: theme, tutorial, chat mode, selected DM and group (stored with an `_<addressId>` suffix), desktop state, connected sites, network-switch suppression, active network, mainnet announced, wallet-api device id, subscription key, auto-lock timeout, lock epoch, telemetry client id and the dev aggregator overrides (`sphere_dev_aggregator_url`, `sphere_dev_skip_trust_base`).
- **Feature-local keys** are defined next to their owners: mini chat (`sphere_mini_chat`), desktop order, installed projects, bridge (`sphere_bridge_*`), user JWT (`sphere_user_jwt`), welcome flags (`sphere_welcomed_*`) and the per-network subscription slots (`subscriptionKeyCache.ts`, `pendingOrder.ts`, `planMemory.ts`).
- New keys must use the `sphere_` prefix. The only app key without it is the `sphereDiag` debug flag (`src/sdk/diag.ts`), which wallet deletion therefore leaves in place.
- sessionStorage holds the network-switch markers (`src/config/network.ts`), the telemetry session id and the `chunk_reload` flag (`App.tsx`).

The SDK owns wallet storage and the mnemonic format, but `src/sdk/walletLock/` handles wallet secrets itself: a password change re-encrypts the mnemonic in place in the SDK's storage (`reencryptMnemonic.ts`), the remembered password lives in IndexedDB under a non-extractable AES-GCM key (`persistedUnlock.ts`), and the idle-lock timeout is stored encrypted with the wallet password (`lockSettings.ts`). Any change there must be a non-destructive migration.

## Environment Variables

Start from `.env.example`; its comments explain most of the variables below.

```env
# Needed for most local work
VITE_WALLET_API_URL         # wallet-api for testnet2 (legacy single-network form). Without a wallet-api URL the
                            # SDK refuses to start. `/wallet-api` rides the dev proxy to WALLET_API_PROXY_TARGET;
                            # https://wallet-api.staging.unicity.network is the value the Pages previews bake.
VITE_SPHERE_API_URL         # quest-api (marketplace, user, maintenance, announcements, telemetry);
                            # default http://localhost:3001, except telemetry, which is off when unset
VITE_AGGREGATOR_API_KEY     # shared aggregator key for test networks, used only while subscriptions are off.
                            # It ships in the bundle, so it is never a secret; .env.example holds the testnet2 value.
VITE_DEV_PORTAL_URL         # developer-portal link (default: the staging portal)

# Networks (see docs/DEVOPS-MAINNET.md)
VITE_DEFAULT_NETWORK        # testnet2 | mainnet: start network for a wallet with no stored choice
VITE_WALLET_API_URL_TESTNET2, VITE_WALLET_API_URL_MAINNET   # per-network wallet-api; empty = network not offered
VITE_MAINNET_ROLLOUT_ENABLED   # exactly 'true' to offer mainnet
VITE_REQUIRE_WALLET_API     # #351 assert: '' / 'false' / '0' = off; when on, composition throws a named error
                            # if the active network has no wallet-api URL

# Subscriptions (SGW)
VITE_SUBSCRIPTION_ENABLED   # exactly 'true' = per-wallet SGW keys replace VITE_AGGREGATOR_API_KEY
VITE_SUBSCRIPTION_API_URL   # dev-only override (`/sgw` for a local SGW stack); unset = derived per network
VITE_SUBSCRIPTION_MOCK      # dev-only mock; not runtime-swappable (prod builds tree-shake it)
VITE_PAID_PLANS_ENABLED_TESTNET, VITE_PAID_PLANS_ENABLED_MAINNET   # sell paid plans per kind of network
VITE_PAID_PLANS_ENABLED     # legacy; counts for mainnet only when _MAINNET is unset

# Local engine override (set both or neither; applies on the start network only)
VITE_AGGREGATOR_URL, VITE_TRUSTBASE_URL   # e.g. /local-agg and /local-agg/trustbase.json

# Bridge module (the single VITE_BRIDGE_RETURN_SERVICE_URL is retired: vite.config.ts refuses to start with it)
VITE_BRIDGE_RETURN_SERVICE_URL_SEPOLIA_USDC, VITE_BRIDGE_RETURN_SERVICE_URL_NILE_USDT   # unset = bridging in only
VITE_BRIDGE_RETURN_FEE_RECIPIENT_SEPOLIA_USDC   # the one account a return fee may be paid to; unset = the account the service names
VITE_WALLETCONNECT_PROJECT_ID   # unset = WalletConnect not offered

# Other
VITE_SENTRY_DSN             # Sentry: unset = prod DSN baked into PROD builds (src/config/sentry.ts),
                            # '' at build time = disabled (Pages previews do this), dev = off unless set.
                            # The environment tag is derived at runtime (hostname), not via runtime-config.sh.
VITE_BUILD_SHA              # Sentry release (Dockerfile ARG); empty in local builds
VITE_WELCOME_DELAY_MS       # Delay before sending welcome DMs (default: 4000)

# Dev server and build (not VITE_)
SSL_CERT_PATH               # directory with fullchain.pem + privkey.pem for dev HTTPS
HMR_HOST                    # Remote HMR host
BASE_PATH                   # Deployment base path (default: /)
WALLET_API_PROXY_TARGET, AGGREGATOR_PROXY_TARGET, SGW_PROXY_TARGET   # dev/preview proxy targets
```

Welcome DM recipients are hardcoded in `src/sdk/welcomeDM.ts` (`WELCOME_AGENTS = ['kbbot', 'viktor']`); only the delay is configurable.

The default `VITE_SPHERE_API_URL` port (3001) is also the default `AGGREGATOR_PROXY_TARGET` port. When running the local mock aggregator, point `VITE_SPHERE_API_URL` elsewhere, as `playwright.config.ts` does.

### Docker image: build-once, promote-many

The Docker image (`Dockerfile`, published by `docker-build.yml`) is
**environment-agnostic** so the *same* image auto-deploys to staging and is
promoted, unchanged, to prod. Because Vite inlines `VITE_*` at build time, the
image is built with sentinel **placeholders** (the Dockerfile `ARG` defaults,
e.g. `__RUNTIME_SPHERE_API_URL__`) and `deploy/runtime-config.sh` rewrites them
into the built JS from the container's env vars at startup (run as nginx's
`/docker-entrypoint.d` hook; also invoked from `deploy/entrypoint.sh` in the SSL
image). Values that gate a branch cannot ride placeholders, so the same script
writes them into `/runtime-config.js` (`window.__SPHERE_RUNTIME_CONFIG__`),
which `src/index.html` loads before the bundle. Set these on the ECS task
definition / `docker -e`:

| Runtime env var (task def) | Mechanism | Drives |
|----------------------------|-----------|--------|
| `SPHERE_API_URL`       | placeholder for `VITE_SPHERE_API_URL` | quest-api (marketplace / user / maintenance / announcements / telemetry) |
| `WALLET_API_URL`       | placeholder for `VITE_WALLET_API_URL` | legacy single-network form: the testnet2 wallet-api; seeds `WALLET_API_URL_TESTNET2` |
| `WALLET_API_URL_TESTNET2` / `WALLET_API_URL_MAINNET` | `window.__SPHERE_RUNTIME_CONFIG__` | per-network wallet-api backend; empty = that network is not offered |
| `MAINNET_ROLLOUT_ENABLED` | `window.__SPHERE_RUNTIME_CONFIG__` | mainnet go-live switch (exactly `true`) |
| `DEFAULT_NETWORK`      | `window.__SPHERE_RUNTIME_CONFIG__` | start network for a wallet with no stored choice (`testnet2` or `mainnet`, default `testnet2`). Never change it on a live deployment: it moves every user who never chose a network |
| `REQUIRE_WALLET_API`   | `window.__SPHERE_RUNTIME_CONFIG__` (not a placeholder: it gates branches) | #351 fail-closed custody flag (`''`/`false`/`0` = off) |
| `DEV_PORTAL_URL`       | placeholder for `VITE_DEV_PORTAL_URL` | developer-portal link |
| `AGGREGATOR_API_KEY`   | placeholder for `VITE_AGGREGATOR_API_KEY` | shared aggregator key for test networks (not a secret: it is substituted into the bundle). **Required only when `SUBSCRIPTION_ENABLED` != `true`; ignored when subscriptions are on** (per-wallet SGW keys replace it) |
| `SUBSCRIPTION_ENABLED` | `window.__SPHERE_RUNTIME_CONFIG__` | per-wallet SGW subscription keys (exactly `true` = on) |
| `PAID_PLANS_ENABLED_TESTNET` / `PAID_PLANS_ENABLED_MAINNET` | `window.__SPHERE_RUNTIME_CONFIG__` | paid-plan purchases per kind of network (exactly `true`); prod sets `false` / `true`, staging `true` / `true` |
| `PAID_PLANS_ENABLED`   | `window.__SPHERE_RUNTIME_CONFIG__` | legacy, deployment-wide: counts for mainnet only when `_MAINNET` is unset, never for test networks |
| `BRIDGE_RETURN_SERVICE_URL_SEPOLIA_USDC` | `window.__SPHERE_RUNTIME_CONFIG__` | bridge return service for Sepolia USDC (empty = bridging in only); its origin joins the CSP |
| `BRIDGE_RETURN_FEE_RECIPIENT_SEPOLIA_USDC` | `window.__SPHERE_RUNTIME_CONFIG__` | the one account a Sepolia USDC return fee may be paid to (empty = the account the service names) |
| `WALLETCONNECT_PROJECT_ID` | `window.__SPHERE_RUNTIME_CONFIG__` | Reown project for the bridge's WalletConnect option (empty = not offered); the deployment's origin must be on the project's allowlist, and its origins join the CSP |

The mainnet deployment checklist is `docs/DEVOPS-MAINNET.md`.

Notes:
- **CDN cache:** Vite's content-hashed filenames are identical across env
  changes, so a CloudFront/CDN in front of the image **must be invalidated**
  after changing any value (same as `sphere-dev-portal`).
- **Fail-closed:** `deploy/runtime-config.sh` exits non-zero (the container
  will not serve) when no wallet-api URL is set for any network
  (`WALLET_API_URL`, `WALLET_API_URL_TESTNET2` and `WALLET_API_URL_MAINNET` all
  empty), whatever `REQUIRE_WALLET_API` says; when `DEFAULT_NETWORK` is set to
  anything but `testnet2` or `mainnet`; when `REQUIRE_WALLET_API` is truthy and
  the start network (`DEFAULT_NETWORK`, default `testnet2`) has no wallet-api
  URL; when `REQUIRE_WALLET_API` is truthy, `MAINNET_ROLLOUT_ENABLED=true` and
  `WALLET_API_URL_MAINNET` is empty; when `AGGREGATOR_API_KEY` is empty while
  `SUBSCRIPTION_ENABLED` is not exactly `true`; and when any value written to
  `runtime-config.js` contains a CR or LF. A near-miss flag spelling (`TRUE`,
  `1`, `yes`) only logs a warning.
- **Two mechanisms, not one:** plain string values (URLs, keys) ride the sed
  placeholders. Feature flags and anything that decides availability cannot:
  Rollup statically evaluates branch conditions against baked literals and
  prunes every `if (FLAG)` at build time. So the subscription and paid-plan
  flags, the per-network wallet-api URLs, `DEFAULT_NETWORK`,
  `MAINNET_ROLLOUT_ENABLED`, `REQUIRE_WALLET_API`, the bridge return settings
  and `WALLETCONNECT_PROJECT_ID` are served via `/runtime-config.js`. Read the
  header of `src/config/runtimeConfig.ts` and use its `runtimeFlag` /
  `runtimeSetting` helpers before adding a runtime-swappable value. Dev and
  GitHub Pages builds ship the empty default (`public/runtime-config.js`) and
  fall back to the baked `VITE_*` values.
- **CSP:** the same script regenerates the nginx security headers file,
  including the Content-Security-Policy `connect-src` list (Report-Only unless
  `SPHERE_CSP_HEADER_NAME` says otherwise).
- **SGW base URL needs no config:** the SGW is the aggregator gateway, derived
  from the SDK's per-network table (see `src/config/subscription.ts`,
  `resolveSubscriptionApiUrl`; `VITE_SUBSCRIPTION_API_URL` is a dev-only
  override); all SGW endpoints serve CORS for direct browser calls
  (unicitynetwork/aggregator-subscription#57).
- **`VITE_SUBSCRIPTION_MOCK`** is dev-only and deliberately NOT
  runtime-swappable (prod builds tree-shake the mock).
- **`BASE_PATH`** stays a build-time arg (`/` for both AWS envs): it is *not*
  runtime-swappable. The GitHub Pages branch deploys are a separate non-Docker
  build (`deploy-pages-branch.yml`) and are unaffected by this mechanism.
- **Local:** `docker compose up` sets these to staging values (`docker-compose.yml`).

## Vite Configuration

- **Plugins:** @vitejs/plugin-react, @tailwindcss/vite, vite-plugin-node-polyfills, custom `html-from-src` plugin
- **Entry point:** `src/index.html`. In dev the custom plugin rewrites every request that is neither an asset nor a proxied path to `/src/index.html` (SPA fallback); after a build it moves `dist/src/index.html` to `dist/index.html`. `src/index.html` loads `/boot.js` and `/runtime-config.js` as classic scripts before the module bundle.
- **Proxies (dev and `vite preview`):**
  - `/wallet-api` → `WALLET_API_PROXY_TARGET` (default `http://127.0.0.1:3000`, WebSocket on for the SDK's wake socket)
  - `/local-agg` → `AGGREGATOR_PROXY_TARGET` (default `http://127.0.0.1:3001`)
  - `/sgw` → `SGW_PROXY_TARGET` (default `http://127.0.0.1:8080`)
  - `/coingecko` → `https://api.coingecko.com/api/v3` (dev only; price data)
  - `/rpc` and `/dev-rpc` still exist but point at old aggregator hosts (the old goggregator testnet spoke the v1 protocol the SDK removed); nothing in `src` uses them
- **Base path:** configurable via `BASE_PATH` env var
- **Node polyfills:** Buffer, process globals for the `@unicitylabs/sphere-sdk` browser bundle (its dist imports the bare `buffer` module)
- **GitHub Pages SPA:** `deploy-pages-branch.yml` builds each branch to `/sphere/<branch>/` and publishes a root `404.html` that redirects `/sphere/<branch>/<route>?qs` to `/sphere/<branch>/?p=<route>&qs`; `public/boot.js` restores the real path with `history.replaceState` before React Router reads it.

## Testing

Tests live in `tests/` and run with Vitest (`vitest.config.ts`):
- `tests/unit/`: over 200 test files, grouped by area (chat, components, config, contexts, hooks, modules, pages, sdk, services, utils)
- Setup file: `tests/setup.ts` (raises Testing Library's async wait to 15 s); test and hook timeouts are 30 s
- Environment: jsdom; globals enabled (`describe`, `it`, `expect`, `vi` without imports)
- Path alias: `@` maps to `/src`
- `tsconfig.test.json` extends the app config for `npm run typecheck:tests`; it excludes `tests/e2e/` and three unit files with known type errors
- `tests/e2e/`: Playwright specs (`two-profile-smoke.spec.ts`, `perf-many-tokens.spec.ts`), run with `npm run test:e2e`. Local only, not in CI: `playwright.config.ts` expects the wallet-api dev stack, builds the app and serves it with `vite preview` on port 4317, or reuses `SMOKE_BASE_URL`

## TypeScript Configuration

- Strict mode with `noUnusedLocals`, `noUnusedParameters`, `noFallthroughCasesInSwitch`, `erasableSyntaxOnly`, `noUncheckedSideEffectImports`, `verbatimModuleSyntax`
- `tsconfig.json`: solution-style, references the two configs below
- `tsconfig.app.json`: Target ES2022, Module ESNext, bundler resolution (covers `src/`)
- `tsconfig.node.json`: Target ES2023 (covers `vite.config.ts`)
- `tsconfig.test.json`: extends `tsconfig.app.json` for `tests/` plus `src/**/*.d.ts`, adds the `@/*` path, relaxes the unused-variable checks
- Type checking: `npx tsc -b` (src) and `npm run typecheck:tests` (tests)

## Developer Notes

### Node Polyfills
Node polyfills (`vite-plugin-node-polyfills`) are needed for `@unicitylabs/sphere-sdk`: its browser/core dist bundles import the bare `buffer` module (`import { Buffer } from "buffer"`) and reference `process`, which the plugin resolves and shims.

### Key External Dependencies
- `@unicitylabs/sphere-sdk` 0.19.2: PaymentsV2 over the wallet-api backend (required to boot), Nostr DMs and nametags, NIP-29 group chat, Connect host
- `@unicitylabs/sphere-ui`: shared design system and styles (imported in `main.tsx`)
- `@sentry/react`: error reporting (`src/instrument.ts`)
- `@unicitylabs/bridge-core` / `@unicitylabs/bridge-plugin`, `@walletconnect/ethereum-provider`: the bridge wallet module
