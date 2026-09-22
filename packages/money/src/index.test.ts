import { describe, expect, it } from 'vitest';
import { allocate, formatCentsAsString, parseReaisToCents } from './index.js';

describe('parseReaisToCents', () => {
  it('parses whole and fractional reais', () => {
    expect(parseReaisToCents('10,50')).toBe(1050n);
    expect(parseReaisToCents('10.5')).toBe(1050n);
    expect(parseReaisToCents('0')).toBe(0n);
    expect(parseReaisToCents('-3,20')).toBe(-320n);
  });

  it('rejects malformed input', () => {
    expect(() => parseReaisToCents('abc')).toThrow();
    expect(() => parseReaisToCents('1.234')).toThrow();
  });
});

describe('allocate', () => {
  it('closes exactly to the total with the largest-remainder method', () => {
    const shares = allocate(100n, [1n, 1n, 1n]);
    expect(shares.reduce((sum, s) => sum + s, 0n)).toBe(100n);
    expect(shares).toEqual([34n, 33n, 33n]);
  });

  it('returns zero shares when total weight is zero', () => {
    expect(allocate(100n, [0n, 0n])).toEqual([0n, 0n]);
  });
});

describe('formatCentsAsString', () => {
  it('round-trips a parsed amount', () => {
    expect(formatCentsAsString(parseReaisToCents('9,90'))).toBe('990');
  });
});
