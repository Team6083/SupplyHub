import { useCallback, useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { FieldValues, Path, UseFormReturn } from 'react-hook-form';
import { z } from 'zod';
import { splitFieldIssues, type FieldIssue } from '../../api/errors';
import { validateAmount, type AmountRules } from '../../features/money';

/*
 * The one form pattern of the app: react-hook-form with a zod schema, validated on submit (then again on every
 * change), the error under its field, `required` on every required FormField, and the submit button always enabled.
 * Schema messages are i18n keys, translated where they are shown with useFieldError(). Errors of the server's
 * invalid_request answer are put on their fields with useServerFieldErrors(); they carry the translated text.
 */

/** A required text: blank (after trimming) fails with "required". */
export const requiredText = (max?: number) => {
  const s = z.string().trim().min(1, 'common:validation.required');
  return max ? s.max(max, 'common:validation.tooLong') : s;
};

/** A whole number of at least 1, typed as text. */
export const positiveInt = (message = 'common:validation.invalid') => z.string().trim().regex(/^[1-9]\d*$/, message);

/** A decimal amount typed as text, checked with validateAmount; `optional` also accepts a blank field. */
export function amountText(rules: AmountRules, optional = false) {
  return z.string().superRefine((v, ctx) => {
    if (optional && !v.trim()) return;
    const e = validateAmount(v, rules);
    if (e) ctx.addIssue({ code: 'custom', message: `purchasing:amount.${e}` });
  });
}

/** Translates a field's error (a schema message key) for FormField's errorText; a server error is already text. */
export function useFieldError() {
  const { t } = useTranslation();
  return useCallback(
    (e: { message?: string; type?: string } | undefined) => (e?.message ? (e.type === 'server' ? e.message : t(e.message)) : undefined),
    [t],
  );
}

/**
 * Puts the field errors of a failed write (400 invalid_request, `details.fields`) on the form fields they belong to.
 * `resolve` turns the API's JSON path (`aliases[1]`, `defaultCurrency`) into the form's field name, or undefined when
 * the form has no such field. Returns the field errors without a field, for the form's error alert.
 */
export function useServerFieldErrors<T extends FieldValues>(
  form: UseFormReturn<T>,
  error: unknown,
  resolve: (field: string) => Path<T> | undefined,
): FieldIssue[] {
  const { t } = useTranslation();
  const split = useMemo(() => splitFieldIssues<Path<T>>(t, error, resolve), [t, error, resolve]);
  const { setError } = form;
  useEffect(() => {
    for (const [name, message] of Object.entries(split.byField)) setError(name as Path<T>, { type: 'server', message: message as string });
  }, [split, setError]);
  return split.rest;
}
