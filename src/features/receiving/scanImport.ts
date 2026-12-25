/**
 * Filling a new delivery from scan results: which jobs are listed and in what order, how a job's summary becomes box
 * lines, and how they join what is already in the form. Pure functions; the requests are in src/api/scantally.
 */
import type { Job, SummaryLine } from '../../api/scantally/generated/model';
import { emptyLine, type BoxLineDraft } from './BoxLineCard';
import { isEmptyDraft } from './deliveryDraft';
import { byteLength, MAX_NAME_BYTES, MAX_SKU_BYTES, truncateBytes } from './limits';

/** Newest finished first. */
export function sortJobs<T extends Pick<Job, 'name' | 'closedAt'>>(jobs: T[]): T[] {
  return [...jobs].sort((a, b) => (b.closedAt ?? '').localeCompare(a.closedAt ?? '') || a.name.localeCompare(b.name));
}

export function filterJobs<T extends Pick<Job, 'name'>>(jobs: T[], text: string): T[] {
  const needle = text.trim().toLocaleLowerCase();
  return needle ? jobs.filter((j) => j.name.toLocaleLowerCase().includes(needle)) : jobs;
}

export interface ScanItem {
  /** Unique within one preview. */
  key: string;
  sku: string;
  name: string;
  quantity: number;
}

export interface SkippedItem {
  key: string;
  label: string;
  /** null when it is not known. */
  quantity: number | null;
  /** quantity: not a whole number of at least 1. noSplit: how many of each barcode was not recorded. */
  reason: 'quantity' | 'skuTooLong' | 'noSplit';
}

export interface ScanPreview {
  /** Items with a SKU, one per SKU (the rows of several locations added up). */
  matched: ScanItem[];
  /** Barcodes without a SKU: the barcode is the name, for the user to correct. */
  unresolved: ScanItem[];
  skipped: SkippedItem[];
}

/** What identifies a line without a SKU: the code it was counted by, or the barcode as scanned when that is empty. */
function codeOf(line: SummaryLine): string {
  const first = line.barcodes[0];
  return first?.convertedCode || first?.barcode || line.lineKey;
}

export function previewSummary(lines: SummaryLine[]): ScanPreview {
  const matched = new Map<string, ScanItem>();
  const unresolved = new Map<string, ScanItem>();
  const noSplit = new Set<string>();
  const add = (sku: string, code: string, quantity: number) => {
    const group = sku ? matched : unresolved;
    const item = group.get(code) ?? { key: `${sku ? 'sku' : 'code'}:${code}`, sku, name: sku ? '' : truncateBytes(code, MAX_NAME_BYTES), quantity: 0 };
    item.quantity += quantity;
    group.set(code, item);
    return item;
  };
  for (const line of lines) {
    // A rule that emptied the code put different barcodes on one line: each is its own item.
    if (line.unknownReason === 'conversion_empty' && line.barcodes.length > 0) {
      for (const b of line.barcodes) {
        const quantity = b.effectiveQuantity ?? (line.barcodes.length === 1 ? line.quantity : null);
        if (quantity === null) noSplit.add(b.barcode);
        add('', b.barcode, quantity ?? 0);
      }
      continue;
    }
    const sku = line.lineType === 'sku' ? (line.sku?.trim() ?? '') : '';
    const item = add(sku, sku || codeOf(line), line.quantity);
    const name = line.displayName.trim();
    if (sku && !item.name && name !== sku) item.name = truncateBytes(name, MAX_NAME_BYTES);
  }

  const preview: ScanPreview = { matched: [], unresolved: [], skipped: [] };
  const sort = (group: Map<string, ScanItem>, usable: ScanItem[]) => {
    for (const [code, item] of group) {
      const reason = byteLength(item.sku) > MAX_SKU_BYTES ? 'skuTooLong'
        : !item.sku && noSplit.has(code) ? 'noSplit'
        : !Number.isSafeInteger(item.quantity) || item.quantity < 1 ? 'quantity'
        : null;
      if (reason) preview.skipped.push({ key: item.key, label: item.sku || item.name, quantity: reason === 'noSplit' ? null : item.quantity, reason });
      else usable.push(item);
    }
  };
  sort(matched, preview.matched);
  sort(unresolved, preview.unresolved);
  return preview;
}

export function toDraftLines(items: ScanItem[], key: () => string): BoxLineDraft[] {
  return items.map((i) => ({ ...emptyLine(key()), sku: i.sku, name: i.name, good: String(i.quantity) }));
}

/** The form's lines that stay when others are added: all but an untouched blank first one. */
export function keptLines(current: BoxLineDraft[]): BoxLineDraft[] {
  const [first, ...rest] = current;
  return first && isEmptyDraft({ receivedAt: '', source: '', note: '', lines: [first] }) ? rest : current;
}

/** An untouched blank first line makes way for the new ones; anything typed stays, with the new lines after it. */
export function mergeLines(current: BoxLineDraft[], added: BoxLineDraft[]): BoxLineDraft[] {
  if (added.length === 0) return current;
  return [...keptLines(current), ...added];
}

/** The note field is one line: the new text follows what is there. */
export function appendNote(note: string, line: string): string {
  const text = line.replace(/\s+/g, ' ').trim();
  if (note.includes(text)) return note;
  return note.trim() ? `${note.trim()}; ${text}` : text;
}
