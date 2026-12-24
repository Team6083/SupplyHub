import { safeHttpUrl } from './safeHttpUrl';

/**
 * The link to a file of an external source: its URL, "/" and the path with every segment encoded. Undefined unless the
 * URL is http(s), and for a path with "." or ".." segments, which a browser would resolve to somewhere else.
 */
export function sourceFileUrl(base: string | null | undefined, path: string): string | undefined {
  const segments = path.split('/');
  if (!safeHttpUrl(base) || segments.some((s) => s === '.' || s === '..')) return undefined;
  return safeHttpUrl(`${base!.replace(/\/+$/, '')}/${segments.map(encodeURIComponent).join('/')}`);
}
