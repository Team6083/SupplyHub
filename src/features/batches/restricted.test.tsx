import { cleanup, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import i18n from '../../i18n';
import { batch, item, renderWithHub } from '../../test/fakeApi';
import type { Item } from '../../api/procurementHub/types';
import { shortDay } from '../dates';
import { ItemsTab } from './ItemsTab';
import { PurchasingTab } from './PurchasingTab';
import type { Caller } from './rules';

beforeAll(() => void i18n.changeLanguage('en'));
afterEach(cleanup);

/** What a purchaser or receiver outside the team is sent: the purchasing fields only. */
function restricted(): Item {
  const sent: Record<string, unknown> = { ...item(1, { status: 'approved', name: 'Wheel' }) };
  for (const k of [
    'subgroupId', 'notes', 'review', 'firstReviewedAt', 'relatedItemId', 'resubmitNote', 'lookup', 'unpurchasable', 'external', 'fulfillment',
    'plannedQuantity', 'toPurchaseQuantity', 'orderedQuantity', 'receivedQuantity', 'costBase', 'customFields', 'createdAt', 'updatedAt',
  ]) delete sent[k];
  return sent as unknown as Item;
}
const confirmed = batch({ status: 'purchasing', reviewConfirmation: { by: 'u2', at: '2026-01-01T00:00:00Z', purchaseOutside: false } });
const outsider: Caller = { userId: 'u9', isSystemAdmin: false, teamRole: undefined, archived: false, isPurchaser: true, isReceiver: false };
const meta = { baseCurrency: 'TWD', supportedCurrencies: ['TWD'] };

describe('a batch seen from outside the team', () => {
  it('shows dashes for the progress it is not sent', async () => {
    renderWithHub(<PurchasingTab batch={confirmed} items={[{ ...restricted(), lines: [], approver: null }]} />, { 'GET /meta': meta });
    await screen.findByRole('table');
    expect(screen.getByRole('table').textContent).not.toContain('undefined');
    expect(screen.getByText('— / 1')).toBeTruthy();
  });

  it('lists a linked order in item units, not in packs', async () => {
    const lines = [{ id: 'l1', vendorOrderId: 'vo1', vendorOrderNumber: 12, quantity: 1, unitsPerPack: 30, itemQuantity: 30 }];
    renderWithHub(<MemoryRouter><PurchasingTab batch={confirmed} items={[{ ...restricted(), lines, approver: null } as never]} /></MemoryRouter>, { 'GET /meta': meta });
    expect(await screen.findByRole('link', { name: 'VO-12 (30)' })).toBeTruthy();
  });

  it('shows who approved an item and when it is needed, without claiming it is overdue', async () => {
    const approved = { ...restricted(), neededBy: '2000-01-15', lines: [], approver: { id: 'u3', displayName: 'Carol' } };
    renderWithHub(<PurchasingTab batch={confirmed} items={[approved]} />, { 'GET /meta': meta });
    await screen.findByRole('table');
    expect(screen.getByText('Carol')).toBeTruthy();
    expect(screen.getByText(`Needed by ${shortDay('2000-01-15')}`)).toBeTruthy();
    expect(screen.queryByText('Overdue')).toBeNull();
  });

  it('lists the items without missing values', async () => {
    renderWithHub(<ItemsTab batch={confirmed} team={undefined} caller={outsider} items={[restricted()]} nameOf={() => 'Team member'} defaultSubgroupId="" />, {
      'GET /meta': meta, 'GET /reference-rates': { items: [] },
    });
    await screen.findByRole('table');
    expect(screen.getByRole('table').textContent).toContain('Wheel');
    expect(screen.getByRole('table').textContent).not.toContain('undefined');
  });
});
