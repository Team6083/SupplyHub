/**
 * Filling a new delivery from scan results: which jobs are listed and in what order, how a job's summary becomes box
 * lines, and how they join what is already in the form. Pure functions; the requests are in src/api/scantally.
 */
import type { Job, SummaryLine } from '../../api/scantally/generated/model';
import { emptyLine, type BoxLineDraft } from './BoxLineCard';
import { isEmptyDraft } from './deliveryDraft';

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

export interface ScanPreview {
  /** Items with a SKU, one per SKU (the rows of several locations added up). */
  matched: ScanItem[];
  /** Barcodes without a SKU: the barcode is the name, for the user to correct. */
  unresolved: ScanItem[];
  /** Left out because the quantity is not a whole number of at least 1. */
  skipped: { key: string; label: string; quantity: number }[];
}

/** What identifies a line without a SKU: the code it was counted by, or the barcode as scanned when that is empty. */
function codeOf(line: SummaryLine): string {
  const first = line.barcodes[0];
  return first?.convertedCode || first?.barcode || line.lineKey;
}

export function previewSummary(lines: SummaryLine[]): ScanPreview {
  const matched = new Map<string, ScanItem>();
  const unresolved = new Map<string, ScanItem>();
  for (const line of lines) {
    const sku = line.lineType === 'sku' ? (line.sku?.trim() ?? '') : '';
    const code = sku || codeOf(line);
    const group = sku ? matched : unresolved;
    const item = group.get(code) ?? { key: `${sku ? 'sku' : 'code'}:${code}`, sku, name: sku ? '' : code, quantity: 0 };
    item.quantity += line.quantity;
    const name = line.displayName.trim();
    if (sku && !item.name && name !== sku) item.name = name;
    group.set(code, item);
  }
  const usable = (i: ScanItem) => Number.isSafeInteger(i.quantity) && i.quantity >= 1;
  const all = [...matched.values(), ...unresolved.values()];
  return {
    matched: [...matched.values()].filter(usable),
    unresolved: [...unresolved.values()].filter(usable),
    skipped: all.filter((i) => !usable(i)).map((i) => ({ key: i.key, label: i.sku || i.name, quantity: i.quantity })),
  };
}

export function toDraftLines(items: ScanItem[], key: () => string): BoxLineDraft[] {
  return items.map((i) => ({ ...emptyLine(key()), sku: i.sku, name: i.name, good: String(i.quantity) }));
}

/** An untouched blank first line makes way for the new ones; anything typed stays, with the new lines after it. */
export function mergeLines(current: BoxLineDraft[], added: BoxLineDraft[]): BoxLineDraft[] {
  if (added.length === 0) return current;
  const [first, ...rest] = current;
  const blank = first && isEmptyDraft({ receivedAt: '', source: '', note: '', lines: [first] });
  return [...(blank ? rest : current), ...added];
}

/** The note field is one line: the new text follows what is there. */
export function appendNote(note: string, line: string): string {
  const text = line.replace(/\s+/g, ' ').trim();
  if (note.includes(text)) return note;
  return note.trim() ? `${note.trim()}; ${text}` : text;
}
