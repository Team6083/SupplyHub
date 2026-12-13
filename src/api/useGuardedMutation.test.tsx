import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '@team6083/ui';
import { useGuardedMutation } from './useGuardedMutation';

const KEY = ['/partbook/parts/p1'];

function setup(mutationFn: () => Promise<string>) {
  const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  const spy = vi.spyOn(qc, 'invalidateQueries').mockResolvedValue(undefined);
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  const hook = renderHook(() => useGuardedMutation<void, string>({ mutationFn, conflictKeys: () => [KEY] }), { wrapper });
  return { hook, spy };
}

describe('useGuardedMutation', () => {
  it.each([
    ['412', new ApiError(412, 'version_conflict', 'x')],
    ['409 version_conflict', new ApiError(409, 'version_conflict', 'x')],
  ])('on a %s surfaces the error and refetches the record the write changed', async (_name, error) => {
    const { hook, spy } = setup(() => Promise.reject(error));
    await act(async () => {
      hook.result.current.mutate();
    });
    await waitFor(() => expect(hook.result.current.isError).toBe(true));
    expect((hook.result.current.error as ApiError).code).toBe('version_conflict');
    expect(spy).toHaveBeenCalledWith({ queryKey: KEY });
  });

  it('does not refetch on other errors', async () => {
    const { hook, spy } = setup(() => Promise.reject(new ApiError(409, 'duplicate', 'x')));
    await act(async () => {
      hook.result.current.mutate();
    });
    await waitFor(() => expect(hook.result.current.isError).toBe(true));
    expect(spy).not.toHaveBeenCalled();
  });

  it('does not refetch everything after a success: the caller updates the cache itself', async () => {
    const { hook, spy } = setup(() => Promise.resolve('ok'));
    await act(async () => {
      hook.result.current.mutate();
    });
    await waitFor(() => expect(hook.result.current.isSuccess).toBe(true));
    expect(spy).not.toHaveBeenCalled();
  });
});
