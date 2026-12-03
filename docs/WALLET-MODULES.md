# Wallet modules

A wallet module is an optional feature the wallet discovers at build time and
that can be removed by deleting one folder. The core knows the *contract*, not
the modules: nothing outside `src/modules/<name>/` imports a module, and
`tests/unit/modules/isolation.test.ts` enforces it for the bridge module (a new
module should add its own folder and packages to that test).

```
src/modules/
├── types.ts          the contract (WalletModule, WalletModuleAction, CoinPresentation, TokenHold)
├── registry.ts       import.meta.glob('./*/module.ts') + the lookups the core calls
│                     (moduleTokenPlugins, describeCoin, moduleAssetView,
│                      moduleTokenView, moduleTokenHold, moduleActions)
└── bridge/           one module: bridging external assets in and out
    ├── module.ts     default export: the WalletModule
    ├── assets/       one folder per bridgeable asset (its own plugin seam, see below)
    └── …
```

## What a module can contribute

| Hook | Where the core uses it |
|---|---|
| `tokenPlugins()` | `SphereProvider` passes them to every `Sphere.init({ plugins })`, so the SDK verifies the module's token types (a bridged token is checked against its source-chain lock). |
| `describeCoin(coinId)` | `useAssets` and `useTokens` pass every asset and token the token registry does not define through `moduleAssetView` / `moduleTokenView` (`src/modules/registry.ts`), so such a coin still gets a symbol, a name, decimals and, for an asset without a price, the module's reference price (an unverified one gets the symbol and decimals only). `L3WalletView` adds the presentation's badge to asset rows. `TransactionHistoryModal` asks it for every MINT row: when the presentation has a `sourceChain` (the bridge module sets it; a `badge` alone does not count), that mint is a bridge-in, shown as "Bridged in" from that chain instead of "Received". |
| `tokenHold(token, ctx)` | Asked before a token may be sent: `refuseHeldSources` (`src/sdk/holdGate.ts`) refuses a send, or a payment-request payment, that could spend a held token (a whole-token send of it, or any amount of its coin while one of the coin's verified tokens is held), and `useTokenHolds` shows the hold on the token's row in `L3WalletView`. A returned reason (the bridge module's is e.g. "Settling on Ethereum, about 3 min left" while the source-chain lock is not final) is the refusal's wording, and the refusal lasts until the module stops holding the token. |
| `actions` | `ModuleActions` renders one button per action under the built-in Top Up / Swap / Send, and mounts the action's `Screen` (a `WalletScreen`, like the built-in modals). `isAvailable(network)` hides an action where it makes no sense. |

Adding a module: create `src/modules/<name>/module.ts` with a default export.
Removing one: delete the folder. Nothing else changes.

## The bridge module and its assets

The bridge module is itself pluggable. A bridgeable asset lives in
`src/modules/bridge/assets/<name>/index.ts` and default-exports a
`BridgeAssetProvider` whose `load()` returns `BridgeAsset`s. The screen and the
deposit flow (`bridgeIn.ts`) work on `BridgeAsset` alone and name no chain:

- **the token plugin**: the strict mint-reason verifier the wallet registers;
- **the wallet options** (`wallets()`): the ways to sign on the source chain,
  read on each render because an Ethereum wallet announces itself through
  EIP-6963 and may arrive after the asset loaded. The Ethereum asset lists every
  announced wallet by name and icon, or the legacy `window.ethereum` as
  "Browser wallet" when nothing announced itself. Where the deployment names a
  Reown project (`WALLETCONNECT_PROJECT_ID`, or `VITE_WALLETCONNECT_PROJECT_ID`
  in a build), it adds WalletConnect last, for wallet apps on a phone: a QR code
  on a desktop, a link to the app on the phone. Its provider loads only when
  picked; a session that leaves out the asset's chain, or belongs to Safe, is
  ended and refused. A stored session the provider restores without the
  methods it routes to the wallet (the tab reloaded while the user approved in
  the wallet app) is ended when the provider loads, and the next connect pairs
  again. An option with a session (`connected()`) can end it
  (`disconnect()`), and the form then offers "Disconnect";
- **the deposit wiring** per wallet option (`open()`): a `ChainWallet` that
  signs, a `ReceiptReader` for the node, and the chain's `BridgeSourceAdapter`
  from `@unicitylabs/bridge-core`, which turns "deposit X for this recipient"
  into opaque steps and builds the Unicity mint request;
- **presentation**: explorer links and address rules;
- **`chain`**: the source chain as the picker shows it (family name, network
  name, testnet flag); assets sharing a chain id are grouped under one entry;
- **`out`** (optional): the assets-out side. `fee` asks the return service what
  it takes from each burned token, `reasonFor` builds the canonical return
  reason for an amount and a destination with that fee written in, `valueOf`
  reads what a token holds of the asset from its genesis data, `identify`
  reads a burned blob back (its nullifier, destination, amount and fee, or
  `null` when the blob is not this asset's), and `returns` is the return
  service that proves the burn and releases the funds. `payout`, when the vault
  credits payouts, reads what the vault owes an account and confirms a collect
  once it is mined. The vault keeps one balance per account, and a collect takes
  all of it, so the Returns list offers one collect per account it released to
  (`payout.account` gives two spellings of one account the same key), through
  the wallet option the user picks. An asset without `out`
  is offered for bridging in only.
- **`networks`**: which Unicity networks the asset may be bridged into (a
  testnet vault serves test networks only).

The screen walks direction, then asset and network (one list), then the form,
and shows every step even with a single option, so what is supported is
visible rather than implied.
Bridging in ends with an amount and the wallet that signs the deposit;
bridging out ends with the tokens to burn (each whole) and the destination
address. The first step lists what is in flight: deposits signed but not yet
minted, with Resume, and burns waiting for their release, with the return
service's status for each.

Two asset folders exist, both built on `@unicitylabs/bridge-plugin`.
`assets/evm-usdc/` is the live one: USDC on Ethereum Sepolia, offered on test
networks only, with bridge-out where the deployment names a return service.
`assets/tron-usdt/` (USDT on Tron Nile) is paused: its manifest carries a
`disabledReason` (Tron cannot run the proof verification within its CPU limit),
so `bridgeAssetsFor()` leaves it out and it is not offered, though its tokens
still display. A further asset on a supported family is another manifest; a new
family is another folder implementing the same interfaces. A provider whose
manifest fails its integrity pin is logged and skipped; the wallet starts
without it.

### Money-safety rules the flow keeps

- The recovery record (salt, recipient commitment, token id) is written
  **before** anything is signed; if it cannot be written the flow refuses to
  sign. A lock whose salt was lost could never be minted.
- Account and network are pinned at connect and re-checked before every
  signature; a wrong network blocks before any signing.
- What the account holds of the asset on the source chain is read right after
  connect; an amount above it stops with "Not enough USDC in the wallet." before
  anything is signed or recorded, so no approval is paid for a lock that cannot
  follow.
- A reverted lock marks the record failed; a mint that fails after a confirmed
  lock keeps the record, and the screen offers **Resume**, which decodes the
  landed lock and mints without signing anything.
- A lock the wallet asked for but never saw a transaction id for is discarded
  only on a refusal in the extension (error 4001), which comes before any
  signature. Every other error keeps the record: a node error can arrive after
  the broadcast, and a deleted record loses the salt the mint needs.
- Such a record shows when it was started and from which account, with an
  explorer link, and the wallet asks the chain about the lock (`findLock`, reads
  only, repeated while the row is open): the vault says whether the deposit's
  token id is locked, the `Lock` events give the transaction, and the account's
  pending nonce says whether one is still in flight. A found lock is written
  into the record and resumed like any other; the row says when the chain has no
  such lock, or why it cannot tell yet, keeps the discard confirmation either
  way, and still takes a pasted transaction id.
- The depositor's own mint runs at zero confirmations (it witnessed its lock);
  every other wallet re-verifies under the asset's `confirmations`.
- Bridging out burns first and records second, in that order on purpose: the
  burned blob is the claim on the vault and the only copy of it. `burnForReturn`
  hands the blob to the module's store and releases the wallet's retained copy
  only once the record is written; if writing fails the wallet keeps the blob and
  `recoverBurns` turns it into a record on the next wallet start. Only then is
  the blob sent to the return service, which may fail freely: the service is
  idempotent on the burn's nullifier, the record is resubmitted on the next
  sync, and a service that restarted (it holds nothing durable) is resent the
  blob when it no longer knows the return id. A refusal the service marks as
  not recoverable ends the return as failed, with the blob still in the record.
- A burn's reason must name the burned token's exact value: the prover releases
  nothing else, and its refusal comes after the burn. The amount on the form
  comes from the wallet's token list, which wallet-api serves, so before building
  the reason the flow reads the value from the token's own genesis data
  (`valueOf`: the bridge's wallet value format and coin id, the fields the prover
  reads). A token whose value cannot be read, or differs from the amount shown,
  is not burned.
- The return service's fee comes out of the released amount and is fixed by the
  burn, so every check on it runs before the burn. The form shows the fee the
  service quotes; the burn is made only if the quote fetched at that moment is
  no higher than the one shown, no higher than the asset's cap in code, leaves
  something of the token, is paid to the pinned account when one is set, and
  parses as a 20-byte recipient, a whole amount and a future deadline. A reason
  the service would refuse or no proof could cover would leave a burned token
  nobody releases, so a service that does not answer `/fees` means no burn.
- An open return cannot be dismissed; a finished one can.

### Development links

`package.json` pins published versions: `@unicitylabs/sphere-sdk` 0.19.2,
`@unicitylabs/bridge-core` 0.2.0, `@unicitylabs/bridge-plugin` 0.2.0. To
develop the SDK's token-plugin seam and the bridge together, point them at
sibling checkouts (`file:`) on a branch only, and revert before merge.
`tests/unit/dependency-hygiene.test.ts` fails only if a bridge package stays
linked once the SDK is back on a published version; it does not catch all three
left linked. `vite.config.ts` dedupes `@unicitylabs/state-transition-sdk` so
linked packages and the SDK share one runtime copy.

Each deployment has a return service of its own, which refuses any other
deployment's burns (`config_hash_mismatch`). The wallet learns it from the
deployment's config, never from code: an asset without one is offered for
bridging in only, so no token is burned with nowhere to send it.
- Sepolia USDC reads `BRIDGE_RETURN_SERVICE_URL_SEPOLIA_USDC` from the
  container's runtime config (`deploy/runtime-config.sh`, set by sphere-infra on
  staging and prod), else `VITE_BRIDGE_RETURN_SERVICE_URL_SEPOLIA_USDC` from the
  build (the Pages preview, local builds). A container that leaves it empty offers
  bridging in only, whatever the build baked. The deployed service,
  `https://bridge-usdce.testnet.unicity.network`, checks burns against the
  testnet2 trust base; the asset is offered on test networks only, so a mainnet
  session never posts there.
- Tron Nile USDT has no deployed service; a local build can name one with
  `VITE_BRIDGE_RETURN_SERVICE_URL_NILE_USDT`.
- `BRIDGE_RETURN_FEE_RECIPIENT_SEPOLIA_USDC` names the one account a Sepolia
  USDC return fee may be paid to; it must match the service's
  `BRIDGE_RETURN_FEE_RECIPIENT`. It is read from the same places as the service
  URL: the container's runtime config, else
  `VITE_BRIDGE_RETURN_FEE_RECIPIENT_SEPOLIA_USDC` from the build. A container
  that leaves it empty names no account, whatever the build baked. Unset, the
  account the service names is paid.

`vite.config.ts` refuses the single `VITE_BRIDGE_RETURN_SERVICE_URL` these
replace, which would otherwise be ignored silently.
