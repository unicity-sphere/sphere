import type { NetworkType } from '@unicitylabs/sphere-sdk';
import { shardOfState, type BlockLink } from './blockLink';
import type { GatewayClient, StateStatus } from './gatewayClient';

export type CommitmentLocation =
  | { readonly kind: 'found'; readonly link: BlockLink }
  /** Not in the certified state the gateway serves; `status` is what the aggregator says of it. */
  | { readonly kind: 'not-certified'; readonly status: Exclude<StateStatus, 'included'> }
  /**
   * No block named: an aggregator from before aggregator-go#277, or a lookup that failed on its side.
   * `status` is `included` when the gateway said the state is certified, `null` when it said nothing.
   */
  | { readonly kind: 'block-unnamed'; readonly status: 'included' | null }
  | { readonly kind: 'no-shard' };

/**
 * The block that lists the commitment of `stateId`, from one proof request: its
 * `includeStatus` answer names the block (`recordBlockNumber`), and the state
 * ID's leading bits name the shard. The block is an unauthenticated hint, so
 * the inspector confirms it by finding the state among that block's records,
 * then verifies the commitment's proof. A gateway failure is thrown.
 */
export async function findCommitment(client: GatewayClient, network: NetworkType, stateId: string, signal?: AbortSignal): Promise<CommitmentLocation> {
  const [shards, lookup] = await Promise.all([client.getShards(signal), client.getRecordBlock(stateId, signal)]);
  if (lookup.block === null) {
    return lookup.status === 'included' || lookup.status === null ? { kind: 'block-unnamed', status: lookup.status } : { kind: 'not-certified', status: lookup.status };
  }
  const shardId = shardOfState(stateId, shards);
  if (shardId === null) return { kind: 'no-shard' };
  return { kind: 'found', link: { network, shardId, index: lookup.block, stateId } };
}
