import { useCallback } from 'react';
import { LANGUAGE_KEY, setLanguage, type Language } from './index';

/** Switches the UI language immediately and remembers the choice on this device. */
export function useChangeLanguage() {
  const change = useCallback((lang: Language) => {
    setLanguage(lang);
    try {
      window.localStorage.setItem(LANGUAGE_KEY, lang);
    } catch {
      /* no storage: the choice lasts until the page is reloaded */
    }
  }, []);
  return { change };
}
