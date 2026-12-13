import { describe, expect, it } from 'vitest';
import { formatTime, positionAt } from './clock';

describe('positionAt', () => {
  it('advances at rate', () => {
    expect(positionAt(10, 2, 1, null)).toBe(12);
    expect(positionAt(10, 2, 0.5, null)).toBe(11);
  });
  it('wraps inside a loop', () => {
    const loop = { start: 4, end: 6 };
    expect(positionAt(4, 1, 1, loop)).toBe(5);
    expect(positionAt(4, 2, 1, loop)).toBe(4);
    expect(positionAt(4, 3.5, 1, loop)).toBeCloseTo(5.5);
    expect(positionAt(1, 6, 1, loop)).toBeCloseTo(5); // entered from before the loop: 1→6, wrap, +1
  });
  it('ignores negative elapsed and empty loops', () => {
    expect(positionAt(3, -1, 1, null)).toBe(3);
    expect(positionAt(3, 5, 1, { start: 2, end: 2 })).toBe(8);
  });
});

describe('formatTime', () => {
  it('formats', () => {
    expect(formatTime(0)).toBe('0:00.0');
    expect(formatTime(65.37)).toBe('1:05.3');
    expect(formatTime(3725.5)).toBe('1:02:05.5');
    expect(formatTime(59.99, 0)).toBe('0:59');
    expect(formatTime(NaN)).toBe('0:00.0');
  });
});
