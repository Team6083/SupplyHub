import { apiErrorMessage, ApiError, resolveUiLocale } from '@team6083/ui';
import i18next, { type TFunction } from 'i18next';
import { AuditObjectType } from './partbook/generated/model';
import type { ItemVersionResult } from './procurementHub/generated/model';
import { isVersionConflict } from './versioned';

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

const BLOCKER_TYPES: ReadonlySet<unknown> = new Set(Object.values(AuditObjectType));

/**
 * One sentence per entry of `details.blockers` of a 409 blocked_by_dependency: the total and the labels of the sample
 * (never ids). Malformed entries and unknown object types are left out.
 */
function blockerSentences(t: TFunction, blockers: unknown): string[] {
  if (!Array.isArray(blockers)) return [];
  return blockers.flatMap((b: unknown): string[] => {
    const { objectType, count, sample } = (b ?? {}) as Record<string, unknown>;
    const total = num(count);
    if (!BLOCKER_TYPES.has(objectType) || total === undefined || !Number.isInteger(total) || total < 1) return [];
    const labels = (Array.isArray(sample) ? sample : []).slice(0, 5).flatMap((s: unknown): string[] => {
      const label = (s as { label?: unknown } | null)?.label;
      return typeof label === 'string' && label.trim() ? [label] : [];
    });
    const sentence = t(`errors:blockers.${objectType as AuditObjectType}`, { count: total });
    if (labels.length === 0) return [t('errors:blockers.unlisted', { sentence })];
    return [t(`errors:blockers.${total > labels.length ? 'truncated' : 'listed'}`, { sentence, labels: labels.join(t('errors:blockers.separator')) })];
  });
}

/** The collision a 409 duplicate names: the first of `details.fields` (the field in conflict), as a translation key part. */
function duplicateField(details: Record<string, unknown>): string | undefined {
  const first = Array.isArray(details.fields) ? (details.fields[0] as { field?: unknown } | undefined) : undefined;
  const field = typeof first?.field === 'string' ? first.field.replace(/\[\d+\]$/, '') : undefined;
  return field && i18next.exists(`errors:duplicateField.${field}`) ? field : undefined;
}

/**
 * Localized text for an error. Domain codes the UI package does not know (invalid_variant, blocked_by_dependency with
 * what blocks, duplicate with its field, unit and value codes) have texts in errors.json; the standard codes, network failures and
 * unknown codes use the package's texts (`standard` is `useApiErrorMessage()`). 428 if_match_required is a bug of
 * this app and gets the generic message.
 */
export function errorMessage(t: TFunction, err: unknown, standard: (e: unknown) => string = (e) => apiErrorMessage(e, resolveUiLocale(i18next.language))): string {
  if (!(err instanceof ApiError)) return standard(err);
  // 412 is a stale If-Match whatever the body says; 409 version_conflict is the older spelling of the same thing.
  if (isVersionConflict(err)) return t('errors:conflict');
  const d = err.details;
  const value = typeof d.value === 'string' ? d.value : undefined;
  switch (err.code) {
    case 'blocked_by_dependency':
      return [t('errors:codes.blocked_by_dependency'), ...blockerSentences(t, d.blockers)].join(' ');
    // The older API's spelling of blocked_by_dependency, kept while it may still be deployed.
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
  // Details such as `remaining` and `lineNo` (line_quantity_exceeded) fill the text's placeholders, and a code that has a
  // `_value` text uses it to name a clashing `details.value` (subgroup_name_conflict).
  const key = `errors:codes.${err.code}`;
  const vars = Object.fromEntries(Object.entries(d).filter(([, v]) => typeof v === 'string' || typeof v === 'number'));
  if (value !== undefined && i18next.exists(`${key}_value`)) return t(`${key}_value`, vars);
  if (i18next.exists(key)) return t(key, vars);
  // The standard codes (and the generic text for an unknown one) come from the UI package; the server's English message is never shown.
  return standard(new ApiError(err.status, err.code, '', {}));
}

/** The ids of the items a version conflict of the review batch names as stale (`details.items`); empty otherwise. */
export function staleItemIdsOf(err: unknown): string[] {
  if (!(err instanceof ApiError) || !isVersionConflict(err) || !Array.isArray(err.details.items)) return [];
  return err.details.items
    .filter((i): i is ItemVersionResult => typeof i === 'object' && i !== null && typeof (i as ItemVersionResult).itemId === 'string' && (i as ItemVersionResult).stale === true)
    .map((i) => i.itemId);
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
