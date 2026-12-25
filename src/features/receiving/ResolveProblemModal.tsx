import { Button, Dialog, Stack, Text, Textarea } from '@chakra-ui/react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { Controller, FormProvider, useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useBaseCurrency } from '../../api/procurementHub/meta';
import { z } from 'zod';
import { useReloadProblem, useResolveProblem } from '../../api/procurementHub/deliveries';
import { problemKey } from '../../api/procurementHub/recordKeys';
import { useLoadLatest, useUnlockOnLeave } from '../../api/useLoadLatest';
import type { Problem, ProblemAction } from '../../api/procurementHub/types';
import { ErrorAlert } from '../../components/ErrorAlert';
import { AppDialog, DialogFooter } from '../../components/ui/dialog';
import { FormField } from '../../components/ui/field';
import { SelectField } from '../../components/ui/select';
import { RefundFields, checkRefundAmount, refundBody, refundDefaults, refundShape } from '../orders/RefundFields';

const ACTIONS = ['exchange', 'return_no_replace', 'accept'] as const satisfies readonly ProblemAction[];

// The refund only counts (and is only checked) for a return without replacement.
const resolveSchema = (baseDigits: number) => z.object({
  action: z.enum(ACTIONS),
  note: z.string(),
  ...refundShape(baseDigits),
}).superRefine((v, ctx) => {
  if (v.action === 'return_no_replace') checkRefundAmount(v, ctx);
});

function Form({ problem, baseDigits, onClose }: { problem: Problem; baseDigits: number; onClose: () => void }) {
  const { t } = useTranslation('receiving');
  const baseCurrency = useBaseCurrency();
  const resolve = useResolveProblem();
  // The problem as it was when the dialog opened, or what Load latest brought: its version is sent.
  const [base, setBase] = useState(problem);
  const reload = useReloadProblem(problem.id);
  const { locked, loading, loadLatest } = useLoadLatest(
    problemKey(problem.id),
    reload,
    // Gone (voided with its delivery): there is nothing left to settle.
    (latest) => (latest ? setBase(latest) : onClose()),
    resolve.reset,
  );
  // Closing the dialog releases a conflict lock.
  useUnlockOnLeave(problemKey(problem.id));
  const form = useForm({ resolver: zodResolver(resolveSchema(baseDigits)), defaultValues: { action: 'exchange' as ProblemAction, note: '', ...refundDefaults(baseCurrency) } });
  const refundCurrency = useWatch({ control: form.control, name: 'refundCurrency' });
  const action = useWatch({ control: form.control, name: 'action' });
  const withRefund = action === 'return_no_replace';
  const submit = form.handleSubmit((v) =>
    resolve.mutate({ problem: base, action: v.action, refund: v.action === 'return_no_replace' ? refundBody(v, baseCurrency) : null, note: v.note.trim() }, { onSuccess: onClose }),
  );
  return (
    <>
      <Dialog.Body>
        <form id="resolve-problem-form" onSubmit={submit} noValidate>
          <Stack gap="3">
            <Text>
              {t('problem.summary', { order: base.vendorOrderNumber, n: base.lineNo, name: base.lineName, count: base.quantity, type: t(`problemType.${base.type}`) })}
            </Text>
            <Controller control={form.control} name="action" render={({ field }) => (
              <SelectField
                label={t('problem.action')} name={field.name} value={field.value} onChange={(v) => v && field.onChange(v)} onBlur={field.onBlur}
                helperText={t(`problem.actionHelp.${field.value}`)}
                options={ACTIONS.map((a) => ({ value: a, label: t(`problem.actions.${a}`) }))}
              />
            )} />
            {withRefund && (
              <FormProvider {...form}>
                <RefundFields currency={refundCurrency} baseCurrency={baseCurrency} />
              </FormProvider>
            )}
            <FormField label={t('problem.note')}>
              <Textarea rows={2} autoresize {...form.register('note')} />
            </FormField>
            <ErrorAlert error={resolve.error} locked={locked} onLoadLatest={() => void loadLatest()} loadingLatest={loading} />
          </Stack>
        </form>
      </Dialog.Body>
      <DialogFooter>
        <Button size="sm" type="submit" form="resolve-problem-form" loading={resolve.isPending} disabled={locked}>{t('problem.resolve')}</Button>
      </DialogFooter>
    </>
  );
}

/** Settle an open problem: wait for an exchange, return without replacement (optionally refunded) or accept it as is. */
export function ResolveProblemModal({ problem, baseDigits, onClose }: { problem: Problem | null; baseDigits: number; onClose: () => void }) {
  const { t } = useTranslation('receiving');
  return (
    <AppDialog open={!!problem} onClose={onClose} title={t('problem.resolve')}>
      {problem && <Form problem={problem} baseDigits={baseDigits} onClose={onClose} />}
    </AppDialog>
  );
}
