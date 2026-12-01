import { describe, it, expect } from 'vitest';
import { render, fireEvent, screen } from '@testing-library/react';
import { MetricTiles, type TileGroup } from '@/components/network/MetricTiles';
import { useNetworkPalette } from '@/components/network/palette';
import { RoundStore } from '@/modules/network-status/roundStore';
import type { NetworkCommitments } from '@/modules/network-status/gatewayClient';
import type { FeedSource } from '@/modules/network-status/types';

function Harness({ commitments, source, group }: { commitments: NetworkCommitments | null; source: FeedSource | null; group: TileGroup }) {
  const palette = useNetworkPalette();
  const store = new RoundStore({ now: () => 5_000 });
  store.setCommitments(commitments);
  return <MetricTiles snapshot={store.getSnapshot()} palette={palette} source={source} group={group} />;
}

function renderTiles(commitments: NetworkCommitments | null, source: FeedSource | null = 'status-endpoint', group: TileGroup = 'headline') {
  const { container } = render(<Harness commitments={commitments} source={source} group={group} />);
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
    const { cards } = renderTiles(null, 'polling');
    expect(cards[0]!.textContent).toContain('—');
    expect(cards[0]!.textContent).toContain('not reported by this gateway');
  });

  it('says it is waiting while the feed source is not yet known', () => {
    const { cards } = renderTiles(null, null);
    expect(cards[0]!.textContent).toContain('waiting for the gateway');
    expect(cards[0]!.textContent).not.toContain('not reported');
  });

  it('does not claim "k of n report" when every shard reports but no total came', () => {
    const { cards } = renderTiles({ total: null, shardsReporting: 4, shardCount: 4 });
    expect(cards[0]!.textContent).toContain('not reported by this gateway');
    expect(cards[0]!.textContent).not.toContain('4 of 4');
  });

  it('treats a gateway that tracks no shards as not reporting', () => {
    const { cards } = renderTiles({ total: null, shardsReporting: 0, shardCount: 0 });
    expect(cards[0]!.textContent).toContain('not reported by this gateway');
  });

  it('defines the total as unverifiable by the reader', () => {
    const { cards } = renderTiles(null);
    fireEvent.click(cards[0]!.querySelector('button')!);
    expect(screen.getByRole('note').textContent).toBe(
      'Distinct states certified on every shard since the network started. A repeated or conflicting request adds nothing. Reported by the gateway: unicity certificates do not commit to a count, so unlike a block you open, it cannot be checked here.',
    );
  });
});

describe('MetricTiles groups', () => {
  it('puts Commitments, Round time and Throughput in the headline group', () => {
    const { cards } = renderTiles(null, 'status-endpoint', 'headline');
    expect(cards.map(labelOf)).toEqual(['Commitments', 'Round time', 'Throughput']);
  });

  it('puts the other four tiles in the detail group', () => {
    const { cards } = renderTiles(null, 'status-endpoint', 'detail');
    expect(cards.map(labelOf)).toEqual(['Activity', 'Shards', 'Consensus', 'Rounds certified']);
  });

  it.each(['headline', 'detail'] as const)('lays the %s group out in a 2/4 grid', (group) => {
    const { grid } = renderTiles(null, 'status-endpoint', group);
    expect(grid.className).toContain('grid-cols-2');
    expect(grid.className).toContain('lg:grid-cols-4');
    expect(grid.className).not.toContain('lg:grid-cols-3');
  });
});
