import type uPlot from 'uplot';
import type { SessionPoint } from '../../modules/network-status/roundStore';

const BUCKET_MS = 10_000;

/**
 * Round time per root round, in seconds, against the round's earliest block time.
 * The session comes in root-round order, but a later root round can seal a block
 * another shard proposed earlier, and uPlot needs ascending x values, so the
 * samples are sorted by time first.
 */
export function roundTimeSeries(session: readonly SessionPoint[]): uPlot.AlignedData {
  const xs: number[] = [];
  const ys: (number | null)[] = [];
  for (const p of [...session].sort((a, b) => a.createdAt - b.createdAt)) {
    xs.push(p.createdAt / 1000);
    ys.push(p.roundTimeMs === null ? null : p.roundTimeMs / 1000);
  }
  return [xs, ys];
}

/** Commitments summed per 10 s bucket of block time. */
export function commitmentSeries(session: readonly SessionPoint[]): [number[], number[]] {
  const buckets = new Map<number, number>();
  for (const p of session) {
    const key = Math.floor(p.createdAt / BUCKET_MS) * BUCKET_MS;
    buckets.set(key, (buckets.get(key) ?? 0) + p.commitments);
  }
  const keys = [...buckets.keys()].sort((a, b) => a - b);
  return [keys.map((k) => k / 1000), keys.map((k) => buckets.get(k)!)];
}
