/**
 * partbook's number grammar: decimal `-?\d+(\.\d+)?`, fraction `-?\d+/\d+` (denominator above 0) and mixed number
 * `-?\d+ \d+/\d+`. Digits are ASCII; `.5`, `5.`, `1e3`, `+3` and surrounding whitespace are not numbers. The value is
 * only checked, never converted: it is stored as written.
 */
const NUMBER = /^-?\d+(\.\d+)?$|^-?\d+\/\d+$|^-?\d+ \d+\/\d+$/;

export function isNumberString(s: string): boolean {
  if (s.length > 64 || !NUMBER.test(s)) return false;
  const frac = /(\d+)\/(\d+)$/.exec(s);
  return !frac || Number(frac[2]) > 0;
}

/** A number string greater than 0 (a pack quantity). */
export function isPositiveNumber(s: string): boolean {
  if (!isNumberString(s) || s.startsWith('-')) return false;
  const mixed = /^(\d+) (\d+)\/(\d+)$/.exec(s);
  if (mixed) return Number(mixed[1]) > 0 || Number(mixed[2]) > 0;
  const frac = /^(\d+)\/(\d+)$/.exec(s);
  if (frac) return Number(frac[1]) > 0;
  return Number(s) > 0;
}
