import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useDraftText } from './useDraftText';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('useDraftText', () => {
  it('commits once typing has paused', () => {
    const commit = vi.fn();
    const { result } = renderHook(() => useDraftText('', commit, 300));
    act(() => result.current[1]('m'));
    act(() => result.current[1]('m3'));
    act(() => void vi.advanceTimersByTime(299));
    expect(commit).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(1));
    expect(commit).toHaveBeenCalledExactlyOnceWith('m3');
  });
  it('follows a value that changed from outside without committing the old text back', () => {
    const commit = vi.fn();
    const { result, rerender } = renderHook(({ v }) => useDraftText(v, commit, 300), { initialProps: { v: 'a' } });
    act(() => result.current[1]('ab'));
    rerender({ v: 'zzz' }); // Back button within the debounce window
    act(() => void vi.advanceTimersByTime(1000));
    expect(result.current[0]).toBe('zzz');
    expect(commit).not.toHaveBeenCalled();
  });
});
