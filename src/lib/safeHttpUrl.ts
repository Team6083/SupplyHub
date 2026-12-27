/** Returns the URL only when it is http(s); used before rendering a link to a value someone typed in. */
export function safeHttpUrl(url: string | undefined | null): string | undefined {
  if (!url) return undefined;
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.toString() : undefined;
  } catch {
    return undefined;
  }
}

/** Whether a typed value can be a part's image: an https link with a host and no whitespace or control characters. */
export const isImageLink = (url: string) => /^https:\/\//i.test(url) && !/[\s\p{Cc}]/u.test(url) && safeHttpUrl(url) !== undefined;
