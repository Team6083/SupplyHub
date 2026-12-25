import { describe, expect, it } from 'vitest';
import { barcodeProblem, barcodeSearchText, compactBarcode } from './barcode';

describe('compactBarcode', () => {
  it('drops surrounding whitespace and the grouping between digits, keeping leading zeros', () => {
    expect(compactBarcode(' 0 12345 67890 5\t\n')).toBe('012345678905');
    expect(compactBarcode('4-006381-333931')).toBe('4006381333931');
    expect(compactBarcode('   ')).toBe('');
  });
  it('leaves what is not between digits to be refused', () => {
    expect(compactBarcode('-96385074')).toBe('-96385074');
    expect(compactBarcode('96385074-')).toBe('96385074-');
  });
});

describe('barcodeProblem', () => {
  it.each(['96385074', '012345678905', '4006381333931', '00012345678905'])('accepts %s', (v) => {
    expect(barcodeProblem(v)).toBeUndefined();
  });
  it.each([
    ['9638507A', 'digits'],
    ['9638 5074', 'digits'],
    ['９６３８５０７４', 'digits'],
    ['1234567', 'length'],
    ['123456789', 'length'],
    ['123456789012345', 'length'],
    ['00000000', 'zeros'],
    ['0000000000000', 'zeros'],
    ['012345678900', 'checkDigit'],
    ['4006381333932', 'checkDigit'],
    ['96385047', 'checkDigit'],
  ])('refuses %s: %s', (v, problem) => {
    expect(barcodeProblem(v)).toBe(problem);
  });
});

describe('barcodeSearchText', () => {
  it('joins a barcode typed in spaced groups', () => {
    expect(barcodeSearchText('0 12345 67890 5')).toBe('012345678905');
    expect(barcodeSearchText('4 006381  333931')).toBe('4006381333931');
  });
  it.each(['', '012345678905', 'M3 x 6', '0 12345 67890 0', '9638-5074', '0 12345-67890 5', '0123 4567', '100 200'])('leaves %j as typed', (q) => {
    expect(barcodeSearchText(q)).toBe(q);
  });
});
