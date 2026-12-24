import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeAll, describe, expect, it } from 'vitest';
import i18n from '../i18n';
import { apiError, meAnswer as me, noAccessAnswer, renderWithApi } from '../test/fakeApi';
import { BackendSection } from './BackendSection';
import { isNoAccess, useBackendAccess, useCanWrite } from './useAccess';
import { ApiError } from '@team6083/ui';

beforeAll(() => i18n.changeLanguage('en'));

const page = (routes: Record<string, unknown>) =>
  renderWithApi(<><p>page</p><BackendSection service="partbook"><p>section</p></BackendSection></>, routes);

describe('BackendSection', () => {
  it('shows the section when the backend answers 200', async () => {
    page({ 'GET /me': me() });
    expect(await screen.findByText('section')).toBeTruthy();
  });

  it.each(['missing_role', 'forbidden'])('hides itself on 403 %s while the rest of the page stays', async (code) => {
    page({ 'GET /me': apiError(403, code) });
    await waitFor(() => expect(screen.queryByText('section')).toBeNull());
    expect(screen.getByText('page')).toBeTruthy();
    expect(screen.queryByText('No access to the part catalog')).toBeNull();
  });

  it('hides itself when /me says allowed: false', async () => {
    const { qc } = page({ 'GET /me': noAccessAnswer() });
    await waitFor(() => expect(qc.isFetching()).toBe(0));
    expect(screen.queryByText('section')).toBeNull();
    expect(screen.getByText('page')).toBeTruthy();
  });

  it('shows an error with a retry for any other failure, and the section after a successful retry', async () => {
    let calls = 0;
    page({ 'GET /me': () => (++calls === 1 ? apiError(503, 'upstream_unavailable') : me()) });
    const retry = await screen.findByRole('button', { name: 'Try again' });
    expect(screen.queryByText('section')).toBeNull();
    fireEvent.click(retry);
    expect(await screen.findByText('section')).toBeTruthy();
  });
});

describe('useBackendAccess', () => {
  function Probe() {
    const a = useBackendAccess('partbook');
    const write = useCanWrite('partbook');
    return <p data-testid="a">{a.status === 'granted' ? `granted write=${a.canWrite}/${write}` : a.status}</p>;
  }
  it('offers write actions only to maintainers (admins are maintainers)', async () => {
    const { unmount } = renderWithApi(<Probe />, { 'GET /me': me() });
    await waitFor(() => expect(screen.getByTestId('a').textContent).toBe('granted write=false/false'));
    unmount();
    renderWithApi(<Probe />, { 'GET /me': me({ isMaintainer: true }) });
    await waitFor(() => expect(screen.getByTestId('a').textContent).toBe('granted write=true/true'));
  });
  it.each([false, true])('is denied on allowed: false, whatever isMaintainer (%s) says', async (isMaintainer) => {
    renderWithApi(<Probe />, { 'GET /me': noAccessAnswer({ isMaintainer }) });
    await waitFor(() => expect(screen.getByTestId('a').textContent).toBe('denied'));
  });
  it('grants an answer of the older API, which has no allowed, email or roles', async () => {
    renderWithApi(<Probe />, { 'GET /me': { sub: 's', name: 'Mia', isMaintainer: true, isAdmin: false } });
    await waitFor(() => expect(screen.getByTestId('a').textContent).toBe('granted write=true/true'));
  });
  it('is denied on 403 and no write is offered', async () => {
    renderWithApi(<Probe />, { 'GET /me': apiError(403, 'missing_role') });
    await waitFor(() => expect(screen.getByTestId('a').textContent).toBe('denied'));
  });
  it('treats only 403 missing_role / forbidden as no access', () => {
    expect(isNoAccess(new ApiError(403, 'missing_role', 'x', {}))).toBe(true);
    expect(isNoAccess(new ApiError(403, 'forbidden', 'x', {}))).toBe(true);
    expect(isNoAccess(new ApiError(401, 'unauthenticated', 'x', {}))).toBe(false);
    expect(isNoAccess(new ApiError(503, 'upstream_unavailable', 'x', {}))).toBe(false);
    expect(isNoAccess(new Error('network'))).toBe(false);
  });
});
