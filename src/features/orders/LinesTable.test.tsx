import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n';
import { resetWrittenVersions } from '../../api/versioned';
import { renderWithHub } from '../../test/fakeApi';
import type { VendorOrder, VendorOrderLine } from '../../api/procurementHub/types';
import { LinesTable } from './LinesTable';
import { usePriceSaves } from './usePriceSaves';

beforeAll(() => void i18n.changeLanguage('en'));
afterEach(() => {
  cleanup();
  resetWrittenVersions();
});

const at = '2026-01-01T00:00:00Z';
const line = (n: number, over: Partial<VendorOrderLine>): VendorOrderLine => ({
  id: `l${n}`, vendorOrderId: 'vo1', lineNo: n, teamId: 't1', itemId: null, requester: null, batchId: null, name: `Part ${n}`, sku: '', productUrl: '', neededBy: null, quantity: 1, unitsPerPack: 1, unitPrice: null,
  returnedQuantity: 0, expectedQuantity: 1, receivedQuantity: 0, openProblemQuantity: 0, closure: null, status: 'draft', lineC: null, costProvisional: false, separateProvisional: false, costBase: null, sharedBase: null,
  separateBase: null, totalBase: null, createdAt: at, updatedAt: at, vendorOrderVersion: 1, vendorOrderNumber: 1, problems: [], ...over,
});

function Table(props: Omit<ComponentProps<typeof LinesTable>, 'prices'>) {
  return <LinesTable {...props} prices={usePriceSaves(props.order.id)} />;
}

describe('LinesTable', () => {
  it('links the line name to its product page only when it has a safe URL', () => {
    const order = { id: 'vo1', status: 'draft', currency: 'USD', totals: { provisional: false, sharedBase: null, separateBase: null, netBase: null }, lines: [line(1, { productUrl: 'https://shop.example.org/a' }), line(2, {})] } as unknown as VendorOrder;
    renderWithHub(<MemoryRouter><Table order={order} baseCurrency="USD" teamName={() => 'Team'} canManage={false} canBuy={false} onEdit={() => {}} onRemove={() => {}} onClose={() => {}} onReopen={() => {}} /></MemoryRouter>, {});
    expect(screen.getByRole('link', { name: 'Part 1' }).getAttribute('href')).toBe('https://shop.example.org/a');
    expect(screen.queryByRole('link', { name: 'Part 2' })).toBeNull();
  });

  it('shows the item estimate only as the hint while typing, and an empty price as not set, with the currency only when it differs', () => {
    const order = { id: 'vo1', status: 'draft', currency: 'USD', totals: { provisional: false, sharedBase: null, separateBase: null, netBase: null }, lines: [
      line(1, { estimatedUnitPrice: { amount: '12.5', currency: 'USD' } }), line(2, { estimatedUnitPrice: { amount: '1500', currency: 'JPY' } }), line(3, {}),
    ] } as unknown as VendorOrder;
    renderWithHub(<MemoryRouter><Table order={order} baseCurrency="USD" teamName={() => 'Team'} canManage canBuy onEdit={() => {}} onRemove={() => {}} onClose={() => {}} onReopen={() => {}} /></MemoryRouter>, {});
    const input = (e: Element) => e.getAttribute('placeholder');
    const hints = Array.from(document.querySelectorAll('[data-scope="editable"][data-part="input"]')).map(input);
    const previews = Array.from(document.querySelectorAll('[data-scope="editable"][data-part="preview"]')).map((e) => e.textContent);
    expect(hints).toEqual(['12.5', '1500 JPY', '']);
    // An empty price never shows the estimate as if it were filled in.
    expect(previews).toEqual(['Not set', 'Not set', 'Not set']);
  });

  // A PUT replaces the line: without its pack size the line would count single units again.
  it.each(['draft', 'placed'] as const)('shows the pack size and keeps it when the price of a %s line is saved', async (status) => {
    const order = { id: 'vo1', status, currency: 'USD', version: 3, totals: { provisional: false, sharedBase: null, separateBase: null, netBase: null }, lines: [line(1, { unitsPerPack: 30, unitPrice: '5', status: status === 'draft' ? 'draft' : 'ordered' })] } as unknown as VendorOrder;
    const { calls } = renderWithHub(<MemoryRouter><Table order={order} baseCurrency="USD" teamName={() => 'Team'} canManage canBuy onEdit={() => {}} onRemove={() => {}} onClose={() => {}} onReopen={() => {}} /></MemoryRouter>, {
      'PUT /vendor-order-lines/l1': order,
    });
    expect(screen.getByText('pack of 30')).toBeTruthy();
    await act(async () => { fireEvent.focus(screen.getByLabelText(/^Unit price of line 1:/)); });
    await act(async () => { fireEvent.change(screen.getByLabelText('Unit price of line 1'), { target: { value: '6' } }); });
    await act(async () => { fireEvent.blur(screen.getByLabelText('Unit price of line 1')); });
    await waitFor(() => expect(calls.find((c) => c.method === 'PUT')?.body).toMatchObject({ quantity: 1, unitsPerPack: 30, unitPrice: '6' }));
  });

  it('copies the SKU of a line, and has no button on one without', () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const order = { id: 'vo1', status: 'draft', currency: 'USD', totals: { provisional: false, sharedBase: null, separateBase: null, netBase: null }, lines: [line(1, { sku: 'S-1' }), line(2, {})] } as unknown as VendorOrder;
    renderWithHub(<MemoryRouter><Table order={order} baseCurrency="USD" teamName={() => 'Team'} canManage={false} canBuy={false} onEdit={() => {}} onRemove={() => {}} onClose={() => {}} onReopen={() => {}} /></MemoryRouter>, {});
    expect(screen.getAllByRole('button', { name: /^Copy / })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Copy S-1' }));
    expect(writeText.mock.calls).toEqual([['S-1']]);
  });
});
