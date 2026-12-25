/*
 * The product barcode of a supplier part (UPC or EAN; `gtin` in the API): the server's rules, checked before sending.
 */

/** As printed or scanned, without the spaces and hyphens that group the digits. Always text: leading zeros count. */
export const compactBarcode = (value: string) => value.trim().replace(/(?<=\d)[\s-]+(?=\d)/g, '');

/** What is wrong with a compact barcode, if anything: 8, 12, 13 or 14 digits, not all zeros, a GS1 check digit. */
export function barcodeProblem(value: string): 'digits' | 'length' | 'zeros' | 'checkDigit' | undefined {
  if (!/^\d*$/.test(value)) return 'digits';
  if (![8, 12, 13, 14].includes(value.length)) return 'length';
  if (/^0+$/.test(value)) return 'zeros';
  // From the right, the digits weigh 1 (the check digit), 3, 1, 3, ...
  const sum = [...value].reverse().reduce((n, d, i) => n + Number(d) * (i % 2 ? 3 : 1), 0);
  return sum % 10 === 0 ? undefined : 'checkDigit';
}

/**
 * The search text to send: a barcode typed in its printed, spaced groups loses the spaces. Anything else stays as typed,
 * also with hyphens, which a part number may have.
 */
export function barcodeSearchText(q: string): string {
  if (!/^\d+( +\d+)+$/.test(q)) return q;
  const digits = q.replace(/ /g, '');
  return barcodeProblem(digits) ? q : digits;
}
