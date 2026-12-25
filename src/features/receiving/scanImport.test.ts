import { describe, expect, it } from 'vitest';
import type { SummaryLine } from '../../api/scantally/generated/model';
import { emptyLine } from './BoxLineCard';
import { appendNote, filterJobs, mergeLines, previewSummary, sortJobs, toDraftLines } from './scanImport';

const barcode = (code: string, converted = code) => ({ barcode: code, convertedCode: converted, source: null, ruleId: null, multiplier: 1, effectiveQuantity: 1, warnings: [] });
const line = (over: Partial<SummaryLine>): SummaryLine => ({
  lineKey: 'sku:A', lineType: 'sku', location: null, sku: 'A', displayName: 'Part A', quantity: 1, barcodes: [barcode('111')], unknownReason: null, ...over,
});

describe('job list', () => {
  const jobs = [
    { name: 'Old', closedAt: '2026-10-01T00:00:00Z' },
    { name: 'New shelf', closedAt: '2026-12-01T00:00:00Z' },
    { name: 'Never', closedAt: null },
    { name: 'Also new', closedAt: '2026-12-01T00:00:00Z' },
  ];

  it('is newest closed first, ties by name, without changing the input', () => {
    expect(sortJobs(jobs).map((j) => j.name)).toEqual(['Also new', 'New shelf', 'Old', 'Never']);
    expect(jobs[0]?.name).toBe('Old');
  });

  it('is filtered by name, ignoring case and outer spaces', () => {
    expect(filterJobs(jobs, '  NEW ').map((j) => j.name)).toEqual(['New shelf', 'Also new']);
    expect(filterJobs(jobs, '')).toHaveLength(4);
  });
});

describe('summary to form lines', () => {
  it('adds up one SKU across locations and takes the first name that says more than the SKU', () => {
    const { matched } = previewSummary([
      line({ lineKey: 'a1', location: 'L1', displayName: 'A', quantity: 2 }),
      line({ lineKey: 'a2', location: 'L2', displayName: 'Part A', quantity: 3 }),
      line({ lineKey: 'b', sku: 'B', displayName: 'B', quantity: 1 }),
    ]);
    expect(matched.map((i) => [i.sku, i.name, i.quantity])).toEqual([['A', 'Part A', 5], ['B', '', 1]]);
  });

  it('puts unknown and barcode lines apart, named by their code', () => {
    const { matched, unresolved } = previewSummary([
      line({ lineType: 'unknown', sku: null, displayName: '', quantity: 2, barcodes: [barcode('raw-1', '4710001')] }),
      line({ lineType: 'unknown', sku: null, displayName: '', quantity: 1, barcodes: [barcode('raw-2', '')], unknownReason: 'conversion_empty' }),
      line({ lineType: 'barcode', sku: null, displayName: '', quantity: 4, location: 'L1', barcodes: [barcode('999')] }),
      line({ lineType: 'barcode', sku: null, displayName: '', quantity: 1, location: 'L2', barcodes: [barcode('999')] }),
    ]);
    expect(matched).toEqual([]);
    expect(unresolved.map((i) => [i.sku, i.name, i.quantity])).toEqual([['', '4710001', 2], ['', 'raw-2', 1], ['', '999', 5]]);
  });

  it('leaves out quantities that are not whole numbers of at least 1, after adding the rows up', () => {
    const p = previewSummary([
      line({ sku: 'ZERO', quantity: 0 }),
      line({ sku: 'NEG', quantity: -2 }),
      line({ sku: 'HALF', quantity: 1.5 }),
      line({ sku: 'SUM', location: 'L1', quantity: -1 }),
      line({ sku: 'SUM', location: 'L2', quantity: 3 }),
      line({ lineType: 'barcode', sku: null, quantity: 0, barcodes: [barcode('123')] }),
    ]);
    expect(p.matched.map((i) => [i.sku, i.quantity])).toEqual([['SUM', 2]]);
    expect(p.unresolved).toEqual([]);
    expect(p.skipped.map((s) => [s.label, s.quantity])).toEqual([['ZERO', 0], ['NEG', -2], ['HALF', 1.5], ['123', 0]]);
  });

  it('makes draft lines without picking any order line', () => {
    let n = 0;
    expect(toDraftLines([{ key: 'sku:A', sku: 'A', name: '', quantity: 7 }], () => `k${n++}`)).toEqual([{ ...emptyLine('k0'), sku: 'A', good: '7' }]);
  });
});

describe('joining the form', () => {
  const added = [{ ...emptyLine('n1'), sku: 'A' }];

  it('replaces an untouched first line', () => {
    expect(mergeLines([emptyLine('l0')], added)).toEqual(added);
    const typed = { ...emptyLine('l1'), name: 'Glue' };
    expect(mergeLines([emptyLine('l0'), typed], added)).toEqual([typed, ...added]);
  });

  it.each([{ sku: 'X' }, { name: 'X' }, { good: '2' }, { problem: '1' }, { problemNote: 'X' }, { chosen: [{ vendorOrderLineId: 'v', capacity: 1 }] }])(
    'keeps a first line with %j and appends',
    (patch) => {
      const typed = { ...emptyLine('l0'), ...patch };
      expect(mergeLines([typed], added)).toEqual([typed, ...added]);
    },
  );

  it('changes nothing when there is nothing to add', () => {
    const current = [emptyLine('l0')];
    expect(mergeLines(current, [])).toBe(current);
  });

  it('writes the note on one line after what is there, once', () => {
    expect(appendNote('', 'Scan results: Shelf\n3 (j1)')).toBe('Scan results: Shelf 3 (j1)');
    expect(appendNote(' left at the door ', 'Scan results: Shelf (j1)')).toBe('left at the door; Scan results: Shelf (j1)');
    expect(appendNote('Scan results: Shelf (j1)', 'Scan results: Shelf (j1)')).toBe('Scan results: Shelf (j1)');
  });
});
