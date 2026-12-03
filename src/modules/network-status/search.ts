import type { GatewayClient } from './gatewayClient';
import { messageOf } from './errors';
import type { RoundSummary } from './types';

/**
 * What the network page's search field holds. The two kinds cannot be confused:
 * a block number is at most 16 decimal digits (a safe integer), a state ID is
 * exactly 64 hex digits, so even a state ID written only in decimal digits is
 * far too long to read as a block.
 */
export type SearchQuery =
  | { readonly kind: 'empty' }
  | { readonly kind: 'block'; readonly index: number }
  | { readonly kind: 'state'; readonly stateId: string }
  /** `hexDigits`: how long the input is when it is all hex, so a state ID being typed can say how far it got; otherwise `null`. */
  | { readonly kind: 'invalid'; readonly hexDigits: number | null };

/** Digits, optionally grouped the way the page prints them (`#9,073,358`) or with spaces. */
const BLOCK_INPUT = /^#?\d[\d,\s_]*$/;
const HEX = /^[0-9a-fA-F]+$/;

export function parseSearch(raw: string): SearchQuery {
  const text = raw.trim();
  if (text === '') return { kind: 'empty' };
  if (BLOCK_INPUT.test(text)) {
    const digits = text.replace(/\D/g, '');
    const index = Number(digits);
    if (digits.length <= 16 && Number.isSafeInteger(index)) return { kind: 'block', index };
  }
  const hex = text.replace(/^0x/i, '');
  if (!HEX.test(hex)) return { kind: 'invalid', hexDigits: null };
  if (hex.length === 64) return { kind: 'state', stateId: hex.toLowerCase() };
  return { kind: 'invalid', hexDigits: hex.length };
}

/** One shard's answer for a block number. */
export type ShardBlock =
  | { readonly shardId: string; readonly kind: 'found'; readonly block: RoundSummary }
  | { readonly shardId: string; readonly kind: 'missing' }
  | { readonly shardId: string; readonly kind: 'error'; readonly message: string };

/**
 * Block `index` on every shard of the network, in `/config/shards` order. Every
 * shard numbers its own blocks, so one number can name a block on each of them.
 * A failed shard is reported, not thrown; a shard list that cannot be read is.
 */
export async function findBlock(client: GatewayClient, index: number, signal?: AbortSignal): Promise<ShardBlock[]> {
  const shards = await client.getShards(signal);
  const answers = await Promise.allSettled(shards.map((shardId) => client.getBlock(shardId, index, signal)));
  return shards.map((shardId, i): ShardBlock => {
    const answer = answers[i];
    if (answer.status === 'rejected') return { shardId, kind: 'error', message: messageOf(answer.reason) };
    return answer.value ? { shardId, kind: 'found', block: answer.value } : { shardId, kind: 'missing' };
  });
}
