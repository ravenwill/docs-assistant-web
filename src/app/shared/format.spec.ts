import { formatCost, formatCount, formatDuration, formatWait } from './format';

describe('format helpers', () => {
  it('formats cost, with "-" for an unknown price and exact zero for free refusals', () => {
    expect(formatCost(null)).toBe('-');
    expect(formatCost(0)).toBe('$0.00');
    expect(formatCost(0.0079)).toBe('$0.0079');
    expect(formatCost(0.0217)).toBe('$0.022');
    expect(formatCost(1.5)).toBe('$1.500');
  });

  it('formats durations', () => {
    expect(formatDuration(3)).toBe('3 ms');
    expect(formatDuration(2410)).toBe('2.4 s');
  });

  it('formats token counts with separators', () => {
    expect(formatCount(2310)).toBe('2,310');
  });

  it('formats wait times for seconds, minutes and hours', () => {
    expect(formatWait(1)).toBe('1 second');
    expect(formatWait(37)).toBe('37 seconds');
    expect(formatWait(600)).toBe('10 minutes');
    expect(formatWait(7200)).toBe('2 hours');
  });
});
