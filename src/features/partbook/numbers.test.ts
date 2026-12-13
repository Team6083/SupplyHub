import { describe, expect, it } from 'vitest';
import { isNumberString, isPositiveNumber } from './numbers';

describe('isNumberString', () => {
  it.each(['5', '-5', '12.7', '007', '1/2', '-1/2', '6/4', '1 1/4', '-1 1/4', '0'])('accepts %s', (v) => expect(isNumberString(v)).toBe(true));
  it.each(['', '.5', '5.', '1e3', '+3', ' 5', '5 ', '1/0', '1  1/4', '1 5', 'abc', '1,5', 'x'.repeat(65)])('rejects %j', (v) => expect(isNumberString(v)).toBe(false));
  it('allows 64 characters', () => expect(isNumberString('1'.repeat(64))).toBe(true));
});

describe('isPositiveNumber', () => {
  it.each(['1', '0.5', '1/2', '0 1/2', '100'])('accepts %s', (v) => expect(isPositiveNumber(v)).toBe(true));
  it.each(['0', '0.0', '0/5', '0 0/5', '-1', '1/0', 'abc', ''])('rejects %j', (v) => expect(isPositiveNumber(v)).toBe(false));
});
