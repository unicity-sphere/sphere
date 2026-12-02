import { describe, expect, it } from 'vitest';
import { commitmentSeries, roundTimeSeries } from '../../../src/components/network/sessionSeries';
import type { SessionPoint } from '../../../src/modules/network-status/roundStore';

// RoundStore lists session points in ROOT-ROUND order. A later root round can seal a
// block another shard proposed earlier, so its earliest block time can be the smaller one.
const outOfTimeOrder: SessionPoint[] = [
  { rootRound: 10, createdAt: 5_000, commitments: 1, roundTimeMs: 1_000 },
  { rootRound: 11, createdAt: 4_000, commitments: 2, roundTimeMs: 900 },
  { rootRound: 12, createdAt: 6_000, commitments: 3, roundTimeMs: null },
];

describe('roundTimeSeries', () => {
  it('orders samples by block time, keeping each value with its time', () => {
    const [xs, ys] = roundTimeSeries(outOfTimeOrder);
    expect(xs).toEqual([4, 5, 6]);
    expect(ys).toEqual([0.9, 1, null]);
  });

  it('keeps an empty session empty', () => {
    expect(roundTimeSeries([])).toEqual([[], []]);
  });
});

describe('commitmentSeries', () => {
  it('sums commitments per 10 s bucket in time order', () => {
    const [xs, ys] = commitmentSeries([
      ...outOfTimeOrder,
      { rootRound: 13, createdAt: 12_000, commitments: 4, roundTimeMs: 1_000 },
    ]);
    expect(xs).toEqual([0, 10]);
    expect(ys).toEqual([6, 4]);
  });
});
