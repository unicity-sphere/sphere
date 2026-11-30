import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { MetricTiles } from '@/components/network/MetricTiles';
import { useNetworkPalette } from '@/components/network/palette';
import { RoundStore } from '@/modules/network-status/roundStore';
import type { NetworkCommitments } from '@/modules/network-status/gatewayClient';

function Harness({ commitments }: { commitments: NetworkCommitments | null }) {
  const palette = useNetworkPalette();
  const store = new RoundStore({ now: () => 5_000 });
  store.setCommitments(commitments);
  return <MetricTiles snapshot={store.getSnapshot()} palette={palette} />;
}

function renderTiles(commitments: NetworkCommitments | null) {
  const { container } = render(<Harness commitments={commitments} />);
  const grid = container.firstElementChild as HTMLElement;
  const cards = Array.from(grid.children) as HTMLElement[];
  return { grid, cards };
}

const labelOf = (card: HTMLElement) => card.querySelector('span')?.textContent;

describe('MetricTiles Commitments tile', () => {
  it('shows the network total first', () => {
    const { cards } = renderTiles({ total: 12345, shardsReporting: 4, shardCount: 4 });
    const first = cards[0]!;
    expect(labelOf(first)).toBe('Commitments');
    expect(first.textContent).toContain('12,345');
    expect(first.textContent).toContain('since genesis');
    expect(first.textContent).toContain('all shards');
    expect(first.className).toContain('col-span-2');
  });

  it('shows — and k of n when a shard does not report', () => {
    const { cards } = renderTiles({ total: null, shardsReporting: 3, shardCount: 4 });
    expect(cards[0]!.textContent).toContain('—');
    expect(cards[0]!.textContent).toContain('3 of 4 shards report a count');
  });

  it('shows — when the gateway does not report', () => {
    const { cards } = renderTiles(null);
    expect(cards[0]!.textContent).toContain('—');
    expect(cards[0]!.textContent).toContain('not reported by this gateway');
  });

  it('lays out in a 2/4 grid', () => {
    const { grid } = renderTiles(null);
    expect(grid.className).toContain('grid-cols-2');
    expect(grid.className).toContain('lg:grid-cols-4');
    expect(grid.className).not.toContain('lg:grid-cols-3');
  });

  it('keeps the six existing tiles after it', () => {
    const { cards } = renderTiles(null);
    expect(cards.map(labelOf)).toEqual(['Commitments', 'Round time', 'Throughput', 'Activity', 'Shards', 'Consensus', 'Rounds certified']);
  });
});
