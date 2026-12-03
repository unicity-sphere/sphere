import type { NetworkType } from '@unicitylabs/sphere-sdk';

/**
 * The block the inspector shows, as URL state: `?network=testnet2&shard=000&block=8464891`.
 *
 * A block number means nothing without its network and shard, so a link always
 * carries all three, and a link naming a network this deployment does not offer
 * is refused rather than opened on another network, where the same number is a
 * different block.
 *
 * A link can also name a commitment by its state ID, `&commitment=<stateId>`:
 * with its block, the inspector opens on that commitment; alone, the page first
 * finds the block that lists it.
 */
export interface BlockLink {
  readonly network: NetworkType;
  readonly shardId: string;
  readonly index: number;
  /** The commitment to open the block on: a state ID, 64 lower-case hex digits. */
  readonly stateId?: string;
}

export type BlockLinkState =
  | { readonly kind: 'none' }
  | { readonly kind: 'open'; readonly link: BlockLink }
  /** A commitment named without its block: the block is still to be found. */
  | { readonly kind: 'find'; readonly network: NetworkType; readonly stateId: string }
  | { readonly kind: 'invalid'; readonly reason: string };

const KNOWN: readonly NetworkType[] = ['testnet2', 'mainnet'];
/** `/config/shards` ids: v2 binary prefixes, or legacy numeric ids. */
const SHARD_ID = /^(?:[01]{1,16}|\d{1,6})$/;
const BLOCK_NUMBER = /^\d{1,16}$/;
/** A 3.x state ID: 32 bytes, as the gateway lists it. */
const STATE_ID = /^[0-9a-fA-F]{64}$/;

/** `testnet` is the legacy spelling of testnet2 (same gateway, same trust base); anything else unknown is `null`. */
export function canonicalNetwork(raw: string | null): NetworkType | null {
  if (raw === 'testnet') return 'testnet2';
  return KNOWN.find((n) => n === raw) ?? null;
}

export function parseBlockLink(params: URLSearchParams, offered: readonly NetworkType[], fallback: NetworkType): BlockLinkState {
  const shard = params.get('shard');
  const block = params.get('block');
  const commitment = params.get('commitment');
  if (shard === null && block === null && commitment === null) return { kind: 'none' };

  const rawNetwork = params.get('network');
  const network = rawNetwork === null ? fallback : canonicalNetwork(rawNetwork);
  if (network === null || !offered.includes(network)) {
    return { kind: 'invalid', reason: `This link is for ${rawNetwork ?? 'an unknown network'}, which this deployment doesn't offer.` };
  }
  if (commitment !== null && !STATE_ID.test(commitment)) {
    return { kind: 'invalid', reason: 'This link does not name a valid state ID.' };
  }
  const stateId = commitment?.toLowerCase();
  if (stateId !== undefined && shard === null && block === null) return { kind: 'find', network, stateId };

  if (shard === null || !SHARD_ID.test(shard)) {
    return { kind: 'invalid', reason: 'This link does not name a valid shard.' };
  }
  const index = block !== null && BLOCK_NUMBER.test(block) ? Number(block) : NaN;
  if (!Number.isSafeInteger(index)) {
    return { kind: 'invalid', reason: 'This link does not name a valid block number.' };
  }
  return { kind: 'open', link: { network, shardId: shard, index, ...(stateId !== undefined ? { stateId } : {}) } };
}

/** A copy of `params` that opens `link`, or closes the inspector when `link` is `null`. */
export function writeBlockLink(params: URLSearchParams, link: BlockLink | null): URLSearchParams {
  const next = new URLSearchParams(params);
  next.delete('commitment');
  if (link === null) {
    next.delete('shard');
    next.delete('block');
    return next;
  }
  next.set('network', link.network);
  next.set('shard', link.shardId);
  next.set('block', String(link.index));
  if (link.stateId !== undefined) next.set('commitment', link.stateId);
  return next;
}

/** A copy of `params` that opens the commitment of `stateId` on `network`, before its block is known. */
export function writeFindLink(params: URLSearchParams, network: NetworkType, stateId: string): URLSearchParams {
  const next = writeBlockLink(params, null);
  next.set('network', network);
  next.set('commitment', stateId);
  return next;
}

/**
 * A copy of `params` showing `network`. The open block, if any, is closed: its
 * number belongs to the network being left. The app's own network is the
 * default, so it is not written.
 */
export function withNetwork(params: URLSearchParams, network: NetworkType, appNetwork: NetworkType): URLSearchParams {
  const next = writeBlockLink(params, null);
  if (network === appNetwork) next.delete('network');
  else next.set('network', network);
  return next;
}

/**
 * The shard that owns `stateId`, out of the network's `/config/shards` ids: the
 * one whose prefix the state ID's bits start with, most significant bit first.
 * `null` when no listed shard owns it.
 *
 * The ids are v2 binary prefixes, or legacy numeric ids that carry their prefix
 * after a leading 1 bit (`2` and `3` own the states starting with 0 and 1).
 * Like `displayShardId`, the list as a whole decides which: a legacy list of
 * more than one shard always holds an id with a digit other than 0 and 1, so
 * `10` alone cannot tell, but `8, 9, 10, …` can. A lone shard owns every state.
 */
export function shardOfState(stateId: string, shardIds: readonly string[]): string | null {
  if (shardIds.length === 1) return shardIds[0];
  // Shard prefixes are at most 16 bits (SHARD_ID), so the first two bytes decide.
  const bits = Number.parseInt(stateId.slice(0, 4), 16).toString(2).padStart(16, '0');
  const binary = shardIds.every((id) => /^[01]+$/.test(id));
  const prefixOf = (id: string) => (binary ? id : Number(id).toString(2).slice(1));
  return shardIds.find((id) => bits.startsWith(prefixOf(id))) ?? null;
}
