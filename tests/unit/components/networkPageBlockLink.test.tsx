import { beforeAll, describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { NetworkPage } from '@/pages/NetworkPage';
import { RoundStore } from '@/modules/network-status/roundStore';
import { GatewayError, parseBlockDetail, type GatewayClient, type RecordLookup } from '@/modules/network-status/gatewayClient';
import type { RoundSummary } from '@/modules/network-status/types';
import emptyFixture from '../modules/network-status/fixtures/inspect_empty_block_testnet2.json';

const calls: string[] = [];
// A live testnet2 commitment: shard 011, block 9073358.
const STATE = '730ff9c816674315474cb75631a1883c7ee4f789c963cbb37493d54fca776e06';
const lookups: (() => RecordLookup)[] = [];
// What `get_block` answers for the search; the live view's feed is mocked out below.
let summaryOf: (shardId: string, index: number) => RoundSummary | null = () => null;

// The canvas and the uPlot charts need browser APIs jsdom lacks; this suite is about the URL.
vi.mock('@/components/network/BeatCanvas', () => ({ BeatCanvas: () => null }));
vi.mock('@/components/network/SessionCharts', () => ({ SessionCharts: () => null }));

beforeAll(() => {
  window.matchMedia ??= ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  })) as typeof window.matchMedia;
});

vi.mock('@/modules/network-status/useNetworkStatus', () => ({
  useNetworkStatus: () => {
    const store = new RoundStore({ now: () => 0 });
    return { store, snapshot: store.getSnapshot(), source: 'polling' };
  },
}));

vi.mock('@/modules/network-status/gatewayClient', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/modules/network-status/gatewayClient')>();
  return {
    ...actual,
    createGatewayClient: (baseUrl: string): GatewayClient => ({
      baseUrl,
      getShards: async () => ['000', '001', '010', '011', '100', '101', '110', '111'],
      getBlock: async (shardId, block) => {
        calls.push(`summary:${shardId}:${block}`);
        return typeof block === 'number' ? summaryOf(shardId, block) : null;
      },
      getNetworkStatus: async () => null,
      getBlockDetail: async (shardId, index) => {
        calls.push(`block:${baseUrl}:${shardId}:${index}`);
        return actual.parseBlockDetail(emptyFixture.result, shardId);
      },
      getBlockRecords: async () => [],
      getInclusionProof: async () => '',
      getRecordBlock: async (stateId) => {
        calls.push(`lookup:${baseUrl}:${stateId}`);
        const next = lookups.shift();
        if (!next) throw new Error('unexpected lookup');
        return next();
      },
    }),
  };
});

vi.mock('@/modules/network-status/verify/trustBase', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/modules/network-status/verify/trustBase')>();
  const json = (await import('../modules/network-status/fixtures/trustbase_testnet2.json')).default;
  const context = actual.verifyContextFromJson(json);
  return { ...actual, loadTrustBase: async () => context };
});

function Location() {
  const location = useLocation();
  return <output data-testid="location">{location.search}</output>;
}

function renderAt(url: string, container?: HTMLElement) {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route
          path="/network"
          element={
            <>
              <NetworkPage />
              <Location />
            </>
          }
        />
      </Routes>
    </MemoryRouter>,
    container ? { container } : undefined,
  );
}

describe('NetworkPage block links', () => {
  it('opens the block a link names, on the link’s network', async () => {
    calls.length = 0;
    renderAt('/network?network=testnet2&shard=000&block=8464890');
    expect(await screen.findByRole('dialog')).toBeTruthy();
    expect(await screen.findByRole('heading', { name: /Shard 0 · Block #8,464,890/ })).toBeTruthy();
    // The heading is painted before the inspector's fetch effect runs: wait for the fetch, don't race it.
    await vi.waitFor(() => expect(calls).toEqual([expect.stringMatching(/testnet2\.unicity\.network.*:000:8464890$/)]));
    void parseBlockDetail;
  });

  it('explains a link for a network it does not offer and fetches nothing', async () => {
    calls.length = 0;
    renderAt('/network?network=devnet&shard=00&block=5');
    expect(await screen.findByText(/This link is for devnet, which this deployment doesn't offer/)).toBeTruthy();
    expect(calls).toEqual([]);
  });

  it('closing removes the block from the URL and keeps the network', async () => {
    renderAt('/network?network=testnet2&shard=000&block=8464890');
    await screen.findByRole('dialog');
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByTestId('location').textContent).toBe('?network=testnet2');
  });

  it('a state ID link finds the commitment’s block and opens it on that commitment', async () => {
    calls.length = 0;
    lookups.splice(0, lookups.length, () => ({ status: 'included', block: 9073358 }));
    renderAt(`/network?network=testnet2&commitment=${STATE}`);
    expect(await screen.findByRole('heading', { name: /Shard 3 · Block #9,073,358/ })).toBeTruthy();
    expect(screen.getByTestId('location').textContent).toBe(`?network=testnet2&shard=011&block=9073358&commitment=${STATE}`);
    await vi.waitFor(() => expect(calls).toEqual([expect.stringMatching(new RegExp(`testnet2\\.unicity\\.network.*:${STATE}$`)), expect.stringMatching(/:011:9073358$/)]));
  });

  it('says a state is not certified and opens no block', async () => {
    calls.length = 0;
    lookups.splice(0, lookups.length, () => ({ status: 'unknown', block: null }));
    renderAt(`/network?network=testnet2&commitment=${STATE}`);
    expect(await screen.findByText('No commitment with this state ID is certified on Testnet.')).toBeTruthy();
    expect(calls.filter((c) => c.startsWith('block:'))).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByTestId('location').textContent).toBe('?network=testnet2');
  });

  it('tells a certified state whose block the gateway does not name apart from one that is not certified', async () => {
    lookups.splice(0, lookups.length, () => ({ status: 'included', block: null }));
    renderAt(`/network?network=testnet2&commitment=${STATE}`);
    expect(await screen.findByText('This state is certified on Testnet, but the gateway did not say which block lists it.')).toBeTruthy();
  });

  it('does not call a state certified when the gateway said nothing of it', async () => {
    lookups.splice(0, lookups.length, () => ({ status: null, block: null }));
    renderAt(`/network?network=testnet2&commitment=${STATE}`);
    expect(await screen.findByText('The Testnet gateway did not say which block lists this state.')).toBeTruthy();
  });

  it('offers a retry when the lookup fails, and opens the block when the retry finds it', async () => {
    lookups.splice(
      0,
      lookups.length,
      () => {
        throw new GatewayError('timeout', 'get_inclusion_proof.v2 timed out');
      },
      () => ({ status: 'included', block: 9073358 }),
    );
    renderAt(`/network?network=testnet2&commitment=${STATE}`);
    expect(await screen.findByText('Couldn’t reach the gateway: get_inclusion_proof.v2 timed out')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('heading', { name: /Shard 3 · Block #9,073,358/ })).toBeTruthy();
  });

  it('keeps the page inert from the lookup notice through the inspector, and frees it on close', async () => {
    const root = document.createElement('div');
    root.id = 'root';
    document.body.appendChild(root);
    try {
      lookups.splice(0, lookups.length, () => ({ status: 'included', block: 9073358 }));
      renderAt(`/network?network=testnet2&commitment=${STATE}`, root);
      expect(root.inert).toBe(true);
      expect(await screen.findByRole('heading', { name: /Shard 3 · Block #9,073,358/ })).toBeTruthy();
      expect(root.inert).toBe(true);
      fireEvent.click(screen.getByRole('button', { name: 'Close' }));
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(root.inert).toBe(false);
    } finally {
      root.remove();
    }
  });

  it('Escape closes the lookup notice', async () => {
    lookups.splice(0, lookups.length, () => ({ status: 'unknown', block: null }));
    renderAt(`/network?network=testnet2&commitment=${STATE}`);
    await screen.findByText('No commitment with this state ID is certified on Testnet.');
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByTestId('location').textContent).toBe('?network=testnet2');
  });

  it('the search finds a state ID’s block and opens it on that commitment; closing returns to the page', async () => {
    calls.length = 0;
    lookups.splice(0, lookups.length, () => ({ status: 'included', block: 9073358 }));
    renderAt('/network?network=testnet2');
    fireEvent.click(screen.getByRole('button', { name: 'Search blocks and state IDs' }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Block number or state ID' }), { target: { value: STATE } });
    fireEvent.submit(screen.getByRole('search'));
    expect(await screen.findByRole('heading', { name: /Shard 3 · Block #9,073,358/ })).toBeTruthy();
    expect(screen.getByTestId('location').textContent).toBe(`?network=testnet2&shard=011&block=9073358&commitment=${STATE}`);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByTestId('location').textContent).toBe('?network=testnet2');
  });

  it('the search lists a block number’s shards; a pick opens that block, and the list is still there after closing it', async () => {
    const root = document.createElement('div');
    root.id = 'root';
    document.body.appendChild(root);
    summaryOf = (shardId, index) => ({ shardId, index, createdAt: Date.now() - 60_000, totalCommitments: shardId === '011' ? 2 : 0, rootHash: 'aa', empty: shardId !== '011', seal: null });
    try {
      calls.length = 0;
      renderAt('/network?network=testnet2', root);
      fireEvent.click(screen.getByRole('button', { name: 'Search blocks and state IDs' }));
      fireEvent.change(screen.getByRole('searchbox', { name: 'Block number or state ID' }), { target: { value: '9,073,358' } });
      fireEvent.submit(screen.getByRole('search'));
      expect(await screen.findByText('Block 9,073,358 is on all 8 shards')).toBeTruthy();
      expect(calls.filter((c) => c.startsWith('summary:')).sort()).toEqual(['000', '001', '010', '011', '100', '101', '110', '111'].map((s) => `summary:${s}:9073358`));
      const row = screen.getByRole('link', { name: /Shard 3\s*2 commitments/ });
      expect(row.getAttribute('href')).toBe('?network=testnet2&shard=011&block=9073358');
      fireEvent.click(row);
      expect(await screen.findByRole('heading', { name: /Shard 3 · Block #9,073,358/ })).toBeTruthy();
      expect(screen.getByTestId('location').textContent).toBe('?network=testnet2&shard=011&block=9073358');
      const close = screen.getByRole('button', { name: 'Close' });
      fireEvent.pointerDown(close);
      fireEvent.click(close);
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(screen.getByTestId('location').textContent).toBe('?network=testnet2');
      expect(screen.getByText('Block 9,073,358 is on all 8 shards')).toBeTruthy();
    } finally {
      summaryOf = () => null;
      root.remove();
    }
  });

  it('a page without a block link shows no inspector', () => {
    renderAt('/network');
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
