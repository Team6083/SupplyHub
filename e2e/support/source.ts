/*
 * The externally managed records of the e2e environment: applied to partbook as a sync job would, and the part's file as
 * the source repository would serve it. GitHub is never contacted: the requests for the file are answered here.
 */
import { expect, type APIRequestContext, type BrowserContext } from '@playwright/test';
import { KEYCLOAK_URL, PARTBOOK_URL, REALM } from './env';

export const SOURCE_PART_NAME = 'L 型支架 – M3';
export const SOURCE_PART_PATH = 'parts/brackets/L bracket M3.yaml';
const RAW_URL = 'https://raw.githubusercontent.com/example-org/parts/main/parts/brackets/L%20bracket%20M3.yaml';

/** The part's file, saying the same as the applied state below. */
export const SOURCE_PART_FILE = `# Shelf bracket, one per corner.
key: l-bracket-m3
name: ${SOURCE_PART_NAME}
description: 鋁合金／陽極處理，兩孔。
category: brackets
parameters:
  - template: thread
    value: M3 # clearance hole
  - template: width
    value: 20
    unit: mm
manufacturerParts:
  - key: l-bracket-m3-sample
    company: sample-works
    mpn: SW-LB-M3
`;

const STATE = {
  categories: [{
    key: 'brackets', path: 'categories/brackets.yaml', name: 'Brackets and supports',
    parameters: [{ template: 'thread', required: false }, { template: 'width', required: false }, { template: 'finish', required: false }],
  }],
  parameterTemplates: [
    { key: 'thread', path: 'templates/thread.yaml', name: 'Thread', type: 'text' },
    { key: 'width', path: 'templates/width.yaml', name: 'Width', type: 'number', unit: 'mm' },
    { key: 'finish', path: 'templates/finish.yaml', name: 'Finish', type: 'choice', choices: ['Plain', 'Anodised'] },
  ],
  companies: [{ key: 'sample-works', path: 'companies/sample-works.yaml', name: 'Sample Works', isManufacturer: true }],
  parts: [{
    key: 'l-bracket-m3', path: SOURCE_PART_PATH, name: SOURCE_PART_NAME, description: '鋁合金／陽極處理，兩孔。', category: 'brackets',
    parameters: [{ template: 'thread', value: 'M3' }, { template: 'width', value: '20', unit: 'mm' }],
    manufacturerParts: [{ key: 'l-bracket-m3-sample', company: 'sample-works', mpn: 'SW-LB-M3' }],
  }],
};

/** Applies the state (harmless to repeat) and returns the part's id. */
export async function applySource(request: APIRequestContext): Promise<string> {
  const token = await request.post(`${KEYCLOAK_URL}/realms/${REALM}/protocol/openid-connect/token`, {
    form: { grant_type: 'client_credentials', client_id: 'parts-sync', client_secret: 'e2e-sync-secret' },
  });
  expect(token.ok(), await token.text()).toBe(true);
  const headers = { Authorization: `Bearer ${((await token.json()) as { access_token: string }).access_token}` };
  const source = await request.get(`${PARTBOOK_URL}/api/v1/external-sources/sample`, { headers });
  expect(source.ok(), await source.text()).toBe(true);
  const applied = await request.put(`${PARTBOOK_URL}/api/v1/external-sources/sample/state`, {
    headers: { ...headers, 'If-Match': source.headers().etag! }, data: STATE,
  });
  expect(applied.ok(), await applied.text()).toBe(true);
  const parts = await request.get(`${PARTBOOK_URL}/api/v1/parts?limit=200&q=${encodeURIComponent(SOURCE_PART_NAME)}`, { headers });
  expect(parts.ok(), await parts.text()).toBe(true);
  const found = ((await parts.json()) as { items: { id: string; name: string }[] }).items.find((p) => p.name === SOURCE_PART_NAME);
  return found!.id;
}

/** Serves the part's file in this browser context and lets nothing reach GitHub. */
export async function serveSourceFile(context: BrowserContext): Promise<void> {
  await context.route(/^https:\/\/([a-z]+\.)?(github|githubusercontent)\.com\//, (route) =>
    route.request().url() === RAW_URL
      ? route.fulfill({ body: SOURCE_PART_FILE, contentType: 'text/plain; charset=utf-8', headers: { 'access-control-allow-origin': '*' } })
      : route.abort());
}
