import type { ApiError } from '@team6083/ui';
import { sendJson, type ApiClient } from '../client';

/** The prefix orval.config.mjs puts on every generated URL and query key of this backend. */
const PREFIX = '/scantally';

let client: ApiClient | undefined;

/** Makes `c` the client the generated functions and hooks of this backend send through (createScantallyClient registers it). */
export function setScantallyClient(c: ApiClient): void {
  client = c;
}

/** The fetch the generated code calls (orval `mutator`): `url` is `/scantally` + the path after /api/v1. */
export async function scantallyFetch<T>(url: string, init: RequestInit): Promise<T> {
  if (!client) throw new Error('scantally API client not created');
  if (!url.startsWith(PREFIX)) throw new Error(`scantallyFetch: unexpected URL ${url}`);
  return sendJson<T>(client, url.slice(PREFIX.length), init);
}

/** The error type of generated hooks (orval reads it from the mutator): every failure is thrown as an ApiError. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export type ErrorType<_E> = ApiError;

/** The request body type of generated functions (orval reads it from the mutator). */
export type BodyType<B> = B;
