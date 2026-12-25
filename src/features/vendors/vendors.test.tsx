import { toaster } from '@team6083/ui';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import i18n from '../../i18n';
import { apiError, renderWithHub } from '../../test/fakeApi';
import type { Vendor } from '../../api/procurementHub/types';
import { NameConflictsNotice } from './NameConflictsNotice';
import { VendorModal } from './VendorModal';

beforeAll(() => void i18n.changeLanguage('en'));

const click = (el: HTMLElement) => act(async () => { fireEvent.click(el); });
const meta = { build: { version: null, commit: null, builtAt: null }, baseCurrency: 'TWD', supportedCurrencies: ['TWD'], lookupEnabled: false, emailEnabled: false };
const vendor = {
  id: 'v1', name: 'Acme', aliases: [], defaultCurrency: 'TWD', website: '', notes: '', active: true, partbookCompanyId: null, version: 1,
} as unknown as Vendor;
const conflicts = { items: [{ id: 'c1', name: 'Acme Inc', website: '', vendorId: 'v1', vendorName: 'Acme' }] };

async function review(routes: Record<string, unknown>) {
  const api = renderWithHub(<NameConflictsNotice />, { 'GET /partbook/name-conflicts': conflicts, ...routes });
  await click(await screen.findByRole('button', { name: 'Review' }));
  return { ...api, dialog: await screen.findByRole('dialog') };
}

describe('NameConflictsNotice', () => {
  it('does not move a vendor that is linked to another company', async () => {
    const { dialog } = await review({ 'GET /vendors': { items: [{ ...vendor, partbookCompanyId: 'c0' }] } });
    expect(await within(dialog).findByText('Acme is already linked to another company.')).toBeTruthy();
    expect((within(dialog).getByRole('button', { name: 'Link to Acme' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('says so when Load latest finds the vendor gone', async () => {
    const info = vi.spyOn(toaster, 'info');
    let gone = false;
    const { dialog } = await review({
      'GET /vendors': () => ({ items: gone ? [] : [vendor] }),
      'PUT /vendors/v1': () => { gone = true; return apiError(412, 'version_conflict'); },
    });
    const link = () => within(dialog).getByRole('button', { name: 'Link to Acme' }) as HTMLButtonElement;
    await waitFor(() => expect(link().disabled).toBe(false));
    await click(link());
    await click(await within(dialog).findByRole('button', { name: 'Load latest' }));
    await waitFor(() => expect(info).toHaveBeenCalledWith({ title: 'This vendor no longer exists.' }));
    info.mockRestore();
  });
});

describe('VendorModal', () => {
  it('says so and closes when Load latest finds the vendor gone', async () => {
    const info = vi.spyOn(toaster, 'info');
    const onClose = vi.fn();
    let gone = false;
    renderWithHub(<VendorModal open vendor={vendor} onClose={onClose} />, {
      'GET /meta': meta,
      'GET /vendors': () => ({ items: gone ? [] : [vendor] }),
      'PUT /vendors/v1': () => { gone = true; return apiError(412, 'version_conflict'); },
    });
    const dialog = await screen.findByRole('dialog');
    await click(within(dialog).getByRole('button', { name: 'Save' }));
    await click(await within(dialog).findByRole('button', { name: 'Load latest' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(info).toHaveBeenCalledWith({ title: 'This vendor no longer exists.' });
    info.mockRestore();
  });
});
