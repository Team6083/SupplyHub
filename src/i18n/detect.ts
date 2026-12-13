// Language selection rules: the browser's preferences pick the initial language (zh* -> zh-TW, en* -> en,
// otherwise en); a language the user picked in the account menu wins (see index.ts).

export const SUPPORTED_LANGUAGES = ['en', 'zh-TW'] as const;
export type Language = (typeof SUPPORTED_LANGUAGES)[number];
export const DEFAULT_LANGUAGE: Language = 'en';

export function isLanguage(v: unknown): v is Language {
  return SUPPORTED_LANGUAGES.includes(v as Language);
}

/** The first browser preference we support, in the browser's order; else `en`. */
export function detectLanguage(preferences: readonly string[] | undefined): Language {
  for (const pref of preferences ?? []) {
    const tag = pref.trim().toLowerCase();
    if (tag === 'zh' || tag.startsWith('zh-')) return 'zh-TW';
    if (tag === 'en' || tag.startsWith('en-')) return 'en';
  }
  return DEFAULT_LANGUAGE;
}
