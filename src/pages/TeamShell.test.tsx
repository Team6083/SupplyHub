import { act, fireEvent, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { beforeAll, describe, expect, it } from 'vitest';
import i18n from '../i18n';
import { apiError, me, renderWithHub, team } from '../test/fakeApi';
import { TeamShell } from './TeamShell';
import { GeneralSettings } from './settings/GeneralSettings';

beforeAll(() => void i18n.changeLanguage('en'));

describe('TeamShell', () => {
  it.each(['GET /teams/t1', 'GET /teams'])('keeps the settings form when a refetch of %s fails', async (failing) => {
    let fail = false;
    const answer = (route: string, ok: unknown) => () => (fail && route === failing ? apiError(500, 'internal_error') : ok);
    const { qc } = renderWithHub(
      <MemoryRouter initialEntries={['/teams/robotics/settings']}>
        <Routes><Route path="/teams/:slug" element={<TeamShell />}><Route path="settings" element={<GeneralSettings />} /></Route></Routes>
      </MemoryRouter>,
      { 'GET /me': me(), 'GET /teams': answer('GET /teams', { items: [team()] }), 'GET /teams/t1': answer('GET /teams/t1', team()) },
    );
    const name = (await screen.findByLabelText(/^Name/)) as HTMLInputElement;
    fireEvent.change(name, { target: { value: 'Mine' } });
    fail = true;
    await act(async () => { await qc.invalidateQueries(); });
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(name.isConnected).toBe(true);
    expect(name.value).toBe('Mine');
  });
});
