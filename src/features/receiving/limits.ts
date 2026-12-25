/** The sizes a new delivery may have. The server counts UTF-8 bytes, not characters. */
export const MAX_DELIVERY_LINES = 200;
export const MAX_DELIVERY_ORDERS = 50;
export const MAX_NAME_BYTES = 300;
export const MAX_SKU_BYTES = 100;
export const MAX_PROBLEM_NOTE_BYTES = 1000;

const encoder = new TextEncoder();
export const byteLength = (s: string) => encoder.encode(s).length;

/** The longest start of `s` within `max` bytes that does not cut a character. */
export function truncateBytes(s: string, max: number): string {
  if (byteLength(s) <= max) return s;
  let out = '';
  let used = 0;
  for (const char of s) {
    used += byteLength(char);
    if (used > max) break;
    out += char;
  }
  return out.trimEnd();
}
