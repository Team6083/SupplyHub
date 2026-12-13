import { ApiError } from '@team6083/ui';
import { fireEvent, screen, waitFor } from '@testing-library/react';

import { beforeAll, describe, expect, it } from 'vitest';
import i18n from '../i18n';
import { apiError, renderWithApi } from '../test/fakeApi';
import { PartbookGate } from './PartbookGate';
import { isNoAccess, usePartbookAccess } from './useAccess';

beforeAll(() => i18n.changeLanguage('en'));

const me = (over = {}) => ({ sub: 's', name: 'Mia', isMaintainer: false, isAdmin: false, ...over });

describe('PartbookGate', () => {
  it('shows the section when GET /me answers 200', async () => {
    renderWithApi(<PartbookGate><p>catalog</p></PartbookGate>, { 'GET /me': me() });
    expect(await screen.findByText('catalog')).toBeTruthy();
  });

  it.each(['missing_role', 'forbidden'])('shows the no-access page for 403 %s', async (code) => {
    renderWithApi(<PartbookGate><p>catalog</p></PartbookGate>, { 'GET /me': apiError(403, code) });
    expect(await screen.findByText('No access to the part catalog')).toBeTruthy();
    expect(screen.queryByText('catalog')).toBeNull();
  });

  it('shows an error with a retry for any other failure, and loads the section after a successful retry', async () => {
    let calls = 0;
    renderWithApi(<PartbookGate><p>catalog</p></PartbookGate>, { 'GET /me': () => (++calls === 1 ? apiError(503, 'upstream_unavailable') : me()) });
    const retry = await screen.findByRole('button', { name: 'Try again' });
    expect(screen.queryByText('No access to the part catalog')).toBeNull();
    fireEvent.click(retry);
    expect(await screen.findByText('catalog')).toBeTruthy();
  });
});

describe('usePartbookAccess', () => {
  function Probe() {
    const a = usePartbookAccess();
    return <p data-testid="a">{a.status === 'granted' ? `granted write=${a.canWrite}` : a.status}</p>;
  }
  it('offers write actions only to maintainers (admins are maintainers)', async () => {
    const { unmount } = renderWithApi(<Probe />, { 'GET /me': me() });
    await waitFor(() => expect(screen.getByTestId('a').textContent).toBe('granted write=false'));
    unmount();
    renderWithApi(<Probe />, { 'GET /me': me({ isMaintainer: true }) });
    await waitFor(() => expect(screen.getByTestId('a').textContent).toBe('granted write=true'));
  });
  it('treats only 403 missing_role / forbidden as no access', () => {
    expect(isNoAccess(new ApiError(403, 'missing_role', 'x', {}))).toBe(true);
    expect(isNoAccess(new ApiError(403, 'forbidden', 'x', {}))).toBe(true);
    expect(isNoAccess(new ApiError(401, 'unauthenticated', 'x', {}))).toBe(false);
    expect(isNoAccess(new ApiError(503, 'upstream_unavailable', 'x', {}))).toBe(false);
    expect(isNoAccess(new Error('network'))).toBe(false);
  });
});
