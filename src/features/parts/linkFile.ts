/*
 * A manufacturer part or supplier part in the file of its part (see lib/yamlEdit.ts): read, edited, and matched with
 * the forms of the app. In a file, companies and manufacturer parts are named by their keys. Pure.
 */
import { isMap, isSeq } from 'yaml';
import type { ManufacturerPart, SupplierPart } from '../../api/partbook/generated/model';
import {
  editRecord, FileError, keptText, pairOf, parse, readRecord, text, withoutBom,
  type Locate, type RecordSpec, type RecordValues, type YamlMap,
} from '../../lib/yamlEdit';
import type { ManufacturerPartValues, SupplierPartValues } from './partLinkForms';

export interface FileManufacturerPart {
  key: string;
  company: string;
  mpn: string;
  url: string;
  description: string;
}

export interface FileSupplierPart {
  key: string;
  company: string;
  /** "" for none. */
  manufacturerPart: string;
  sku: string;
  url: string;
  /** The product barcode. */
  gtin: string;
  packQuantity: string;
  /** "" follows the part's unit. */
  packUnit: string;
  description: string;
}

export interface LinkRecords {
  manufacturerParts: FileManufacturerPart;
  supplierParts: FileSupplierPart;
}
export type LinkList = keyof LinkRecords;

const SPECS: Record<LinkList, RecordSpec> = {
  manufacturerParts: {
    order: ['key', 'adopt', 'company', 'mpn', 'url', 'description'],
    texts: { company: '', mpn: '', url: '', description: '' },
  },
  supplierParts: {
    order: ['key', 'adopt', 'company', 'manufacturerPart', 'sku', 'url', 'gtin', 'packQuantity', 'packUnit', 'description'],
    texts: { company: '', manufacturerPart: '', sku: '', url: '', gtin: '', packQuantity: '1', packUnit: '', description: '' },
    // Unquoted, other YAML tools read a barcode as a number and drop its leading zeros.
    quoted: ['gtin'],
  },
};

function itemsOf(root: YamlMap, list: LinkList): YamlMap[] {
  const node = pairOf(root, list)?.value;
  if (node == null || !isSeq(node)) return [];
  return node.items.map((item) => {
    if (!isMap(item)) throw new FileError('field');
    return item as YamlMap;
  });
}

const itemAt = (list: LinkList, key: string): Locate => (root) => {
  const found = itemsOf(root, list).filter((item) => text(item, 'key') === key);
  if (found.length !== 1) throw new FileError('field');
  return found[0]!;
};

export interface LinkFile<L extends LinkList> {
  record: LinkRecords[L];
  /** The part's unit, "" for pieces. */
  unit: string;
  /** The manufacturer parts of the same file. */
  manufacturerParts: { key: string; mpn: string }[];
}

/** The item `key` of a list of a part file, or undefined when the file does not hold it. */
export function readLinkFile<L extends LinkList>(source: string, list: L, key: string): LinkFile<L> | undefined {
  const root = parse(withoutBom(source));
  if (!itemsOf(root, list).some((item) => text(item, 'key') === key)) return undefined;
  return {
    record: { key, ...readRecord(itemAt(list, key)(root), SPECS[list]) } as unknown as LinkRecords[L],
    unit: text(root, 'unit') ?? '',
    manufacturerParts: itemsOf(root, 'manufacturerParts').flatMap((m) => {
      const own = text(m, 'key');
      return own ? [{ key: own, mpn: text(m, 'mpn') ?? '' }] : [];
    }),
  };
}

/** The file with the fields of the item `next.key` that differ; the same string when none does. */
export const editLinkFile = <L extends LinkList>(source: string, list: L, next: LinkRecords[L]): string =>
  editRecord(source, itemAt(list, next.key), SPECS[list], next as unknown as RecordValues);

// The forms of the app, filled with keys where they hold ids.

export const manufacturerFileValues = (m: FileManufacturerPart): ManufacturerPartValues =>
  ({ companyId: m.company, mpn: m.mpn, url: m.url, description: m.description });

export const supplierFileValues = (s: FileSupplierPart): SupplierPartValues => ({
  companyId: s.company,
  manufacturerPartId: s.manufacturerPart,
  sku: s.sku,
  url: s.url,
  gtin: s.gtin,
  packQuantity: s.packQuantity,
  packUnit: s.packUnit,
  description: s.description,
});

export const suggestedManufacturerPart = (file: FileManufacturerPart, v: ManufacturerPartValues): FileManufacturerPart => ({
  key: file.key,
  company: v.companyId,
  mpn: keptText(file.mpn, v.mpn),
  url: keptText(file.url, v.url),
  description: keptText(file.description, v.description),
});

export const suggestedSupplierPart = (file: FileSupplierPart, v: SupplierPartValues): FileSupplierPart => ({
  key: file.key,
  company: v.companyId,
  manufacturerPart: v.manufacturerPartId,
  sku: keptText(file.sku, v.sku),
  url: keptText(file.url, v.url),
  gtin: keptText(file.gtin, v.gtin),
  packQuantity: keptText(file.packQuantity, v.packQuantity),
  packUnit: v.packUnit,
  description: keptText(file.description, v.description),
});

/** How the app knows the records a file names by key. */
export interface Keys {
  company: (id: string) => string | undefined;
  manufacturerPart: (id: string) => string | undefined;
  unit: (symbol: string) => string;
}

/** Whether the file says something else than the app shows: a change in git that has not been applied yet. */
export function manufacturerPartDiffers(file: FileManufacturerPart, m: ManufacturerPart, keys: Keys): boolean {
  return (
    file.company !== keys.company(m.companyId) ||
    file.mpn.trim() !== m.mpn ||
    file.url.trim() !== (m.url ?? '') ||
    file.description.trim() !== m.description.trim()
  );
}

export function supplierPartDiffers(file: FileSupplierPart, s: SupplierPart, keys: Keys): boolean {
  return (
    file.company !== keys.company(s.companyId) ||
    file.manufacturerPart !== (s.manufacturerPartId ? keys.manufacturerPart(s.manufacturerPartId) : '') ||
    file.sku.trim() !== (s.sku ?? '') ||
    file.url.trim() !== (s.url ?? '') ||
    file.gtin.trim() !== (s.gtin ?? '') ||
    file.packQuantity.trim() !== s.packQuantity ||
    keys.unit(file.packUnit) !== keys.unit(s.packUnit ?? '') ||
    file.description.trim() !== s.description.trim()
  );
}
