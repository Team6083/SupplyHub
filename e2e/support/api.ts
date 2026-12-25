import { expect, type APIRequestContext, type Browser } from '@playwright/test';
import { expectSignedIn, type Session } from './app';
import { PARTBOOK_URL, storageStatePath, type UserKey } from './env';

/**
 * Opens the app as a user and keeps the bearer token the SPA sends, so a test can set up server state through the API
 * (taken from a request, as the SPA would send it).
 */
export async function openWithToken(browser: Browser, user: UserKey, path = '/'): Promise<Session & { token: string }> {
  const context = await browser.newContext({ storageState: storageStatePath(user) });
  const page = await context.newPage();
  const request = page.waitForRequest((r) => r.url().startsWith(PARTBOOK_URL) && !!r.headers().authorization);
  await page.goto(path);
  const token = (await request).headers().authorization ?? '';
  await expectSignedIn(page, user);
  return { context, page, token };
}

export interface ApiReply<T = Record<string, unknown>> {
  body: T;
  etag: string;
}

/** A small partbook client as one user: JSON in and out, optional If-Match, and the status checked. */
export function partbookAs(request: APIRequestContext, token: string) {
  return async <T = Record<string, unknown>>(method: string, path: string, data?: unknown, ifMatch?: string): Promise<ApiReply<T>> => {
    const res = await request.fetch(`${PARTBOOK_URL}/api/v1${path}`, {
      method, data, headers: { Authorization: token, ...(ifMatch ? { 'If-Match': ifMatch } : {}) },
    });
    expect(res.ok(), `${method} ${path}: ${res.status()} ${await res.text()}`).toBe(true);
    return { body: (await res.json()) as T, etag: res.headers().etag ?? '' };
  };
}

export interface Catalog {
  categoryId: string;
  categoryName: string;
  lengthTemplateId: string;
}

/**
 * A category with a number template "Length" (unit mm), created through the API with the maintainer's token. Names carry
 * `id`, so every run has its own category and its parts never mix with other runs' parts.
 */
export async function seedCatalog(api: ReturnType<typeof partbookAs>, id: string): Promise<Catalog> {
  const categoryName = `Screws ${id}`;
  const category = (await api<{ id: string }>('POST', '/categories', { name: categoryName })).body;
  const template = (await api<{ id: string }>('POST', '/parameter-templates', { name: `Length ${id}`, type: 'number', unit: 'mm' })).body;
  const bindings = await api('GET', `/categories/${category.id}/parameters`);
  await api('PUT', `/categories/${category.id}/parameters`, { parameters: [{ templateId: template.id, required: false }] }, bindings.etag);
  return { categoryId: category.id, categoryName, lengthTemplateId: template.id };
}
