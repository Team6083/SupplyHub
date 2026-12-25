import { renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { fakeApi } from '../../test/fakeApi';
import { ApiContext } from '../context';
import { getGetPartQueryKey, getListManufacturerPartsQueryKey, getListPartsQueryKey, getListPartVariantsQueryKey, getListSupplierPartsQueryKey } from './generated/endpoints';
import type { ManufacturerPart, SupplierPart } from './generated/model';
import { useCreateManufacturerPart, useManufacturerPartWrite, useSupplierPartWrite, useUpdateCompany, useUpdatePart } from './mutations';

const mpart = { id: 'm1', partId: 'p1', companyId: 'c1', mpn: 'X-1', version: 1 } as ManufacturerPart;
const spart = { id: 's1', partId: 'p1', companyId: 'c1', sku: 'S-1', version: 1 } as SupplierPart;

const lists = {
  parts: getListPartsQueryKey({ include: 'manufacturerParts' }),
  mparts: getListManufacturerPartsQueryKey({ companyId: 'c1', include: 'part' }),
  sparts: getListSupplierPartsQueryKey({ companyId: 'c1', include: 'part' }),
};

/** Runs one write with the three lists cached, and tells which of them it marked stale. */
async function staleAfter<T>(useWrite: () => { mutateAsync: (vars: T) => Promise<unknown> }, vars: T, created: object = mpart) {
  const api = fakeApi({
    'POST /parts/p1/manufacturer-parts': created,
    'PATCH /manufacturer-parts/m1': mpart,
    'PATCH /supplier-parts/s1': spart,
    'PATCH /companies/c1': { id: 'c1', name: 'Acme Ltd', version: 2 },
    'PATCH /parts/p1': { id: 'p1', name: 'M4 screw', variantOfId: null, version: 2 },
  });
  const qc = new QueryClient();
  for (const key of Object.values(lists)) qc.setQueryData(key, { items: [], nextCursor: null });
  const { result } = renderHook(useWrite, {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={qc}><ApiContext.Provider value={{ partbook: api.partbook }}>{children}</ApiContext.Provider></QueryClientProvider>
    ),
  });
  await result.current.mutateAsync(vars);
  return Object.entries(lists).filter(([, key]) => qc.getQueryState(key)!.isInvalidated).map(([name]) => name);
}

describe('lists a write makes stale', () => {
  it('a new or changed manufacturer part: the parts list and the lists by company', async () => {
    expect(await staleAfter(() => useCreateManufacturerPart('p1'), { companyId: 'c1', mpn: 'X-1' })).toEqual(['parts', 'mparts']);
    expect(await staleAfter(useManufacturerPartWrite, { row: mpart, patch: { mpn: 'X-2' } })).toEqual(['parts', 'mparts']);
  });

  it('a manufacturer part created with its supplier part: the lists of both', async () => {
    expect(await staleAfter(() => useCreateManufacturerPart('p1'), { companyId: 'c1', mpn: 'X-1', supplierPart: { sku: 'S-1' } }, { ...mpart, supplierPart: spart }))
      .toEqual(['parts', 'mparts', 'sparts']);
  });

  it('a changed supplier part: the parts search (by SKU) and the lists by company', async () => {
    expect(await staleAfter(useSupplierPartWrite, { row: spart, patch: { sku: 'S-2' } })).toEqual(['parts', 'sparts']);
  });

  it('a renamed company: the parts list, which names manufacturers', async () => {
    expect(await staleAfter(() => useUpdateCompany('c1'), { version: 1, patch: { name: 'Acme Ltd' } })).toEqual(['parts']);
  });

  it('a renamed part: the lists by company too, which include its name', async () => {
    expect(await staleAfter(() => useUpdatePart('p1'), { version: 1, patch: { name: 'M4 screw' } })).toEqual(['parts', 'mparts', 'sparts']);
  });

  it('a changed list of what variants fill in: the cached variants and their list, not other parts', async () => {
    const api = fakeApi({ 'PATCH /parts/p1': { id: 'p1', variantOfId: null, variantParameters: ['len'], version: 2 } });
    const qc = new QueryClient();
    const keys = {
      variant: getGetPartQueryKey('v1'), other: getGetPartQueryKey('v2'), list: getListPartVariantsQueryKey('p1'), otherList: getListPartVariantsQueryKey('p9'),
    };
    qc.setQueryData<object>(keys.variant, { id: 'v1', variantOfId: 'p1' });
    qc.setQueryData<object>(keys.other, { id: 'v2', variantOfId: 'p9' });
    qc.setQueryData(keys.list, { items: [], nextCursor: null });
    qc.setQueryData(keys.otherList, { items: [], nextCursor: null });
    const { result } = renderHook(() => useUpdatePart('p1'), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={qc}><ApiContext.Provider value={{ partbook: api.partbook }}>{children}</ApiContext.Provider></QueryClientProvider>
      ),
    });
    await result.current.mutateAsync({ version: 1, patch: { variantParameters: ['len'] } });
    expect(Object.entries(keys).filter(([, key]) => qc.getQueryState(key)!.isInvalidated).map(([name]) => name)).toEqual(['variant', 'list']);
    expect(qc.getQueryData(getGetPartQueryKey('p1'))).toMatchObject({ variantParameters: ['len'] });
  });
});
