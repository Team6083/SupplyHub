import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { detectLanguage, isLanguage, type Language } from './detect';
import enAuth from './locales/en/auth.json';
import enCommon from './locales/en/common.json';
import enCompanies from './locales/en/companies.json';
import enErrors from './locales/en/errors.json';
import enParts from './locales/en/parts.json';
import zhAuth from './locales/zh-TW/auth.json';
import zhCommon from './locales/zh-TW/common.json';
import zhCompanies from './locales/zh-TW/companies.json';
import zhErrors from './locales/zh-TW/errors.json';
import zhParts from './locales/zh-TW/parts.json';

export { SUPPORTED_LANGUAGES, type Language } from './detect';

export const resources = {
  en: { common: enCommon, errors: enErrors, auth: enAuth, parts: enParts, companies: enCompanies },
  'zh-TW': { common: zhCommon, errors: zhErrors, auth: zhAuth, parts: zhParts, companies: zhCompanies },
} as const;

/** Where the language the user picked in the account menu is kept (a preference, not a credential). */
export const LANGUAGE_KEY = 'sh.language';

/** The language the user picked on this device, if any. */
export function storedLanguage(): Language | null {
  try {
    const v = window.localStorage.getItem(LANGUAGE_KEY);
    return isLanguage(v) ? v : null;
  } catch {
    return null;
  }
}

void i18n.use(initReactI18next).init({
  resources,
  // The user's pick wins; otherwise the browser's preferences decide.
  lng: (typeof window !== 'undefined' ? storedLanguage() : null) ?? detectLanguage(typeof navigator === 'undefined' ? undefined : navigator.languages),
  fallbackLng: 'en',
  defaultNS: 'common',
  ns: ['common', 'errors', 'auth', 'parts', 'companies'],
  interpolation: { escapeValue: false },
});

if (typeof document !== 'undefined') {
  document.documentElement.lang = i18n.language;
  i18n.on('languageChanged', (lng) => {
    document.documentElement.lang = lng;
  });
}

/** Switches the UI language. */
export function setLanguage(lang: Language): void {
  void i18n.changeLanguage(lang);
}

export default i18n;
