import { describe, expect, it } from 'vitest';
import type { Candidate } from '../../api/procurementHub/types';
import { emptyLine } from './BoxLineCard';
import { orderRows, placeScan, type ReceivedLine } from './orderLines';

const entered = (over: Partial<ReceivedLine> = {}): ReceivedLine => ({
  vendorOrderLineId: 'a', vendorOrderId: 'vo1', vendorOrderNumber: 1, vendorName: 'Acme', lineNo: 1, name: 'Servo', sku: 'SRV-1', unitsPerPack: 1, capacity: 3, good: '', fromScan: false, ...over,
});
const row = (over: Partial<ReceivedLine> = {}) => ({ ...entered(over), gone: false });
const item = (quantity: number, sku = 'srv-1') => ({ key: sku, sku, name: 'Servo', quantity });
const goods = (lines: ReceivedLine[]) => lines.map((l) => [l.vendorOrderLineId, l.good]);

describe('placeScan', () => {
  const two = [row(), row({ vendorOrderLineId: 'b', vendorOrderId: 'vo2' })];

  it('fills the order lines of a SKU in order, the excess on the last', () => {
    const { changed, rest } = placeScan(two, [emptyLine('l0')], [item(8), item(1, 'OTHER')]);
    expect(goods(changed)).toEqual([['a', '3'], ['b', '5']]);
    expect(rest.map((i) => i.sku)).toEqual(['OTHER']);
  });

  it('replaces a quantity typed by hand and adds to an earlier scan', () => {
    expect(goods(placeScan([row({ good: '2' })], [], [item(3)]).changed)).toEqual([['a', '3']]);
    expect(goods(placeScan([row({ good: '2', fromScan: true })], [], [item(3)]).changed)).toEqual([['a', '5']]);
  });

  it('leaves an item as a box line when its SKU already is one', () => {
    const { changed, rest } = placeScan(two, [{ ...emptyLine('l0'), sku: 'SRV-1' }], [item(2)]);
    expect(changed).toEqual([]);
    expect(rest).toHaveLength(1);
  });
});

describe('orderRows', () => {
  it('keeps an entered quantity whose line no longer takes units, without capacity', () => {
    expect(orderRows(['vo1'], [entered({ good: '2' })], [])).toMatchObject([{ good: '2', capacity: 0, gone: true }]);
    expect(orderRows(['vo1'], [entered({ good: '2' })], undefined)).toMatchObject([{ capacity: 3, gone: false }]);
  });

  it('drops the lines of orders no longer chosen and uses the current capacity', () => {
    const offered = { ...entered({ capacity: 1 }) } as unknown as Candidate;
    expect(orderRows(['vo1'], [entered({ good: '2' })], [offered])).toMatchObject([{ good: '2', capacity: 1 }]);
    expect(orderRows([], [entered({ good: '2' })], undefined)).toEqual([]);
  });
});
