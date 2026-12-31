import { cleanup, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import i18n from '../../i18n';
import { renderWithHub } from '../../test/fakeApi';
import { OrderStateSummary } from './StatusBadges';

beforeAll(() => void i18n.changeLanguage('en'));
afterEach(cleanup);

const LABELS = ['Draft', 'Placed', 'Cancelled', 'Completed', 'Nothing received', 'Partly received', 'All closed', 'Amounts incomplete', 'Amounts provisional', 'Amounts final'];
const none = { receivingState: null, accountingState: null, completed: null, provisional: false };
const placed = { status: 'placed', completed: false, provisional: false } as const;

describe('OrderStateSummary', () => {
  it.each([
    [{ ...none, status: 'draft' }, ['Draft'], false],
    [{ ...none, status: 'draft', provisional: true }, ['Draft'], true],
    [{ ...none, status: 'cancelled' }, ['Cancelled'], false],
    [{ ...placed, receivingState: 'none', accountingState: 'incomplete' }, ['Placed', 'Amounts incomplete'], false],
    [{ ...placed, receivingState: 'none', accountingState: 'final' }, ['Placed'], false],
    [{ ...placed, receivingState: 'partial', accountingState: 'provisional', provisional: true }, ['Partly received', 'Amounts provisional'], false],
    [{ ...placed, receivingState: 'closed', accountingState: 'incomplete', provisional: true }, ['All closed', 'Amounts incomplete'], true],
    [{ ...placed, receivingState: 'closed', accountingState: 'final', completed: true }, ['Completed'], false],
  ] as const)('%j shows %j', (order, shown, tip) => {
    renderWithHub(<OrderStateSummary order={order} />, {});
    expect(LABELS.filter((l) => screen.queryByText(l))).toEqual(LABELS.filter((l) => (shown as readonly string[]).includes(l)));
    expect(screen.queryByRole('button', { name: 'Provisional' }) !== null).toBe(tip);
  });
});
