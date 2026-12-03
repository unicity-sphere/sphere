import { describe, it, expect } from 'vitest';
import { GatewayError, type GatewayClient, type RecordLookup } from '@/modules/network-status/gatewayClient';
import { findCommitment } from '@/modules/network-status/findCommitment';

// A live testnet2 commitment: shard 011, block 9073358.
const STATE = '730ff9c816674315474cb75631a1883c7ee4f789c963cbb37493d54fca776e06';
const TESTNET2 = ['000', '001', '010', '011', '100', '101', '110', '111'];

function client(lookup: RecordLookup | Error, shards: readonly string[] | Error = TESTNET2) {
  const calls: string[] = [];
  const fake: GatewayClient = {
    baseUrl: 'https://gateway.test',
    getShards: async () => {
      calls.push('shards');
      if (shards instanceof Error) throw shards;
      return [...shards];
    },
    getBlock: async () => null,
    getBlockDetail: async () => null,
    getBlockRecords: async () => [],
    getInclusionProof: async () => '',
    getNetworkStatus: async () => null,
    getRecordBlock: async (stateId) => {
      calls.push(`lookup:${stateId}`);
      if (lookup instanceof Error) throw lookup;
      return lookup;
    },
  };
  return { fake, calls };
}

describe('findCommitment', () => {
  it('finds the block that lists the state, on the shard its ID starts with', async () => {
    const { fake, calls } = client({ status: 'included', block: 9073358 });
    expect(await findCommitment(fake, 'testnet2', STATE)).toEqual({
      kind: 'found',
      link: { network: 'testnet2', shardId: '011', index: 9073358, stateId: STATE },
    });
    expect(calls.sort()).toEqual([`lookup:${STATE}`, 'shards']);
  });

  it('reports a state that is not certified, with what the gateway said of it', async () => {
    for (const status of ['pending', 'expired', 'unknown'] as const) {
      expect(await findCommitment(client({ status, block: null }).fake, 'testnet2', STATE)).toEqual({ kind: 'not-certified', status });
    }
  });

  it('keeps a certified state whose block the gateway does not name apart from one that is not certified', async () => {
    expect(await findCommitment(client({ status: 'included', block: null }).fake, 'testnet2', STATE)).toEqual({ kind: 'block-unnamed', status: 'included' });
    // A gateway that ignores includeStatus says neither.
    expect(await findCommitment(client({ status: null, block: null }).fake, 'testnet2', STATE)).toEqual({ kind: 'block-unnamed', status: null });
  });

  it('says so when no listed shard owns the state', async () => {
    expect(await findCommitment(client({ status: 'included', block: 1 }, ['000', '001']).fake, 'testnet2', STATE)).toEqual({ kind: 'no-shard' });
  });

  it('lets a gateway failure through, for the caller to offer a retry', async () => {
    await expect(findCommitment(client(new GatewayError('timeout', 'timed out')).fake, 'testnet2', STATE)).rejects.toMatchObject({ kind: 'timeout' });
    await expect(findCommitment(client({ status: 'included', block: 1 }, new GatewayError('http', 'HTTP 502')).fake, 'testnet2', STATE)).rejects.toMatchObject({
      kind: 'http',
    });
  });
});
