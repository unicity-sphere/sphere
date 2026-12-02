# Unicity AgentSphere (Sphere wallet)

Sphere is the Unicity web wallet with an agent desktop around it. It holds and sends tokens and NFTs, carries DMs and NIP-29 group chat over Nostr, lists apps built on Unicity and opens them in tabs, and acts as the wallet for external dApps through Sphere Connect.

- Production: https://sphere.unicity.network
- Staging: https://sphere.staging.unicity.network
- Developer docs (in the app): `/developers/docs`

## Features

### Wallet

- Runs on testnet2 and mainnet where the deployment serves them (production offers both; switch in Settings → Network, which saves the choice and reloads). Mainnet assets have real value; testnet2 tokens are test money.
- Send and receive tokens and NFTs; payment requests; incoming payment notifications
- Unicity ID (@name) registration and lookup
- Several addresses per wallet; recovery phrase backup and restore; an optional wallet password with auto-lock after idle time
- USD values for assets (CoinGecko prices, cached for 5 minutes)
- Subscription plans for aggregator access where the deployment turns subscriptions on (per-wallet keys from the subscription gateway)
- On test networks only: Top Up and Swap mint test tokens

Balances, sends and receives go through the wallet-api backend; DMs, group chat and Unicity IDs stay on Nostr.

### Wallet modules

Optional features live in `src/modules/<name>/` and are discovered by folder; delete a folder to remove the feature. See [docs/WALLET-MODULES.md](docs/WALLET-MODULES.md).

The bridge is one. On test networks it brings USDC in from Ethereum Sepolia and, on deployments that set a return service (`VITE_BRIDGE_RETURN_SERVICE_URL_SEPOLIA_USDC`), sends it back out. A Tron Nile USDT asset is built in but paused (its bridge-plugin manifest sets `disabledReason`), so it is not offered.

### App directory

`/explore` lists apps (open in Sphere), standalone projects (run on your own machine) and chat agents, all served by sphere-api. `/apps/:slug` is a project page with ratings and reviews, and an installed app gets an icon on the desktop.

### Agent system

Agents are interfaces loaded as tabs on the desktop. Currently active:
- **Messages (DM)**: private conversations via Nostr
- **Group Chat**: group channels via NIP-29
- **Sphere Agents**: load any external dApp via iframe (custom URL)

To add an iframe agent, add an entry with `type: 'iframe'` and an `iframeUrl` to `allAgents` in `src/config/activities.ts`. A new kind of agent also needs a case in `renderTabContent` in `src/components/desktop/DesktopLayout.tsx`.

When the wallet has no conversation with @kbbot or @viktor yet, it sends each of them a hidden welcome trigger DM; the list is fixed in `src/sdk/welcomeDM.ts`.

### Group Chat (NIP-29)

Relay-based group messaging via [NIP-29](https://github.com/nostr-protocol/nips/blob/master/29.md):
- Public and private groups with invite codes
- Real-time messaging via WebSocket
- Group discovery, join/leave, unread tracking
- Dedicated Zooid relay at `wss://sphere-relay.unicity.network` (the SDK's group relay for every network)

### Connect Protocol (dApp ↔ Wallet)

Sphere implements `ConnectHost`, the wallet side of the Sphere Connect protocol. External dApps can connect to Sphere and request wallet operations:

- **Iframe mode**: a dApp embedded inside Sphere as an iframe connects via `PostMessageTransport`
- **Popup mode**: a dApp opens Sphere's `/connect` page as a popup window, and the user approves the connection
- **Permission-based access**: the dApp requests specific scopes; the user approves or rejects
- **Intent handling**: the dApp triggers send, payment request, DM, message signing and mint flows in the wallet UI

Key components: `ConnectPage` (`/connect` route), `ConnectProvider`, `ConnectionApprovalModal`.

### Deep Links (`unicity-connect://`)

Sphere supports a custom URL protocol for inter-app linking within DMs. When a dApp sends a `unicity-connect://` URL in a DM, Sphere renders it as an interactive button with two options: **Open in Sphere** (loads the URL as an iframe agent) or **Open in browser** (opens in a new tab).

**Protocol format:**
```
unicity-connect://host/path?query=params
```

When opened, the protocol is resolved to `https://` (or `http://` for `localhost`/`127.0.0.1`).

**How it works:**

1. **Sending**: a dApp builds a URL and replaces `https://` with `unicity-connect://` before sending it as a DM message
2. **Rendering**: Sphere's markdown parser detects `unicity-connect://` in plain text, `[text](unicity-connect://...)` and `<a href="unicity-connect://...">` formats, rendering a `DeepLinkButton` dropdown
3. **Opening in Sphere**: a global handler (registered by `useDeepLinkNavigation` in `DashboardLayout`) navigates to `/agents/custom?url=<httpsUrl>`, loading the target as an iframe agent
4. **Opening in browser**: the resolved `http(s)://` URL is opened in a new tab via `window.open`

**Key files:**
- `src/utils/deepLinkHandler.ts`: protocol conversion (`deepLinkToHttps`), global click handler registry
- `src/utils/markdown.tsx`: `DeepLinkButton` component, deep link detection in all link formats
- `src/hooks/useDeepLinkNavigation.ts`: registers the Sphere-side navigation handler

## Quick Start

### Requirements

Node.js 22.12 or later is recommended: `@unicitylabs/sphere-sdk`, `bridge-core`, `bridge-plugin` and `state-transition-sdk` declare node `>=22`, and Vite 7 needs 22.12 or later on the 22 line. Node 20.19 or later also builds, as CI and the Docker image do, but npm prints EBADENGINE warnings. Vite 7 does not support Node 20 below 20.19 or Node 22 below 22.12.

### Setup

```bash
npm install
cp .env.example .env    # then pick the backends below
npm run dev             # dev server at http://localhost:5173
```

### Backends

The wallet needs a wallet-api backend for every balance, send and receive. Pick one before `npm run dev`:

- **Staging (simplest):** set `VITE_WALLET_API_URL=https://wallet-api.staging.unicity.network` in `.env`. It serves CORS, so no proxy is involved.
- **Local:** run the wallet-api repo's dev stack (`cd ../wallet-api && docker compose -f docker-compose.dev.yml up --build --wait`) and keep the default `VITE_WALLET_API_URL=/wallet-api`. The dev server proxies it to http://127.0.0.1:3000 (override with `WALLET_API_PROXY_TARGET`). The stack also runs a mock aggregator; to point the wallet's token engine at it, set `VITE_AGGREGATOR_URL=/local-agg` and `VITE_TRUSTBASE_URL=/local-agg/trustbase.json` together, as the Playwright smoke does (`playwright.config.ts`).

With no wallet-api URL at all the wallet cannot start: the SDK refuses to compose payments without one (`INVALID_CONFIG`).

The app directory, installed apps, announcements and maintenance status come from sphere-api. `.env.example` points `VITE_SPHERE_API_URL` at http://localhost:3001 (the port the wallet-api dev stack's mock aggregator also uses); set it to `https://quest-api.staging.unicity.network` if you are not running sphere-api locally.

A plain copy of `.env.example` offers testnet2 only. Mainnet also needs `VITE_WALLET_API_URL_MAINNET`, `VITE_SUBSCRIPTION_ENABLED=true` and `VITE_MAINNET_ROLLOUT_ENABLED=true`; see [docs/DEVOPS-MAINNET.md](docs/DEVOPS-MAINNET.md).

### Commands

```bash
npm run dev               # Development server
npm run build             # TypeScript compile (tsc -b) + Vite production build
npm run preview           # Preview the production build
npm run lint              # ESLint
npm run typecheck:tests   # Type-check tests/ (tsconfig.test.json)
npm run test              # Vitest watch mode
npm run test:run          # Vitest single run
npm run test:e2e          # Playwright smoke; needs the wallet-api dev stack (see playwright.config.ts)
```

CI (`.github/workflows/ci.yml`) runs `lint`, `typecheck:tests`, `test:run` and `build` on every push and pull request. `test:e2e` is local only.

## Environment Variables

The variables a developer usually sets. `.env.example` covers the rest (paid plans, subscription mock, bridge return services, WalletConnect, local aggregator override) and explains each value.

| Variable | Purpose |
|---|---|
| `VITE_WALLET_API_URL` | wallet-api backend for testnet2 (the legacy single URL; `VITE_WALLET_API_URL_TESTNET2` wins when set). A relative value rides the dev proxy (see Backends). With no wallet-api URL for any network the wallet cannot start |
| `VITE_SPHERE_API_URL` | sphere-api: app directory, installed apps, announcements, maintenance status, page-view telemetry. Staging: `https://quest-api.staging.unicity.network` |
| `VITE_AGGREGATOR_API_KEY` | Aggregator key (`sk_...`) for test networks: required while `VITE_SUBSCRIPTION_ENABLED` is not `true`, ignored when it is. It ships in the bundle, so it is never a secret (`.env.example` carries the public testnet2 key). Mainnet never uses it: it requires subscriptions |
| `VITE_SUBSCRIPTION_ENABLED` | Exactly `true` turns on per-wallet subscription keys (required for mainnet) |
| `VITE_DEFAULT_NETWORK` | Network a wallet with no stored choice starts on; `testnet2` unless set (`src/config/network.ts`) |
| `VITE_WALLET_API_URL_TESTNET2` / `VITE_WALLET_API_URL_MAINNET` | Per-network wallet-api backends; a network without one is not offered |
| `VITE_MAINNET_ROLLOUT_ENABLED` | Exactly `true` lets the switcher offer mainnet |
| `VITE_SENTRY_DSN` | Error reporting. Unset, production builds use the DSN in `src/config/sentry.ts` and `npm run dev` does not report; an empty value at build time turns Sentry off |
| `VITE_DEV_PORTAL_URL` | Developer portal link target (default: the staging portal) |
| `VITE_WELCOME_DELAY_MS` | Delay before the welcome trigger DM (default 4000 ms) |
| `WALLET_API_PROXY_TARGET` | Where the dev/preview proxy sends `/wallet-api` (default http://127.0.0.1:3000) |
| `SSL_CERT_PATH` | Directory holding `fullchain.pem` and `privkey.pem`; dev server HTTPS turns on only when both files exist |
| `HMR_HOST` | Remote HMR host (optional) |
| `BASE_PATH` | Deployment base path (default `/`) |

## Deployments

- **Production and staging:** https://sphere.unicity.network and https://sphere.staging.unicity.network run the same Docker image. Every push to `main` builds it (`.github/workflows/docker-build.yml`) and deploys it to staging; production is promoted from the same image. `deploy/runtime-config.sh` writes each environment's URLs and flags into the bundle and into `/runtime-config.js` when the container starts. A CDN in front of the container must be invalidated after a value changes.
- **Branch previews:** every push publishes the branch to `https://unicity-sphere.github.io/sphere/<branch>/`, with any `/` in the branch name replaced by `-` (`.github/workflows/deploy-pages-branch.yml`). Previews are public and can switch to mainnet, where payments are real. The preview is removed when the branch is deleted.
- **Local container:** `docker compose up` builds the image and serves it on http://localhost:3010 against the staging backends.

## Tech Stack

- **React 19** + TypeScript 5.9, **Vite 7**
- **TanStack Query v5**: server state
- **Tailwind CSS 4**: styling
- **Framer Motion**: animations
- **React Router DOM v7**: routing
- **@unicitylabs/sphere-sdk** 0.19.2 (pinned exactly): identity and keys, payments through the wallet-api backend, Nostr DMs and Unicity IDs, NIP-29 group chat, and the Connect host
- **@unicitylabs/sphere-ui**: shared Unicity UI components and styles
- **@unicitylabs/bridge-core** / **bridge-plugin**: the bridge module
- **Sentry** (`@sentry/react`): error reporting
- **Vitest** + jsdom for unit tests, **Playwright** for the e2e smoke

## Project Structure

```
src/
├── index.html              # HTML entry point (served from src/ by a Vite plugin)
├── main.tsx                # App bootstrap, provider tree
├── instrument.ts           # Sentry init, the first import in main.tsx
├── App.tsx                 # Route definitions
├── sdk/                    # React adapter layer over sphere-sdk
│   ├── SphereProvider.tsx  # Sphere.init and provider composition (wallet-api, aggregator key)
│   ├── hooks/core/         # useSphere, useWalletStatus, useIdentity, useNametag, useSphereEvents, useRealtimeStatus
│   ├── hooks/payments/     # useTokens, useBalance, useAssets, useTransfer, useTransactionHistory, useNfts, useTopUp, ...
│   ├── hooks/comms/        # useSendDM
│   ├── hooks/subscription/ # usePlans, useCheckout, useUtilization, useSubscriptionKeyGuard
│   ├── subscription/       # subscription key storage and order polling
│   ├── walletLock/         # idle auto-lock, staying signed in across a reload
│   └── utils/              # format utilities
├── components/
│   ├── agents/             # Agent cards, IframeAgent, wallet-required blocker
│   ├── chat/               # DM, group chat, mini chat, hooks
│   ├── connect/            # Connect host: approval, intent and network-switch modals
│   ├── desktop/            # DesktopShell, DesktopLayout, TabBar, Taskbar, shortcuts
│   ├── layout/             # DashboardLayout, Header, Footer, status indicators
│   ├── marketplace/        # App directory cards, reviews, reports
│   ├── subscription/       # Plan cards and API key entry
│   ├── upgrade/            # Plan upgrade and downgrade flow
│   ├── wallet/             # L3 wallet view and modals, onboarding, shared (incl. NFTs), ui
│   └── ...                 # common, icons, splash, theme, tutorial, ui
├── modules/                # Wallet modules discovered by folder (bridge)
├── pages/                  # IntroPage, HomePage, AgentPage, ConnectPage; the rest lazy-loaded
├── hooks/                  # App-level hooks
├── contexts/               # ServicesProvider (group chat), AnnouncementsUIProvider
├── services/               # sphere-api clients (marketplace, user, announcements, telemetry), subscription gateway client
├── config/                 # agents, networks, wallet-api URLs, runtime config, subscriptions, Sentry, storage keys
├── lib/                    # TanStack Query client config
├── utils/                  # markdown, mentions, deep links, group invites, retry, ...
└── types/                  # TypeScript type definitions
tests/
├── unit/                   # Vitest (jsdom)
├── e2e/                    # Playwright smoke (needs the wallet-api dev stack)
└── support/                # Shared test fixtures and stubs
deploy/                     # nginx config and runtime-config.sh for the Docker image
docs/                       # DEVOPS-MAINNET.md, WALLET-MODULES.md, audit and subscription notes
```

## License

Copyright Unicity Labs. The source is public, but no open-source license is granted: the repository has no LICENSE file.
