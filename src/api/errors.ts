import { apiErrorMessage, ApiError, resolveUiLocale } from '@team6083/ui';
import i18next, { type TFunction } from 'i18next';
import { isVersionConflict } from './versioned';

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

/** The collision a 409 duplicate names: the first of `details.fields` (the field in conflict), as a translation key part. */
function duplicateField(details: Record<string, unknown>): string | undefined {
  const first = Array.isArray(details.fields) ? (details.fields[0] as { field?: unknown } | undefined) : undefined;
  const field = typeof first?.field === 'string' ? first.field.replace(/\[\d+\]$/, '') : undefined;
  return field && i18next.exists(`errors:duplicateField.${field}`) ? field : undefined;
}

/**
 * Localized text for an error. Every code the backend can answer has a text in errors.json; an unknown code (and
 * 428 if_match_required, which is a bug of this app) gets the generic message, never the server's English one.
 * Failures that never got an answer (network) use the UI package's texts.
 */
export function errorMessage(t: TFunction, err: unknown): string {
  if (!(err instanceof ApiError)) return apiErrorMessage(err, resolveUiLocale(i18next.language));
  // 412 is a stale If-Match whatever the body says; 409 version_conflict is the older spelling of the same thing.
  if (isVersionConflict(err)) return t('errors:conflict');
  const d = err.details;
  const value = typeof d.value === 'string' ? d.value : undefined;
  switch (err.code) {
    case 'in_use': {
      // The counts of what stops the change: supplier parts (a unit change) or manufacturer/supplier parts (a lost role).
      const parts = [
        ['supplierParts', num(d.affectedSupplierParts)],
        ['manufacturerParts', num(d.affectedManufacturerParts)],
      ] as const;
      const named = parts.flatMap(([key, count]) => (count ? [t(`errors:inUse.${key}`, { count })] : []));
      return named.length > 0 ? `${t('errors:codes.in_use')} ${named.join(' ')}` : t('errors:codes.in_use');
    }
    case 'duplicate': {
      const field = duplicateField(d);
      if (field) return t(`errors:duplicateField.${field}`, { value: value ?? '' });
      return value ? t('errors:codes.duplicate_value', { value }) : t('errors:codes.duplicate');
    }
    case 'if_match_required':
      return t('errors:generic');
  }
  const key = `errors:codes.${err.code}`;
  return i18next.exists(key) ? t(key) : t('errors:generic');
}

/** One entry of `details.fields` of a 400 invalid_request: `field` is a JSON path such as `aliases[1]`. */
export interface FieldIssue {
  field: string;
  code: string;
  message: string;
}

/** The field errors of an invalid_request answer (empty for every other error). */
export function fieldIssues(err: unknown): FieldIssue[] {
  if (!(err instanceof ApiError) || err.code !== 'invalid_request' || !Array.isArray(err.details.fields)) return [];
  return err.details.fields.flatMap((f): FieldIssue[] => {
    const o = f as Partial<Record<keyof FieldIssue, unknown>> | null;
    return o && typeof o.field === 'string' ? [{ field: o.field, code: String(o.code ?? ''), message: String(o.message ?? '') }] : [];
  });
}

/** The text of one field error: translated by its code, never the server's English message. */
export function fieldIssueText(t: TFunction, issue: FieldIssue): string {
  const key = `errors:fieldCodes.${issue.code}`;
  return i18next.exists(key) ? t(key) : t('errors:fieldCodes.invalid');
}

export interface SplitIssues<K extends string> {
  /** Translated messages for the form fields the issues belong to (the first message per field). */
  byField: Partial<Record<K, string>>;
  /** Issues that belong to no form field; they go into the form's error alert. */
  rest: FieldIssue[];
}

/**
 * Splits the field errors of `err` into the ones that map to a form field (`resolve` turns the JSON path into the
 * form's field name, or undefined) and the rest.
 */
export function splitFieldIssues<K extends string>(
  t: TFunction,
  err: unknown,
  resolve: (field: string) => K | undefined,
): SplitIssues<K> {
  const byField: Partial<Record<K, string>> = {};
  const rest: FieldIssue[] = [];
  for (const issue of fieldIssues(err)) {
    const name = resolve(issue.field);
    if (name === undefined) rest.push(issue);
    else byField[name] ??= fieldIssueText(t, issue);
  }
  return { byField, rest };
}
