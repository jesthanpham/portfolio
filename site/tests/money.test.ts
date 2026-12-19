import { describe, expect, it } from 'vitest';
import { dollarsToCents, formatCents } from '../src/terminal/money';

describe('dollarsToCents', () => {
  it.each([['5', 500], ['5.5', 550], ['5.25', 525], ['0.01', 1], ['1000', 100000]])('%s -> %i', (t, c) =>
    expect(dollarsToCents(t)).toBe(c));
  it.each(['0', '0.00', '-5', '5.001', 'abc', '', '5.', '.5', '1e3', '5 6', 'NaN'])('rejects %j', (t) =>
    expect(dollarsToCents(t)).toBeNull());
});
describe('formatCents', () => it('formats', () => expect(formatCents(1500)).toBe('$15.00')));
