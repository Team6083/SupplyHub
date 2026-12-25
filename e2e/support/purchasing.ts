/* Fixtures of the purchasing tests that are made through procurement-hub's API. */
import { expect } from '@playwright/test';
import type { apiAs } from './api';

type Api = ReturnType<typeof apiAs>;
type Item = { id: string; version: number };

export const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();

/**
 * Takes the items of a new batch (a draft of the team admin) to "purchasing": opens it with the admin as approver,
 * adds the items, closes it, approves them and confirms the review. Returns the batch's path and the item ids.
 */
export async function approvedBatch(admin: Api, teamId: string, title: string, items: Record<string, unknown>[]): Promise<{ batchId: string; itemIds: string[] }> {
  let b = await admin<{ id: string }>('POST', `/teams/${teamId}/batches`, { title });
  const path = `/batches/${b.body.id}`;
  const me = (await admin<{ id: string }>('GET', '/me')).body.id;
  b = await admin('PATCH', path, { deadline: inDays(2) }, b.etag);
  b = await admin('PUT', `${path}/assignments`, { approvers: [me], purchasers: [] }, b.etag);
  await admin('POST', `${path}/transitions`, { action: 'open' }, b.etag);
  const itemIds: string[] = [];
  for (const item of items) itemIds.push((await admin<Item>('POST', `${path}/items`, { priority: 3, purpose: 'e2e', ...item })).body.id);
  b = await admin('GET', path);
  await admin('POST', `${path}/transitions`, { action: 'close' }, b.etag);
  const current = (await admin<{ items: Item[] }>('GET', `${path}/items`)).body.items;
  b = await admin('POST', `${path}/reviews`, { decisions: current.map((i) => ({ itemId: i.id, decision: 'approve', version: i.version })) });
  await admin('POST', `${path}/transitions`, { action: 'confirm_review' }, b.etag);
  return { batchId: b.body.id, itemIds };
}

/**
 * A new USD reference rate schedules a background job (polled every few seconds) that recomputes the USD orders and so
 * bumps their version; an order edited at that moment would hit a version conflict. A probe order shows when the job
 * has run.
 */
export async function waitForRecompute(purchaser: Api, teamId: string, id: string): Promise<void> {
  const vendor = (await purchaser<{ id: string }>('POST', '/vendors', { name: `Probe ${id}`, aliases: [], defaultCurrency: 'USD' })).body.id;
  let o = await purchaser<{ id: string; version: number }>('POST', '/vendor-orders', { vendorId: vendor });
  const probe = o.body.id;
  o = await purchaser('POST', `/vendor-orders/${probe}/lines`, { teamId, name: `Probe ${id}`, quantity: 1, unitPrice: '1' }, o.etag);
  const version = o.body.version;
  await expect(async () => {
    expect((await purchaser<{ version: number }>('GET', `/vendor-orders/${probe}`)).body.version).not.toBe(version);
  }).toPass({ timeout: 30_000 });
  await purchaser('POST', `/vendor-orders/${probe}/cancel`, { reason: 'probe' }, (await purchaser('GET', `/vendor-orders/${probe}`)).etag);
}

/** Sets the USD reference rate (to TWD) when there is none, and waits for what it recomputes. */
export async function ensureUsdRate(sysadmin: Api, purchaser: Api, teamId: string, id: string): Promise<void> {
  const rates = (await sysadmin<{ items: { currency: string }[] }>('GET', '/reference-rates')).body.items;
  if (rates.some((r) => r.currency === 'USD')) return;
  await sysadmin('PUT', '/reference-rates/USD', { rateToBase: '30' }, undefined, { 'If-None-Match': '*' });
  await waitForRecompute(purchaser, teamId, id);
}
