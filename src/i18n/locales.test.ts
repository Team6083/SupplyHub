import { describe, expect, it } from 'vitest';
import { ApiError, apiErrorMessage } from '@team6083/ui';
import { AuditObjectType, ErrorBodyCode, FieldErrorCode } from '../api/partbook/generated/model';
import { ErrorCode } from '../api/procurementHub/generated/model';
import { resources } from './index';

function keys(obj: unknown, prefix = ''): string[] {
  if (obj === null || typeof obj !== 'object') return [prefix];
  return Object.entries(obj).flatMap(([k, v]) => keys(v, prefix ? `${prefix}.${k}` : k));
}

/** zh-TW has a single plural form, so en's `_one`/`_other` variants count as the base key. */
const base = (k: string) => k.replace(/_(one|other)$/, '');
const baseKeys = (obj: unknown) => [...new Set(keys(obj).map(base))].sort();

describe('locale key parity', () => {
  for (const ns of Object.keys(resources.en) as (keyof typeof resources.en)[]) {
    it(`en and zh-TW have identical keys in "${ns}"`, () => {
      expect(baseKeys(resources['zh-TW'][ns])).toEqual(baseKeys(resources.en[ns]));
    });
  }
  it('has the same namespaces', () => {
    expect(Object.keys(resources['zh-TW']).sort()).toEqual(Object.keys(resources.en).sort());
  });
  it('has no empty strings', () => {
    for (const lng of Object.values(resources)) {
      for (const ns of Object.values(lng)) {
        const walk = (o: unknown): void => {
          if (typeof o === 'string') expect(o.trim()).not.toBe('');
          else if (o && typeof o === 'object') Object.values(o).forEach(walk);
        };
        walk(ns);
      }
    }
  });
});

describe('English plurals', () => {
  it('gives a counted noun both _one and _other', () => {
    const bad: string[] = [];
    for (const [ns, tree] of Object.entries(resources.en)) {
      const walk = (o: unknown, path: string): void => {
        if (!o || typeof o !== 'object') return;
        for (const [k, v] of Object.entries(o)) {
          const p = path ? `${path}.${k}` : k;
          if (typeof v === 'string') {
            if (/\{\{count\}\}\s+(items?|parts?|supplier parts?|manufacturer parts?|companies|company|variants?|lines?|teams?|entries|entry|deliveries)\b|item\(s\)|part\(s\)/.test(v) && !/_(one|other)$/.test(k)) bad.push(`${ns}:${p}`);
          } else walk(v, p);
        }
      };
      walk(tree, '');
    }
    expect(bad).toEqual([]);
  });
});

describe('purchasing error codes', () => {
  it('has a translation for every error code of the pinned contract, in both languages', () => {
    const fallback = apiErrorMessage(new ApiError(400, 'no_such_code', '', {}), 'en');
    for (const lng of Object.values(resources)) {
      const codes = Object.keys(lng.errors.codes);
      const unknown = Object.values(ErrorCode).filter(
        (c) => !codes.includes(c) && c !== 'if_match_required' && c !== 'version_conflict' && apiErrorMessage(new ApiError(400, c, '', {}), 'en') === fallback,
      );
      expect(unknown).toEqual([]);
    }
  });
});

describe('partbook error codes', () => {
  it('has a translation for every error code and field error code of the pinned contract, in both languages', () => {
    for (const lng of Object.values(resources)) {
      // Domain codes have a text here; the standard ones come from the UI package (anything else would be its generic text).
      const codes = Object.keys(lng.errors.codes);
      const fallback = apiErrorMessage(new ApiError(400, 'no_such_code', '', {}), 'en');
      const unknown = Object.values(ErrorBodyCode).filter(
        (c) => !codes.includes(c) && c !== 'if_match_required' && c !== 'version_conflict' && apiErrorMessage(new ApiError(400, c, '', {}), 'en') === fallback,
      );
      expect(unknown).toEqual([]);
      const fields = Object.keys(lng.errors.fieldCodes);
      expect(Object.values(FieldErrorCode).filter((c) => !fields.includes(c))).toEqual([]);
    }
  });
  it('has a text for every object type that can block a change', () => {
    const types = Object.values(AuditObjectType).sort();
    for (const lng of Object.values(resources)) {
      expect(types.filter((k) => !baseKeys(lng.errors.blockers).includes(k))).toEqual([]);
    }
  });
  it('keeps the shared codes generic (not specific to one object)', () => {
    expect(resources.en.errors.codes.duplicate).not.toMatch(/company/i);
    expect(resources.en.errors.codes.in_use).not.toMatch(/company/i);
    expect(resources.en.errors.codes.blocked_by_dependency).not.toMatch(/company/i);
  });
});

describe('backend names', () => {
  it('are used only in the footer build list', () => {
    const named: string[] = [];
    const walk = (o: unknown, path: string): void => {
      if (typeof o === 'string') {
        if (/part[\s_-]*book|procurement[\s_-]*hub|scan[\s_-]*tally/i.test(o)) named.push(path);
      } else if (o && typeof o === 'object') Object.entries(o).forEach(([k, v]) => walk(v, `${path}.${k}`));
    };
    walk(resources, 'resources');
    const footer = ['en', 'zh-TW'].flatMap((lng) => ['partbook', 'procurementHub', 'scantally'].map((s) => `resources.${lng}.common.build.${s}`));
    expect(named.sort()).toEqual(footer.sort());
  });
});
