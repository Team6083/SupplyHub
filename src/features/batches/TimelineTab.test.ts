import { describe, expect, it } from 'vitest';
import type { AuditEvent } from '../../api/procurementHub/types';
import { deletedItemLabel, itemLabel, movedBatchNumber } from './TimelineTab';

const ev = (from: unknown) => ({ action: 'item.deleted', changes: [{ field: 'item', from }] }) as unknown as AuditEvent;

describe('deletedItemLabel', () => {
  it('shows seqNo and name', () => expect(deletedItemLabel(ev({ seqNo: 3, name: 'Cable' }))).toBe('#3 Cable'));
  it('tolerates missing fields', () => {
    expect(deletedItemLabel(ev({ name: 'Cable' }))).toBe('Cable');
    expect(deletedItemLabel(ev(null))).toBeNull();
    expect(deletedItemLabel({ action: 'item.deleted' } as AuditEvent)).toBeNull();
  });
});

describe('move events', () => {
  const moved = (action: string, number: number | null) => ({
    action, item: { seqNo: 9, name: 'Cable' },
    changes: [{ field: 'batch', from: { id: 'b1', number: 3 }, to: { id: 'b2', number } }, { field: 'seqNo', from: 2, to: 4 }],
  }) as unknown as AuditEvent;
  it("shows the number the item had on this batch, not its current one", () => {
    expect(itemLabel(moved('item.moved_out', 5))).toBe('#2 Cable');
    expect(itemLabel(moved('item.moved_in', 5))).toBe('#4 Cable');
  });
  it('names the other batch', () => {
    expect(movedBatchNumber(moved('item.moved_out', 5))).toBe(5);
    expect(movedBatchNumber(moved('item.moved_out', null))).toBeNull();
    expect(movedBatchNumber(moved('item.moved_in', 5))).toBe(3);
    expect(movedBatchNumber(moved('item.updated', 5))).toBeUndefined();
  });
});
