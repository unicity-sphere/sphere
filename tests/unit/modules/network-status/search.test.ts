import { describe, it, expect } from 'vitest';
import { findBlock, parseSearch } from '@/modules/network-status/search';
import { GatewayError, type GatewayClient } from '@/modules/network-status/gatewayClient';
import type { RoundSummary } from '@/modules/network-status/types';

const STATE = '730ff9c816674315474cb75631a1883c7ee4f789c963cbb37493d54fca776e06';

describe('parseSearch', () => {
  it('is empty for blank input', () => {
    expect(parseSearch('')).toEqual({ kind: 'empty' });
    expect(parseSearch('   ')).toEqual({ kind: 'empty' });
  });

  it('reads digits as a block number, with the separators the page itself prints', () => {
    expect(parseSearch('9073358')).toEqual({ kind: 'block', index: 9073358 });
    expect(parseSearch(' 9,073,358 ')).toEqual({ kind: 'block', index: 9073358 });
    expect(parseSearch('#9,073,358')).toEqual({ kind: 'block', index: 9073358 });
    expect(parseSearch('9 073 358')).toEqual({ kind: 'block', index: 9073358 });
    expect(parseSearch('0')).toEqual({ kind: 'block', index: 0 });
  });

  it('reads 64 hex digits as a state ID, lower-cased', () => {
    expect(parseSearch(STATE)).toEqual({ kind: 'state', stateId: STATE });
    expect(parseSearch(` 0x${STATE.toUpperCase()} `)).toEqual({ kind: 'state', stateId: STATE });
  });

  it('reads 64 decimal digits as a state ID: far too long for a block number', () => {
    const digits = '1234567890'.repeat(6) + '1234';
    expect(parseSearch(digits)).toEqual({ kind: 'state', stateId: digits });
  });

  it('refuses a number no block can have, and partial or malformed state IDs, saying how far a hex string got', () => {
    expect(parseSearch('9007199254740992')).toEqual({ kind: 'invalid', hexDigits: 16 });
    expect(parseSearch('12345678901234567')).toEqual({ kind: 'invalid', hexDigits: 17 });
    expect(parseSearch('730ff9c8')).toEqual({ kind: 'invalid', hexDigits: 8 });
    expect(parseSearch(`${STATE}00`)).toEqual({ kind: 'invalid', hexDigits: 66 });
    expect(parseSearch('9,07,3358x')).toEqual({ kind: 'invalid', hexDigits: null });
    expect(parseSearch('block 5')).toEqual({ kind: 'invalid', hexDigits: null });
    expect(parseSearch('-5')).toEqual({ kind: 'invalid', hexDigits: null });
  });
});

function summary(shardId: string, index: number, totalCommitments: number): RoundSummary {
  return { shardId, index, createdAt: 1_700_000_000_000, totalCommitments, rootHash: 'aa', empty: totalCommitments === 0, seal: null };
}

function clientWith(shards: string[], getBlock: GatewayClient['getBlock']): GatewayClient {
  const unused = async () => {
    throw new Error('unused');
  };
  return {
    baseUrl: 'https://gateway.example',
    getShards: async () => shards,
    getBlock,
    getNetworkStatus: unused,
    getBlockDetail: unused,
    getBlockRecords: unused,
    getInclusionProof: unused,
    getRecordBlock: unused,
  };
}

describe('findBlock', () => {
  it('asks every shard for the block and reports each one: found, missing, or unreadable', async () => {
    const asked: string[] = [];
    const client = clientWith(['00', '01', '10', '11'], async (shardId, block) => {
      asked.push(`${shardId}:${block}`);
      if (shardId === '01') return null;
      if (shardId === '10') throw new GatewayError('timeout', 'get_block timed out');
      return summary(shardId, Number(block), shardId === '00' ? 3 : 0);
    });
    const result = await findBlock(client, 9073358);
    expect(asked.sort()).toEqual(['00:9073358', '01:9073358', '10:9073358', '11:9073358']);
    expect(result).toEqual([
      { shardId: '00', kind: 'found', block: summary('00', 9073358, 3) },
      { shardId: '01', kind: 'missing' },
      { shardId: '10', kind: 'error', message: 'get_block timed out' },
      { shardId: '11', kind: 'found', block: summary('11', 9073358, 0) },
    ]);
  });

  it('throws when the shard list cannot be read', async () => {
    const client = clientWith([], async () => null);
    client.getShards = async () => {
      throw new GatewayError('network', '/config/shards: offline');
    };
    await expect(findBlock(client, 5)).rejects.toThrow('/config/shards: offline');
  });

  it('passes the abort signal to every request', async () => {
    const controller = new AbortController();
    const signals: (AbortSignal | undefined)[] = [];
    const client = clientWith(['0', '1'], async (_shardId, _block, signal) => {
      signals.push(signal);
      return null;
    });
    client.getShards = async (signal) => {
      signals.push(signal);
      return ['0', '1'];
    };
    await findBlock(client, 5, controller.signal);
    expect(signals).toEqual([controller.signal, controller.signal, controller.signal]);
  });
});
