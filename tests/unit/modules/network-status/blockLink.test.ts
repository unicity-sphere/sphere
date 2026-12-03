import { describe, it, expect } from 'vitest';
import type { NetworkType } from '@unicitylabs/sphere-sdk';
import { canonicalNetwork, parseBlockLink, shardOfState, withNetwork, writeBlockLink } from '@/modules/network-status/blockLink';

const OFFERED: NetworkType[] = ['testnet2'];
const parse = (query: string, offered: NetworkType[] = OFFERED) => parseBlockLink(new URLSearchParams(query), offered, 'testnet2');
// A live testnet2 commitment: shard 011, block 9073358.
const STATE = '730ff9c816674315474cb75631a1883c7ee4f789c963cbb37493d54fca776e06';

describe('parseBlockLink', () => {
  it('is none without shard and block', () => {
    expect(parse('network=testnet2')).toEqual({ kind: 'none' });
    expect(parse('')).toEqual({ kind: 'none' });
  });

  it('opens a fully specified link', () => {
    expect(parse('network=testnet2&shard=000&block=8464891')).toEqual({
      kind: 'open',
      link: { network: 'testnet2', shardId: '000', index: 8464891 },
    });
  });

  it('reads the legacy testnet spelling as testnet2', () => {
    expect(parse('network=testnet&shard=000&block=1')).toEqual({ kind: 'open', link: { network: 'testnet2', shardId: '000', index: 1 } });
  });

  it('uses the fallback network when the link names none', () => {
    expect(parse('shard=01&block=7')).toEqual({ kind: 'open', link: { network: 'testnet2', shardId: '01', index: 7 } });
  });

  it('refuses a network this deployment does not offer instead of falling back', () => {
    const state = parse('network=mainnet&shard=00&block=5');
    expect(state.kind).toBe('invalid');
    expect(state.kind === 'invalid' && state.reason).toMatch(/mainnet/);
  });

  it('refuses an unknown network value', () => {
    expect(parse('network=devnet&shard=00&block=5').kind).toBe('invalid');
  });

  it('refuses a malformed shard', () => {
    expect(parse('network=testnet2&shard=all&block=5').kind).toBe('invalid');
    expect(parse('network=testnet2&block=5').kind).toBe('invalid');
  });

  it('refuses a block that is not a non-negative safe integer', () => {
    for (const block of ['-1', '1.5', 'latest', '', '99999999999999999999']) {
      expect(parse(`network=testnet2&shard=000&block=${block}`).kind, block).toBe('invalid');
    }
    expect(parse('network=testnet2&shard=000').kind).toBe('invalid');
  });
});

describe('parseBlockLink commitments', () => {
  it('a state ID alone asks to find its block, on the link’s network', () => {
    expect(parse(`network=testnet2&commitment=${STATE}`)).toEqual({ kind: 'find', network: 'testnet2', stateId: STATE });
    expect(parse(`commitment=${STATE}`)).toEqual({ kind: 'find', network: 'testnet2', stateId: STATE });
  });

  it('a state ID with its block opens that block on the commitment', () => {
    expect(parse(`network=testnet2&shard=011&block=9073358&commitment=${STATE}`)).toEqual({
      kind: 'open',
      link: { network: 'testnet2', shardId: '011', index: 9073358, stateId: STATE },
    });
  });

  it('reads an upper-case state ID in the lower-case form the gateway lists', () => {
    expect(parse(`commitment=${STATE.toUpperCase()}`)).toEqual({ kind: 'find', network: 'testnet2', stateId: STATE });
  });

  it('refuses anything but 32 bytes of hex, with or without a block', () => {
    for (const id of ['', 'xyz', STATE.slice(2), `${STATE}00`, `0000${STATE}`, `0x${STATE.slice(2)}`, `${STATE.slice(1)}g`]) {
      const alone = parse(`commitment=${id}`);
      expect(alone.kind, id).toBe('invalid');
      expect(alone.kind === 'invalid' && alone.reason, id).toMatch(/state ID/);
      expect(parse(`shard=011&block=9073358&commitment=${id}`).kind, id).toBe('invalid');
    }
  });

  it('refuses a state ID link for a network this deployment does not offer', () => {
    const state = parse(`network=mainnet&commitment=${STATE}`);
    expect(state.kind).toBe('invalid');
    expect(state.kind === 'invalid' && state.reason).toMatch(/mainnet/);
  });
});

describe('writeBlockLink', () => {
  it('writes the commitment of a link that names one, and drops it from one that does not', () => {
    const named = writeBlockLink(new URLSearchParams('x=1'), { network: 'testnet2', shardId: '011', index: 9073358, stateId: STATE });
    expect(named.toString()).toBe(`x=1&network=testnet2&shard=011&block=9073358&commitment=${STATE}`);
    expect(writeBlockLink(named, { network: 'testnet2', shardId: '011', index: 9073359 }).get('commitment')).toBeNull();
  });

  it('round-trips a commitment link through parseBlockLink', () => {
    const link = { network: 'testnet2' as const, shardId: '011', index: 9073358, stateId: STATE };
    expect(parse(writeBlockLink(new URLSearchParams(''), link).toString())).toEqual({ kind: 'open', link });
  });

  it('closing removes the commitment with the block', () => {
    expect(writeBlockLink(new URLSearchParams(`network=testnet2&commitment=${STATE}`), null).toString()).toBe('network=testnet2');
    expect(writeBlockLink(new URLSearchParams(`network=testnet2&shard=011&block=1&commitment=${STATE}`), null).toString()).toBe('network=testnet2');
  });

  it('always writes the network, even when it is the app network', () => {
    const next = writeBlockLink(new URLSearchParams(''), { network: 'testnet2', shardId: '000', index: 42 });
    expect(next.get('network')).toBe('testnet2');
    expect(next.get('shard')).toBe('000');
    expect(next.get('block')).toBe('42');
  });

  it('round-trips through parseBlockLink', () => {
    const link = { network: 'mainnet' as const, shardId: '11', index: 9578840 };
    expect(parseBlockLink(writeBlockLink(new URLSearchParams('x=1'), link), ['testnet2', 'mainnet'], 'testnet2')).toEqual({ kind: 'open', link });
  });

  it('closing removes shard and block, keeps everything else, and copies', () => {
    const params = new URLSearchParams('network=mainnet&shard=00&block=5&x=1');
    const next = writeBlockLink(params, null);
    expect(next.toString()).toBe('network=mainnet&x=1');
    expect(params.get('block')).toBe('5');
  });
});

describe('canonicalNetwork', () => {
  it('maps the alias and rejects unknown values', () => {
    expect(canonicalNetwork('testnet')).toBe('testnet2');
    expect(canonicalNetwork('testnet2')).toBe('testnet2');
    expect(canonicalNetwork('mainnet')).toBe('mainnet');
    expect(canonicalNetwork('devnet')).toBeNull();
    expect(canonicalNetwork(null)).toBeNull();
  });
});

describe('withNetwork', () => {
  it('switching network closes the block, whose number belongs to the old network', () => {
    const next = withNetwork(new URLSearchParams('network=testnet2&shard=000&block=5&x=1'), 'mainnet', 'testnet2');
    expect(next.toString()).toBe('network=mainnet&x=1');
  });

  it('switching network drops a commitment too: its state belongs to the old network', () => {
    expect(withNetwork(new URLSearchParams(`network=testnet2&commitment=${STATE}`), 'mainnet', 'testnet2').toString()).toBe('network=mainnet');
  });

  it('drops the network parameter when switching back to the app network', () => {
    expect(withNetwork(new URLSearchParams('network=mainnet&shard=00&block=5'), 'testnet2', 'testnet2').toString()).toBe('');
  });
});

describe('shardOfState', () => {
  const TESTNET2 = ['000', '001', '010', '011', '100', '101', '110', '111'];

  it('picks the shard whose prefix the state ID starts with, most significant bit first', () => {
    // 0x73 = 0111 0011: shard 011, not 110 as the low bits would give.
    expect(shardOfState(STATE, TESTNET2)).toBe('011');
    expect(shardOfState(`ff${STATE.slice(2)}`, TESTNET2)).toBe('111');
    expect(shardOfState(`00${STATE.slice(2)}`, TESTNET2)).toBe('000');
    expect(shardOfState(STATE, ['00', '01', '10', '11'])).toBe('01');
  });

  it('reads a prefix past the first byte', () => {
    const shards = ['0111001100001110', '0111001100001111'];
    expect(shardOfState(STATE, shards)).toBe('0111001100001111');
  });

  it('reads legacy numeric ids, whose leading 1 bit marks where the prefix starts', () => {
    expect(shardOfState(STATE, ['2', '3'])).toBe('2');
    expect(shardOfState(`ff${STATE.slice(2)}`, ['2', '3'])).toBe('3');
    expect(shardOfState(STATE, ['1'])).toBe('1');
  });

  it('is null when no listed shard owns the state', () => {
    expect(shardOfState(STATE, ['000', '001'])).toBeNull();
    expect(shardOfState(STATE, [])).toBeNull();
  });
});
