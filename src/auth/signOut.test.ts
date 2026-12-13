import { afterEach, describe, expect, it, vi } from 'vitest';
import { signOut } from './signOut';
import { REDIRECT_AT_KEY } from './session';

afterEach(() => {
  vi.restoreAllMocks();
  sessionStorage.clear();
});

describe('signOut', () => {
  it('removes the sign-in loop guard before redirecting and keeps other keys', async () => {
    sessionStorage.setItem(REDIRECT_AT_KEY, '123');
    sessionStorage.setItem('other', 'kept');
    const redirect = vi.fn(() => {
      expect(sessionStorage.getItem(REDIRECT_AT_KEY)).toBeNull();
      return Promise.resolve();
    });
    await signOut(redirect);
    expect(redirect).toHaveBeenCalledOnce();
    expect(sessionStorage.getItem('other')).toBe('kept');
  });

  it('still signs out when storage throws', async () => {
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    const redirect = vi.fn(() => Promise.resolve());
    await signOut(redirect);
    expect(redirect).toHaveBeenCalledOnce();
  });
});
