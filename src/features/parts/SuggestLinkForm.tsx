import { zodResolver } from '@hookform/resolvers/zod';
import { useCallback, useState, type ReactNode } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useListPartManufacturerParts } from '../../api/partbook/generated/endpoints';
import type { Company, ManufacturerPart, Part, SupplierPart } from '../../api/partbook/generated/model';
import { ALL_STATUSES } from '../../api/partbook/cache';
import { useFieldError } from '../../components/ui/form';
import { SelectField } from '../../components/ui/select';
import { useAllCompanies, useUnits } from '../catalog/reference';
import { SuggestEditor } from '../catalog/SuggestEditor';
import { SuggestLoader, type Read } from '../catalog/SuggestLoader';
import type { SuggestTarget } from '../catalog/suggestTarget';
import {
  editLinkFile, manufacturerFileValues, manufacturerPartDiffers, readLinkFile, suggestedManufacturerPart, suggestedSupplierPart,
  supplierFileValues, supplierPartDiffers, type Keys, type LinkFile, type LinkList,
} from './linkFile';
import { ManufacturerPartFields } from './ManufacturerPartFields';
import { manufacturerPartSchema, supplierPartSchema } from './partLinkForms';
import { SupplierPartFields } from './SupplierPartFields';

export type SuggestLinkProps = { part: Part; target: SuggestTarget } & (
  | { list: 'manufacturerParts'; row: ManufacturerPart }
  | { list: 'supplierParts'; row: SupplierPart }
);

/** The form of one manufacturer part or supplier part, filled from the file of its part. */
export default function SuggestLinkForm(props: SuggestLinkProps) {
  const companies = useAllCompanies();
  const units = useUnits();
  const mparts = useListPartManufacturerParts(props.part.id, ALL_STATUSES);
  return props.list === 'manufacturerParts'
    ? <Loaded list="manufacturerParts" target={props.target} needs={[companies, units, mparts]}>
        {(current, text) => <ManufacturerEditor row={props.row} target={props.target} current={current} text={text} />}
      </Loaded>
    : <Loaded list="supplierParts" target={props.target} needs={[companies, units, mparts]}>
        {(current, text) => <SupplierEditor part={props.part} row={props.row} target={props.target} current={current} text={text} />}
      </Loaded>;
}

function Loaded<L extends LinkList>({ list, target, needs, children }: {
  list: L;
  target: SuggestTarget;
  needs: Parameters<typeof SuggestLoader>[0]['needs'];
  children: (current: LinkFile<L>, text: string) => ReactNode;
}) {
  const { key } = target.managedBy;
  const read = useCallback((text: string): Read<LinkFile<L>> => {
    const record = readLinkFile(text, list, key);
    return record ? { record } : { problem: 'notInFile' };
  }, [list, key]);
  return <SuggestLoader target={target} read={read} needs={needs}>{children}</SuggestLoader>;
}

/** The app's records by id, as the file names them. */
function useKeys(partId: string): Keys {
  const { companies } = useAllCompanies();
  const { units } = useUnits();
  const mparts = useListPartManufacturerParts(partId, ALL_STATUSES).data?.items ?? [];
  return {
    company: (id) => companies.find((c) => c.id === id)?.managedBy?.key,
    manufacturerPart: (id) => mparts.find((m) => m.id === id)?.managedBy?.key,
    unit: (symbol) => units.find((u) => u.symbol === symbol || u.aliases.includes(symbol))?.symbol ?? symbol,
  };
}

/** The companies of the source with the role, by key; the file's own stays listed whatever it is. */
function useCompanyOptions(source: string, role: 'isManufacturer' | 'isSupplier', current: string) {
  const { companies } = useAllCompanies();
  const ours = companies.filter((c): c is Company & { managedBy: NonNullable<Company['managedBy']> } => c.managedBy?.source === source);
  const options = ours.filter((c) => c[role]).map((c) => ({ value: c.managedBy.key, label: c.name }));
  if (current && !options.some((o) => o.value === current)) options.unshift({ value: current, label: ours.find((c) => c.managedBy.key === current)?.name ?? current });
  return options;
}

function ManufacturerEditor({ row, target, current, text }: { row: ManufacturerPart; target: SuggestTarget; current: LinkFile<'manufacturerParts'>; text: string }) {
  const { t } = useTranslation('parts');
  const fieldError = useFieldError();
  const form = useForm({ resolver: zodResolver(manufacturerPartSchema), defaultValues: manufacturerFileValues(current.record) });
  const keys = useKeys(row.partId);
  const [stale] = useState(() => manufacturerPartDiffers(current.record, row, keys));
  const companies = useCompanyOptions(target.managedBy.source, 'isManufacturer', current.record.company);
  return (
    <SuggestEditor
      target={target} text={text} form={form} stale={stale}
      edit={(values) => editLinkFile(text, 'manufacturerParts', suggestedManufacturerPart(current.record, values))}
    >
      <ManufacturerPartFields form={form}>
        <Controller control={form.control} name="companyId" render={({ field }) => (
          <SelectField label={t('manufacturer')} required value={field.value} onChange={field.onChange} errorText={fieldError(form.formState.errors.companyId)} options={companies} />
        )} />
      </ManufacturerPartFields>
    </SuggestEditor>
  );
}

function SupplierEditor({ part, row, target, current, text }: { part: Part; row: SupplierPart; target: SuggestTarget; current: LinkFile<'supplierParts'>; text: string }) {
  const { t } = useTranslation('parts');
  const fieldError = useFieldError();
  const form = useForm({ resolver: zodResolver(supplierPartSchema), defaultValues: supplierFileValues(current.record) });
  const keys = useKeys(part.id);
  const [stale] = useState(() => supplierPartDiffers(current.record, row, keys));
  const companies = useCompanyOptions(target.managedBy.source, 'isSupplier', current.record.company);
  const chosen = current.record.manufacturerPart;
  const manufacturerParts = current.manufacturerParts.map((m) => ({ value: m.key, label: m.mpn || m.key }));
  if (chosen && !manufacturerParts.some((o) => o.value === chosen)) manufacturerParts.unshift({ value: chosen, label: chosen });
  const err = form.formState.errors;
  return (
    <SuggestEditor
      target={target} text={text} form={form} stale={stale}
      edit={(values) => editLinkFile(text, 'supplierParts', suggestedSupplierPart(current.record, values))}
    >
      <Controller control={form.control} name="companyId" render={({ field }) => (
        <SelectField label={t('supplier')} required value={field.value} onChange={field.onChange} errorText={fieldError(err.companyId)} options={companies} />
      )} />
      {/* The part's unit as the file has it, which the pack unit goes with. */}
      <SupplierPartFields form={form} part={{ unit: keys.unit(current.unit) || null }}>
        <Controller control={form.control} name="manufacturerPartId" render={({ field }) => (
          <SelectField label={t('manufacturerPart')} value={field.value} onChange={field.onChange} errorText={fieldError(err.manufacturerPartId)}
            placeholder={t('noManufacturerPart')} options={manufacturerParts} />
        )} />
      </SupplierPartFields>
    </SuggestEditor>
  );
}
