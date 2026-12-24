/*
 * One company file of an external source: read, edited (see lib/yamlEdit.ts), and matched with the company form.
 * Pure.
 */
import type { Company } from '../../api/partbook/generated/model';
import { editRecord, keptText, parse, readRecord, text, theRoot, withoutBom, type RecordSpec, type RecordValues } from '../../lib/yamlEdit';
import { companyValues, createBody, patchBody, type CompanyValues } from './companyForm';

/** The fields of a company file that can be edited here (and the key, which cannot), defaults filled in. */
export interface FileCompany {
  key: string;
  name: string;
  website: string;
  description: string;
  isManufacturer: boolean;
  isSupplier: boolean;
  aliases: string[];
  defaultCurrency: string;
}

const SPEC: RecordSpec = {
  order: ['key', 'adopt', 'name', 'website', 'description', 'isManufacturer', 'isSupplier', 'aliases', 'defaultCurrency'],
  texts: { name: '', website: '', description: '', defaultCurrency: '' },
  flags: { isManufacturer: false, isSupplier: false },
  lists: ['aliases'],
};

export function readCompanyFile(source: string): FileCompany {
  const root = parse(withoutBom(source));
  return { key: text(root, 'key') ?? '', ...readRecord(root, SPEC) } as FileCompany;
}

/** The file with the fields of `next` that differ from what it says; the same string when none does. */
export const editCompanyFile = (source: string, next: FileCompany): string =>
  editRecord(source, theRoot, SPEC, next as unknown as RecordValues);

/** The form's values for a file. */
export const companyFileValues = (file: FileCompany): CompanyValues => ({
  name: file.name,
  aliases: file.aliases.join('\n'),
  website: file.website,
  description: file.description,
  currency: file.defaultCurrency,
  roles: [...(file.isSupplier ? ['supplier' as const] : []), ...(file.isManufacturer ? ['manufacturer' as const] : [])],
});

/** The aliases of the textarea; an entry that was left alone stays as the file has it. */
function aliasesOf(old: string[], value: string): string[] {
  if (value === old.join('\n')) return old;
  const kept = new Map(old.map((a) => [a.trim(), a]));
  return value.split('\n').map((a) => a.trim()).filter(Boolean).map((a) => kept.get(a) ?? a);
}

/** What the file should say after the form: a field that was left alone stays as the file has it. */
export function suggestedCompany(file: FileCompany, values: CompanyValues): FileCompany {
  const body = createBody(values);
  return {
    key: file.key,
    name: keptText(file.name, values.name),
    website: keptText(file.website, values.website),
    description: keptText(file.description, values.description),
    isManufacturer: body.isManufacturer === true,
    isSupplier: body.isSupplier === true,
    aliases: aliasesOf(file.aliases, values.aliases),
    defaultCurrency: keptText(file.defaultCurrency, values.currency),
  };
}

/** Whether the file says something else than the app shows: a change in git that has not been applied yet. */
export function companyDiffers(file: FileCompany, company: Company): boolean {
  const written = companyFileValues(file);
  return Object.keys(patchBody(company, written)).length > 0 && Object.keys(patchBody(company, companyValues(company))).length === 0;
}
