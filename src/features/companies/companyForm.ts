import { z } from 'zod';
import type { Company, CompanyCreate, CompanyPatch } from '../../api/partbook/generated/model';
import { requiredText } from '../../components/ui/form';
import { safeHttpUrl } from '../../lib/safeHttpUrl';

/** partbook's CurrencyCode rule: three uppercase ASCII letters. */
export const CURRENCY_RE = /^[A-Z]{3}$/;

export const companySchema = z.object({
  name: requiredText(200),
  /** One alias per line. */
  aliases: z.string(),
  website: z.string().trim().refine((v) => v === '' || safeHttpUrl(v) !== undefined, 'companies:badUrl'),
  description: z.string().max(2000, 'common:validation.tooLong'),
  /** '' for no default currency. */
  currency: z.string().trim().refine((v) => v === '' || CURRENCY_RE.test(v), 'companies:badCurrency'),
  roles: z.array(z.enum(['supplier', 'manufacturer'])).min(1, 'companies:roleRequired'),
});

export type CompanyValues = z.infer<typeof companySchema>;

export function companyValues(c: Company | null): CompanyValues {
  return {
    name: c?.name ?? '',
    aliases: (c?.aliases ?? []).join('\n'),
    website: c?.website ?? '',
    description: c?.description ?? '',
    currency: c?.defaultCurrency ?? '',
    roles: c ? [...(c.isSupplier ? ['supplier' as const] : []), ...(c.isManufacturer ? ['manufacturer' as const] : [])] : ['supplier'],
  };
}

/** The values as partbook stores them: trimmed, empty website and currency as null. */
export function createBody(v: CompanyValues): CompanyCreate {
  return {
    name: v.name.trim(),
    aliases: v.aliases.split('\n').map((a) => a.trim()).filter(Boolean),
    website: v.website.trim() || null,
    description: v.description.trim(),
    defaultCurrency: v.currency.trim() || null,
    isSupplier: v.roles.includes('supplier'),
    isManufacturer: v.roles.includes('manufacturer'),
  };
}

/** A PATCH with only the fields that differ from `company`; empty when nothing changed. */
export function patchBody(company: Company, v: CompanyValues): CompanyPatch {
  const next = createBody(v);
  const patch: CompanyPatch = {};
  if (next.name !== company.name) patch.name = next.name;
  if (next.website !== company.website) patch.website = next.website;
  if (next.description !== company.description) patch.description = next.description;
  if (next.defaultCurrency !== company.defaultCurrency) patch.defaultCurrency = next.defaultCurrency;
  if (next.isSupplier !== company.isSupplier) patch.isSupplier = next.isSupplier;
  if (next.isManufacturer !== company.isManufacturer) patch.isManufacturer = next.isManufacturer;
  if (next.aliases!.join('\n') !== company.aliases.join('\n')) patch.aliases = next.aliases;
  return patch;
}

/** The form field a server field error (a JSON path of CompanyCreate/CompanyPatch) belongs to. */
export function companyField(field: string): keyof CompanyValues | undefined {
  const base = field.replace(/\[\d+\]$/, '');
  switch (base) {
    case 'name':
    case 'aliases':
    case 'website':
    case 'description':
      return base;
    case 'defaultCurrency':
      return 'currency';
    case 'isSupplier':
    case 'isManufacturer':
      return 'roles';
  }
  return undefined;
}
