import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { beforeAll, describe, expect, it } from 'vitest';
import i18n from '../i18n';
import { apiError, me, renderWithApi, renderWithHub } from '../test/fakeApi';
import { useBackendAccess } from './useAccess';
import { usePurchasingRoles } from './usePurchasingRoles';

beforeAll(() => i18n.changeLanguage('en'));

function Probe() {
  const access = useBackendAccess('procurementHub');
  const roles = usePurchasingRoles();
  return <p data-testid="a">{`${access.status} purchaser=${roles.isPurchaser} pending=${roles.isPending}`}</p>;
}
const shows = (text: string) => waitFor(() => expect(screen.getByTestId('a').textContent).toBe(text));

describe('purchasing access', () => {
  it('grants whoever /me answers, with the roles it names', async () => {
    renderWithHub(<Probe />, { 'GET /me': me({ isPurchaser: true }) });
    await shows('granted purchaser=true pending=false');
  });
  it.each(['missing_role', 'forbidden'])('is denied on 403 %s', async (code) => {
    renderWithHub(<Probe />, { 'GET /me': apiError(403, code) });
    await shows('denied purchaser=false pending=false');
  });
  it('is an error on any other failure', async () => {
    renderWithHub(<Probe />, { 'GET /me': apiError(503, 'upstream_unavailable') });
    await shows('error purchaser=false pending=false');
  });
  it('is denied without any request when the backend is not configured', async () => {
    const { calls, qc } = renderWithApi(<Probe />, { 'GET /me': me({ isPurchaser: true }) });
    await shows('denied purchaser=false pending=false');
    await waitFor(() => expect(qc.isFetching()).toBe(0));
    expect(calls).toEqual([]);
  });

  it('does not ask again, or go back to pending, when another part of the page mounts', async () => {
    const seen: string[] = [];
    function Late() {
      seen.push(useBackendAccess('procurementHub').status);
      return null;
    }
    function Page() {
      const [late, setLate] = useState(false);
      return (
        <>
          <Probe />
          <button onClick={() => setLate(true)}>mount</button>
          {late && <Late />}
        </>
      );
    }
    const { calls } = renderWithHub(<Page />, { 'GET /me': apiError(403, 'missing_role') });
    await shows('denied purchaser=false pending=false');
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'mount' })));
    expect(new Set(seen)).toEqual(new Set(['denied']));
    expect(calls).toHaveLength(1);
  });
  it('asks again on Retry', async () => {
    function Retry() {
      const access = useBackendAccess('procurementHub');
      return access.status === 'error' ? <button onClick={access.retry}>retry</button> : null;
    }
    const { calls } = renderWithHub(<Retry />, { 'GET /me': apiError(503, 'upstream_unavailable') });
    fireEvent.click(await screen.findByRole('button', { name: 'retry' }));
    await waitFor(() => expect(calls).toHaveLength(2));
  });
});
