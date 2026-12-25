import { cleanup, render, screen } from '@testing-library/react';
import { Outlet, RouterProvider, createMemoryRouter } from 'react-router';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import i18n from '../i18n';
import { RouteError } from '../router';
import { TestProviders } from '../test/render';
import { lazyPage } from './lazyPage';

beforeAll(() => void i18n.changeLanguage('en'));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function open(element: React.ReactElement) {
  const router = createMemoryRouter([{ element: <><nav>menu</nav><Outlet /></>, children: [{ errorElement: <RouteError />, children: [{ path: '/', element }] }] }]);
  render(<RouterProvider router={router} />, { wrapper: TestProviders });
}

describe('lazyPage', () => {
  it('shows the page once its code is loaded', async () => {
    const Page = lazyPage(async () => () => <p>loaded</p>);
    open(<Page />);
    expect(await screen.findByText('loaded')).toBeTruthy();
  });

  it('offers a reload, inside the layout, when the code cannot be fetched', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const Page = lazyPage(() => Promise.reject(new TypeError('Failed to fetch dynamically imported module')));
    open(<Page />);
    expect(await screen.findByRole('button', { name: 'Reload' })).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('This page could not be loaded');
    expect(screen.getByText('menu')).toBeTruthy();
  });
});
