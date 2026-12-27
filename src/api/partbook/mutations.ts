import { useQueryClient } from '@tanstack/react-query';
import { useGuardedMutation } from '../useGuardedMutation';
import { writeVersioned } from '../versioned';
import { ALL_STATUSES, invalidateLists } from './cache';
import {
  activateManufacturerPart,
  activatePart,
  activateSupplierPart,
  createCompany,
  createManufacturerPart,
  createPart,
  createSupplierPart,
  deactivateManufacturerPart,
  deactivatePart,
  deactivateSupplierPart,
  deletePartParameter,
  getGetCompanyQueryKey,
  getGetManufacturerPartQueryKey,
  getGetPartQueryKey,
  getGetSupplierPartQueryKey,
  getListPartManufacturerPartsQueryKey,
  getListPartSupplierPartsQueryKey,
  setPartParameter,
  updateCompany,
  updateManufacturerPart,
  updatePart,
  updateSupplierPart,
} from './generated/endpoints';
import type {
  Company,
  CompanyCreate,
  CompanyPatch,
  ManufacturerPart,
  ManufacturerPartCreate,
  ManufacturerPartPatch,
  ManufacturerPartWithSupplierPart,
  ParameterPut,
  Part,
  PartCreate,
  PartPatch,
  SupplierPart,
  SupplierPartCreate,
  SupplierPartPatch,
} from './generated/model';

/*
 * Every write of partbook data. After a successful write the response (partbook returns the whole resource) is put
 * into the cache under the resource's own key, then the lists that show it are invalidated. A write on an existing
 * record sends `If-Match` with its version: the cached record's for a part or company (read when the write runs,
 * behind earlier writes on the same record), the row's for a manufacturer or supplier part.
 */

const PARTS = '/partbook/parts';
const COMPANIES = '/partbook/companies';
const MPARTS = '/partbook/manufacturer-parts';
const SPARTS = '/partbook/supplier-parts';

export type PartAction = 'deactivate' | 'activate';

/** Creates a part (maintainers). A variant also changes its template part's variant list. */
export function useCreatePart() {
  const qc = useQueryClient();
  return useGuardedMutation<PartCreate, Part>({
    mutationFn: (body) => createPart(body),
    onSuccess: async (part) => {
      qc.setQueryData(getGetPartQueryKey(part.id), part);
      await invalidateLists(qc, PARTS, ...(part.variantOfId ? [`${PARTS}/${part.variantOfId}/variants`] : []));
    },
  });
}

/** Where a changed part shows: the search, its template part's variants, and by name in the lists by company. */
function afterPartWrite(qc: ReturnType<typeof useQueryClient>, part: Part) {
  qc.setQueryData(getGetPartQueryKey(part.id), part);
  return invalidateLists(qc, PARTS, MPARTS, SPARTS, ...(part.variantOfId ? [`${PARTS}/${part.variantOfId}/variants`] : []));
}

/**
 * A template part's list of what its variants fill in decides what those report as missing, and its image is shown by
 * those without one: its variants' list and every cached variant are stale. (The template part itself, also as a lookup, is the response just cached.)
 */
function afterTemplateWrite(qc: ReturnType<typeof useQueryClient>, templatePartId: string) {
  return Promise.all([
    invalidateLists(qc, `${PARTS}/${templatePartId}/variants`),
    qc.invalidateQueries({ predicate: (q) => (q.state.data as Part | undefined)?.variantOfId === templatePartId }),
  ]);
}

/** The conflict-lock key of a part: every write on its version (fields, parameters, status) shares it. */
export const partKey = (id: string) => `part:${id}`;
export const companyKey = (id: string) => `company:${id}`;
export const manufacturerPartKey = (id: string) => `mpart:${id}`;
export const supplierPartKey = (id: string) => `spart:${id}`;

/** The version of the data the user acted on, sent as If-Match. */
export interface Versioned {
  version: number;
}

/** PATCH /parts/{id}: only the changed fields (`status` and `parameters` never go in a patch). */
export function useUpdatePart(partId: string) {
  const qc = useQueryClient();
  return useGuardedMutation<Versioned & { patch: PartPatch }, Part>({
    mutationFn: ({ version, patch }) => writeVersioned(partKey(partId), version, (h) => updatePart(partId, patch, h)),
    onSuccess: (part, { patch }) => Promise.all([afterPartWrite(qc, part), (patch.variantParameters || (patch.images && part.isTemplate)) && afterTemplateWrite(qc, part.id)]),
    conflictKeys: () => [getGetPartQueryKey(partId)],
  });
}

/** PUT /parts/{id}/parameters/{templateId}: sets the part's own value (it carries the part's version). */
export function useSetPartParameter(partId: string) {
  const qc = useQueryClient();
  return useGuardedMutation<Versioned & { templateId: string } & ParameterPut, Part>({
    mutationFn: ({ version, templateId, ...body }) =>
      writeVersioned(partKey(partId), version, (h) => setPartParameter(partId, templateId, body, h)),
    onSuccess: (part) => afterPartWrite(qc, part),
    conflictKeys: () => [getGetPartQueryKey(partId)],
  });
}

/** DELETE /parts/{id}/parameters/{templateId}: clears the part's own value (an inherited one shows again). */
export function useClearPartParameter(partId: string) {
  const qc = useQueryClient();
  return useGuardedMutation<Versioned & { templateId: string }, Part>({
    mutationFn: ({ version, templateId }) =>
      writeVersioned(partKey(partId), version, (h) => deletePartParameter(partId, templateId, h)),
    onSuccess: (part) => afterPartWrite(qc, part),
    conflictKeys: () => [getGetPartQueryKey(partId)],
  });
}

/** POST /parts/{id}/deactivate and /activate. */
export function usePartStatus(partId: string) {
  const qc = useQueryClient();
  return useGuardedMutation<Versioned & { action: PartAction }, Part>({
    mutationFn: ({ version, action }) =>
      writeVersioned(partKey(partId), version, (h) => (action === 'deactivate' ? deactivatePart(partId, h) : activatePart(partId, h))),
    onSuccess: (part) => afterPartWrite(qc, part),
    conflictKeys: () => [getGetPartQueryKey(partId)],
  });
}

/** Creates a company (maintainers). */
export function useCreateCompany() {
  const qc = useQueryClient();
  return useGuardedMutation<CompanyCreate, Company>({
    mutationFn: (body) => createCompany(body),
    onSuccess: async (company) => {
      qc.setQueryData(getGetCompanyQueryKey(company.id), company);
      await invalidateLists(qc, COMPANIES);
    },
  });
}

/** PATCH /companies/{id} with the cached company's version; a stale one is a version conflict. */
export function useUpdateCompany(companyId: string) {
  const qc = useQueryClient();
  return useGuardedMutation<Versioned & { patch: CompanyPatch }, Company>({
    mutationFn: ({ version, patch }) => writeVersioned(companyKey(companyId), version, (h) => updateCompany(companyId, patch, h)),
    onSuccess: async (company) => {
      qc.setQueryData(getGetCompanyQueryKey(company.id), company);
      // The parts list names the manufacturers.
      await invalidateLists(qc, COMPANIES, PARTS);
    },
    conflictKeys: () => [getGetCompanyQueryKey(companyId)],
  });
}

/** Where a manufacturer part shows: its part's list, the lists by company, and the parts list (shown and searched). */
function afterManufacturerPartWrite(qc: ReturnType<typeof useQueryClient>, m: ManufacturerPart) {
  qc.setQueryData(getGetManufacturerPartQueryKey(m.id), m);
  return Promise.all([
    qc.invalidateQueries({ queryKey: getListPartManufacturerPartsQueryKey(m.partId, ALL_STATUSES) }),
    invalidateLists(qc, MPARTS, PARTS),
  ]);
}

/** POST /parts/{id}/manufacturer-parts; with `supplierPart` in the body, the response holds the created one too. */
export function useCreateManufacturerPart(partId: string) {
  const qc = useQueryClient();
  return useGuardedMutation<ManufacturerPartCreate, ManufacturerPartWithSupplierPart>({
    mutationFn: (body) => createManufacturerPart(partId, body),
    // The manufacturer part is cached as a GET returns it, without the supplier part.
    onSuccess: ({ supplierPart, ...m }) => Promise.all([afterManufacturerPartWrite(qc, m), supplierPart && afterSupplierPartWrite(qc, supplierPart)]),
  });
}

/** PATCH, deactivate or activate of one manufacturer part; `row` is the part as listed (its version is sent). */
export function useManufacturerPartWrite() {
  const qc = useQueryClient();
  type Vars = { row: ManufacturerPart; patch?: ManufacturerPartPatch; action?: PartAction };
  return useGuardedMutation<Vars, ManufacturerPart>({
    mutationFn: ({ row, patch, action }) =>
      writeVersioned(manufacturerPartKey(row.id), row.version, (h) =>
        action === 'deactivate' ? deactivateManufacturerPart(row.id, h) : action === 'activate' ? activateManufacturerPart(row.id, h) : updateManufacturerPart(row.id, patch ?? {}, h),
      ),
    onSuccess: (m) => afterManufacturerPartWrite(qc, m),
    conflictKeys: ({ row }) => [getListPartManufacturerPartsQueryKey(row.partId, ALL_STATUSES)],
  });
}

/** Where a supplier part shows: its part's list, the lists by company, and the parts search (by SKU). */
function afterSupplierPartWrite(qc: ReturnType<typeof useQueryClient>, s: SupplierPart) {
  qc.setQueryData(getGetSupplierPartQueryKey(s.id), s);
  return Promise.all([
    qc.invalidateQueries({ queryKey: getListPartSupplierPartsQueryKey(s.partId, ALL_STATUSES) }),
    invalidateLists(qc, SPARTS, PARTS),
  ]);
}

/** POST /parts/{id}/supplier-parts. */
export function useCreateSupplierPart(partId: string) {
  const qc = useQueryClient();
  return useGuardedMutation<SupplierPartCreate, SupplierPart>({
    mutationFn: (body) => createSupplierPart(partId, body),
    onSuccess: (s) => afterSupplierPartWrite(qc, s),
  });
}

/** The same for a part that was just created, whose id is not known when the form is shown. */
export function useCreateSupplierPartOf() {
  const qc = useQueryClient();
  return useGuardedMutation<{ partId: string; body: SupplierPartCreate }, SupplierPart>({
    mutationFn: ({ partId, body }) => createSupplierPart(partId, body),
    onSuccess: (s) => afterSupplierPartWrite(qc, s),
  });
}

/** PATCH, deactivate or activate of one supplier part; `row` is the part as listed (its version is sent). */
export function useSupplierPartWrite() {
  const qc = useQueryClient();
  type Vars = { row: SupplierPart; patch?: SupplierPartPatch; action?: PartAction };
  return useGuardedMutation<Vars, SupplierPart>({
    mutationFn: ({ row, patch, action }) =>
      writeVersioned(supplierPartKey(row.id), row.version, (h) =>
        action === 'deactivate' ? deactivateSupplierPart(row.id, h) : action === 'activate' ? activateSupplierPart(row.id, h) : updateSupplierPart(row.id, patch ?? {}, h),
      ),
    onSuccess: (s) => afterSupplierPartWrite(qc, s),
    conflictKeys: ({ row }) => [getListPartSupplierPartsQueryKey(row.partId, ALL_STATUSES)],
  });
}
