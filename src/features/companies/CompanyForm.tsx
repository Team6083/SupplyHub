import { Button, Dialog, Stack } from '@chakra-ui/react';
import { zodResolver } from '@hookform/resolvers/zod';
import { toaster } from '@team6083/ui';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import type { Company } from '../../api/partbook/generated/model';
import { companyKey, useCreateCompany, useUpdateCompany } from '../../api/partbook/mutations';
import { useLoadLatest } from '../../api/useLoadLatest';
import { unlockConflict } from '../../api/versioned';
import { ErrorAlert } from '../../components/ErrorAlert';
import { AppDialog, DialogFooter } from '../../components/ui/dialog';
import { useServerFieldErrors } from '../../components/ui/form';
import { CompanyFields } from './CompanyFields';
import { companyField, companySchema, companyValues, createBody, patchBody, type CompanyValues } from './companyForm';

interface Props {
  /** The company to edit, or null to create one. */
  company: Company | null;
  /** Called with the saved company. */
  onSaved: (company: Company) => void;
  onCancel: () => void;
  /** Refetches the company (after a conflict), resolving to its latest data. */
  reload?: () => Promise<Company | undefined>;
  /** What a new company's form starts with. */
  initial?: Partial<CompanyValues>;
  /** The company must be a supplier: that box stays ticked. */
  supplierRequired?: boolean;
  /** No toast on saving: the caller reports what it goes on to do. */
  quiet?: boolean;
}

interface DialogProps extends Omit<Props, 'onCancel'> {
  open: boolean;
  onClose: () => void;
}

/** The dialog for creating (company null) or editing a company. Closing it, by Cancel or otherwise, releases a conflict lock. */
export function CompanyDialog({ open, onClose, ...props }: DialogProps) {
  const { t } = useTranslation('companies');
  return (
    <AppDialog open={open} onClose={() => { if (props.company) unlockConflict(companyKey(props.company.id)); onClose(); }} title={props.company ? t('edit') : t('create')}>
      <CompanyForm {...props} onCancel={onClose} />
    </AppDialog>
  );
}

/**
 * The form of the company dialog. On a version conflict it keeps what the user typed; "Load latest" replaces it with
 * the current data. Nothing is resent automatically.
 */
export function CompanyForm({ company, onSaved, onCancel, reload, initial, supplierRequired, quiet }: Props) {
  const { t } = useTranslation('companies');
  // The form works from the company as it was when editing began (see useLoadLatest).
  const [base, setBase] = useState(company);
  const create = useCreateCompany();
  const update = useUpdateCompany(company?.id ?? '');
  const mutation = company ? update : create;
  const form = useForm({ resolver: zodResolver(companySchema), defaultValues: { ...companyValues(company), ...initial } });
  const rest = useServerFieldErrors(form, mutation.error, companyField);
  const { locked, loading, loadLatest } = useLoadLatest(
    companyKey(company?.id ?? ''),
    async () => reload?.(),
    (latest) => {
      setBase(latest);
      form.reset(companyValues(latest));
    },
    mutation.reset,
  );

  const submit = form.handleSubmit((v) => {
    if (company && base) {
      const patch = patchBody(base, v);
      if (Object.keys(patch).length === 0) return onCancel();
      update.mutate({ version: base.version, patch }, { onSuccess: (saved) => { toaster.success({ title: t('savedToast') }); onSaved(saved); } });
    } else {
      create.mutate(createBody(v), { onSuccess: (saved) => { if (!quiet) toaster.success({ title: t('createdToast') }); onSaved(saved); } });
    }
  });

  return (
    <form onSubmit={submit} noValidate>
      <Dialog.Body>
      <Stack gap="3">
        <CompanyFields form={form} supplierRequired={supplierRequired} />
        <ErrorAlert error={mutation.error} locked={locked} issues={rest} onLoadLatest={reload ? () => void loadLatest() : undefined} loadingLatest={loading} />
      </Stack>
      </Dialog.Body>
      <DialogFooter><Button size="sm" type="submit" loading={mutation.isPending} disabled={locked}>{t('common:actions.save')}</Button></DialogFooter>
    </form>
  );
}
