import { describe, it, expect, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { NetworkSearch } from '@/components/network/NetworkSearch';
import { GatewayError, type GatewayClient } from '@/modules/network-status/gatewayClient';
import type { RoundSummary } from '@/modules/network-status/types';

const STATE = '730ff9c816674315474cb75631a1883c7ee4f789c963cbb37493d54fca776e06';
const HOUR = 3_600_000;

function summary(shardId: string, index: number, totalCommitments: number, ageMs = 20 * HOUR): RoundSummary {
  return { shardId, index, createdAt: Date.now() - ageMs, totalCommitments, rootHash: 'aa', empty: totalCommitments === 0, seal: null };
}

function clientWith(shards: string[], getBlock: GatewayClient['getBlock']): GatewayClient {
  const unused = async () => {
    throw new Error('unused');
  };
  return {
    baseUrl: 'https://gateway.example',
    getShards: vi.fn(async () => shards),
    getBlock: vi.fn(getBlock),
    getNetworkStatus: unused,
    getBlockDetail: unused,
    getBlockRecords: unused,
    getInclusionProof: unused,
    getRecordBlock: unused,
  };
}

function renderSearch(client: GatewayClient, newestIndex: number | null = 9154961) {
  const onOpenBlock = vi.fn();
  const onFindState = vi.fn();
  render(
    <div>
      <button type="button">elsewhere</button>
      <NetworkSearch client={client} newestIndex={newestIndex} hrefFor={(shardId, index) => `?shard=${shardId}&block=${index}`} onOpenBlock={onOpenBlock} onFindState={onFindState} />
    </div>,
  );
  return { onOpenBlock, onFindState };
}

function open() {
  fireEvent.click(screen.getByRole('button', { name: 'Search blocks and state IDs' }));
  return screen.getByRole('searchbox', { name: 'Block number or state ID' });
}

function search(text: string) {
  const field = screen.getByRole('searchbox', { name: 'Block number or state ID' });
  fireEvent.change(field, { target: { value: text } });
  fireEvent.submit(screen.getByRole('search'));
}

const noBlocks = () => clientWith(['00', '01', '10', '11'], async () => null);

describe('NetworkSearch', () => {
  it('is a lens until clicked; then a focused field, which Escape folds back into the lens', () => {
    renderSearch(noBlocks());
    expect(screen.queryByRole('searchbox')).toBeNull();
    const lens = screen.getByRole('button', { name: 'Search blocks and state IDs' });
    expect(lens.getAttribute('aria-expanded')).toBe('false');
    const field = open();
    expect(document.activeElement).toBe(field);
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(screen.queryByRole('searchbox')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Search blocks and state IDs' }));
  });

  it('Escape folds it from a result row too', async () => {
    const client = clientWith(['00', '01'], async (shardId, block) => summary(shardId, Number(block), 0));
    renderSearch(client);
    open();
    search('5');
    await screen.findByText('Block 5 is on all 2 shards');
    const row = screen.getAllByRole('link')[1];
    row.focus();
    fireEvent.keyDown(row, { key: 'Escape' });
    expect(screen.queryByRole('searchbox')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Search blocks and state IDs' }));
  });

  it('the close button folds it back too', () => {
    renderSearch(noBlocks());
    open();
    fireEvent.click(screen.getByRole('button', { name: 'Close search' }));
    expect(screen.queryByRole('searchbox')).toBeNull();
  });

  it('says what the input is while it is typed', () => {
    renderSearch(noBlocks());
    const field = open();
    fireEvent.change(field, { target: { value: '9,073,358' } });
    expect(screen.getByText('Block')).toBeTruthy();
    fireEvent.change(field, { target: { value: STATE } });
    expect(screen.getByText('State ID')).toBeTruthy();
    fireEvent.change(field, { target: { value: '730ff9c8' } });
    expect(screen.getByText('Not a block number or state ID (8 of 64 hex digits)')).toBeTruthy();
    fireEvent.change(field, { target: { value: 'hello' } });
    expect(screen.getByText('Not a block number or state ID')).toBeTruthy();
  });

  it('does nothing on Enter for input that is neither', () => {
    const client = noBlocks();
    const { onFindState, onOpenBlock } = renderSearch(client);
    open();
    search('730ff9c8');
    expect(client.getShards).not.toHaveBeenCalled();
    expect(onFindState).not.toHaveBeenCalled();
    expect(onOpenBlock).not.toHaveBeenCalled();
  });

  it('sends a state ID straight to its commitment, lower-cased', () => {
    const client = noBlocks();
    const { onFindState } = renderSearch(client);
    open();
    search(STATE.toUpperCase());
    expect(onFindState).toHaveBeenCalledWith(STATE);
    expect(client.getShards).not.toHaveBeenCalled();
  });

  it('lists every shard that has the block, with its commitments and age, as links to it', async () => {
    const client = clientWith(['00', '01', '10', '11'], async (shardId, block) => {
      if (shardId === '10') return null;
      return summary(shardId, Number(block), { '00': 3, '01': 0, '11': 1 }[shardId] ?? 0);
    });
    const { onOpenBlock } = renderSearch(client);
    open();
    search('9,073,358');
    expect(await screen.findByText('Block 9,073,358 is on 3 of 4 shards')).toBeTruthy();
    const rows = screen.getAllByRole('link');
    expect(rows.map((r) => r.getAttribute('href'))).toEqual(['?shard=00&block=9073358', '?shard=01&block=9073358', '?shard=11&block=9073358']);
    expect(rows.map((r) => r.textContent)).toEqual(['Shard 03 commitments20 h ago', 'Shard 1empty20 h ago', 'Shard 31 commitment20 h ago']);
    fireEvent.click(rows[2]);
    expect(onOpenBlock).toHaveBeenCalledWith('11', 9073358);
  });

  it('says so when every shard has the block', async () => {
    const client = clientWith(['00', '01'], async (shardId, block) => summary(shardId, Number(block), 0));
    renderSearch(client);
    open();
    search('5');
    expect(await screen.findByText('Block 5 is on all 2 shards')).toBeTruthy();
  });

  it('opens the block directly when only one shard has it', async () => {
    const client = clientWith(['00', '01'], async (shardId, block) => (shardId === '01' ? summary(shardId, Number(block), 2) : null));
    const { onOpenBlock } = renderSearch(client);
    open();
    search('9073358');
    await vi.waitFor(() => expect(onOpenBlock).toHaveBeenCalledWith('01', 9073358));
  });

  it('says when no shard has reached the block yet, naming the newest', async () => {
    renderSearch(noBlocks(), 9154961);
    open();
    search('99999999');
    expect(await screen.findByText('No shard has reached block 99,999,999 yet. The newest is #9,154,961.')).toBeTruthy();
  });

  it('says when no shard has a block below the newest', async () => {
    renderSearch(noBlocks(), 9154961);
    open();
    search('0');
    expect(await screen.findByText('No shard has block 0.')).toBeTruthy();
  });

  it('lists a shard it could not read, and then does not open the one shard that has the block', async () => {
    const client = clientWith(['00', '01'], async (shardId, block) => {
      if (shardId === '00') throw new GatewayError('timeout', 'get_block timed out');
      return summary(shardId, Number(block), 2);
    });
    const { onOpenBlock } = renderSearch(client);
    open();
    search('9073358');
    expect(await screen.findByText('Block 9,073,358 is on 1 of 2 shards; 1 couldn’t be read')).toBeTruthy();
    const rows = screen.getAllByRole('link');
    expect(rows.map((r) => r.textContent)).toEqual(['Shard 0couldn’t load: get_block timed out', 'Shard 12 commitments20 h ago']);
    expect(onOpenBlock).not.toHaveBeenCalled();
  });

  it('says when the gateway cannot be reached, and retries', async () => {
    const client = clientWith(['00', '01'], async (shardId, block) => summary(shardId, Number(block), 0));
    vi.mocked(client.getShards).mockRejectedValueOnce(new GatewayError('network', '/config/shards: offline'));
    renderSearch(client);
    open();
    search('5');
    expect(await screen.findByText('Couldn’t reach the gateway: /config/shards: offline')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Block 5 is on all 2 shards')).toBeTruthy();
  });

  it('typing again clears the results of the last search', async () => {
    const client = clientWith(['00', '01'], async (shardId, block) => summary(shardId, Number(block), 0));
    renderSearch(client);
    const field = open();
    search('5');
    await screen.findByText('Block 5 is on all 2 shards');
    fireEvent.change(field, { target: { value: '56' } });
    expect(screen.queryByText('Block 5 is on all 2 shards')).toBeNull();
    expect(screen.queryAllByRole('link')).toEqual([]);
  });

  it('drops the answer to an earlier search that arrives after a later one', async () => {
    const first: ((value: RoundSummary | null) => void)[] = [];
    const client = clientWith(['00', '01'], (shardId, block) =>
      block === 1 ? new Promise((resolve) => first.push(resolve)) : Promise.resolve(summary(shardId, Number(block), 0)),
    );
    const { onOpenBlock } = renderSearch(client);
    open();
    search('1');
    await vi.waitFor(() => expect(first).toHaveLength(2));
    search('2');
    expect(await screen.findByText('Block 2 is on all 2 shards')).toBeTruthy();
    await act(async () => {
      first[0](null);
      first[1](summary('01', 1, 4));
    });
    expect(screen.getByText('Block 2 is on all 2 shards')).toBeTruthy();
    expect(screen.queryByText(/Block 1/)).toBeNull();
    expect(onOpenBlock).not.toHaveBeenCalled();
  });

  it('a click outside hides the results, and folds the field when it is empty', async () => {
    const client = clientWith(['00', '01'], async (shardId, block) => summary(shardId, Number(block), 0));
    renderSearch(client);
    const field = open();
    search('5');
    await screen.findByText('Block 5 is on all 2 shards');
    fireEvent.pointerDown(screen.getByRole('button', { name: 'elsewhere' }));
    expect(screen.queryByText('Block 5 is on all 2 shards')).toBeNull();
    expect(screen.getByRole('searchbox')).toBe(field);
    fireEvent.change(field, { target: { value: '' } });
    fireEvent.pointerDown(screen.getByRole('button', { name: 'elsewhere' }));
    expect(screen.queryByRole('searchbox')).toBeNull();
  });
});
