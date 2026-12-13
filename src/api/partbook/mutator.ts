import type { ApiError } from '@team6083/ui';
import { sendJson, type ApiClient } from '../client';

/** The prefix orval.config.mjs puts on every generated partbook URL and query key. */
const PREFIX = '/partbook';

let client: ApiClient | undefined;

/**
 * Makes `c` the client the generated partbook functions and hooks send through. The app has one partbook client
 * (createPartbookClient registers it); tests that build their own get theirs.
 */
export function setPartbookClient(c: ApiClient): void {
  client = c;
}

/** The fetch the generated partbook code calls (orval `mutator`): `url` is `/partbook` + the path after /api/v1. */
export async function partbookFetch<T>(url: string, init: RequestInit): Promise<T> {
  if (!client) throw new Error('partbook API client not created');
  if (!url.startsWith(PREFIX)) throw new Error(`partbookFetch: unexpected URL ${url}`);
  return sendJson<T>(client, url.slice(PREFIX.length), init);
}

/** The error type of generated hooks (orval reads it from the mutator): every failure is thrown as an ApiError. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export type ErrorType<_E> = ApiError;

/** The request body type of generated functions (orval reads it from the mutator). */
export type BodyType<B> = B;
