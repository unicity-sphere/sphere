import { describe, it, expect } from 'vitest';
import { formatAge } from '@/modules/network-status/format';

describe('formatAge', () => {
  it('reads seconds and minutes as before', () => {
    expect(formatAge(400)).toBe('<1 s');
    expect(formatAge(4_200)).toBe('4.2 s');
    expect(formatAge(45_000)).toBe('45 s');
    expect(formatAge(5 * 60_000)).toBe('5 min');
    expect(formatAge(119 * 60_000)).toBe('119 min');
  });

  it('reads hours from two hours, so a searched block from yesterday is not 1,440 min old', () => {
    expect(formatAge(2 * 3_600_000)).toBe('2 h');
    expect(formatAge(20 * 3_600_000 + 20 * 60_000)).toBe('20 h');
    expect(formatAge(47 * 3_600_000)).toBe('47 h');
  });

  it('reads days from two days', () => {
    expect(formatAge(48 * 3_600_000)).toBe('2 d');
    expect(formatAge(40 * 86_400_000)).toBe('40 d');
  });
});
