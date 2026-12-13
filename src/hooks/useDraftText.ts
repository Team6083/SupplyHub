import { useEffect, useState } from 'react';

/**
 * Text typed into a box whose committed value lives elsewhere (the URL): `commit` is called once typing has paused
 * for `ms`; when the committed `value` changes from outside (Back button) the box follows it.
 */
export function useDraftText(value: string, commit: (value: string) => void, ms = 300): [string, (draft: string) => void] {
  const [state, setState] = useState({ base: value, draft: value });
  // The committed value changed: start from it (adjusting state while rendering, not in an effect).
  if (state.base !== value) setState({ base: value, draft: value });
  const draft = state.base !== value ? value : state.draft;
  useEffect(() => {
    if (draft === value) return;
    const id = setTimeout(() => commit(draft), ms);
    return () => clearTimeout(id);
  }, [draft, value, commit, ms]);
  return [draft, (next) => setState({ base: value, draft: next })];
}
