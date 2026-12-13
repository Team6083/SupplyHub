import { describe, expect, it } from 'vitest';
import { detectLanguage } from './detect';

describe('detectLanguage', () => {
  it.each([
    [['zh-TW'], 'zh-TW'],
    [['zh-Hant-TW', 'en-US'], 'zh-TW'],
    [['zh-CN'], 'zh-TW'],
    [['zh'], 'zh-TW'],
    [['ZH-hk'], 'zh-TW'],
    [['en-GB', 'zh-TW'], 'en'],
    [['en'], 'en'],
    [['fr-FR', 'zh-TW'], 'zh-TW'],
    [['fr-FR', 'de'], 'en'],
    [['zhx'], 'en'],
    [[], 'en'],
    [undefined, 'en'],
  ] as const)('%j -> %s', (prefs, want) => {
    expect(detectLanguage(prefs)).toBe(want);
  });
});
