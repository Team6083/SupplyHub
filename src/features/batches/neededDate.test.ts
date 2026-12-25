import { describe, expect, it } from 'vitest';
import { byNeededDate, itemNeededState, neededState } from './neededDate';

// Shortly after local midnight, when the UTC date is still the day before east of Greenwich.
const now = new Date(2026, 11, 28, 0, 30);

describe('neededState', () => {
  it('is overdue before today and soon from today through today + 7, across a year end', () => {
    expect(neededState('2026-12-27', now)).toBe('overdue');
    expect(neededState('2026-12-28', now)).toBe('soon');
    expect(neededState('2027-01-04', now)).toBe('soon');
    expect(neededState('2027-01-05', now)).toBeNull();
    expect(neededState(null, now)).toBeNull();
  });

  it('says nothing for finished, withdrawn or rejected items, or when the progress is not sent', () => {
    const late = { neededBy: '2000-01-01', status: 'approved' as const };
    expect(itemNeededState({ ...late, fulfillment: null }, now)).toBe('overdue');
    expect(itemNeededState({ ...late, fulfillment: 'partially_received' }, now)).toBe('overdue');
    for (const fulfillment of ['received', 'closed', 'unpurchasable', 'external'] as const) expect(itemNeededState({ ...late, fulfillment }, now)).toBeNull();
    for (const status of ['withdrawn', 'rejected'] as const) expect(itemNeededState({ ...late, status, fulfillment: null }, now)).toBeNull();
    expect(itemNeededState(late, now)).toBeNull();
  });
});

it('byNeededDate puts the earliest date first and keeps the order of the rest', () => {
  const items = [{ id: 'a', neededBy: null }, { id: 'b', neededBy: '2027-01-04' }, { id: 'c' }, { id: 'd', neededBy: '2026-12-27' }, { id: 'e', neededBy: '2027-01-04' }];
  expect(byNeededDate(items).map((i) => i.id)).toEqual(['d', 'b', 'e', 'a', 'c']);
});
