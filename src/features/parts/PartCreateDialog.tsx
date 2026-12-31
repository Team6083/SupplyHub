import { Alert, Button, chakra, Checkbox, Dialog, Stack, Text } from '@chakra-ui/react';
import { zodResolver } from '@hookform/resolvers/zod';
import { ApiError, toaster } from '@team6083/ui';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { errorMessage, fieldIssueText } from '../../api/errors';
import type { Part } from '../../api/partbook/generated/model';
import { useCreatePart, useCreateSupplierPartOf } from '../../api/partbook/mutations';
import { useBackendAccess } from '../../auth/useAccess';
import { ErrorAlert } from '../../components/ErrorAlert';
import { AppDialog, DialogFooter } from '../../components/ui/dialog';
import { useFieldError, useServerFieldErrors } from '../../components/ui/form';
import type { LookupResult } from '../batches/productLookup';
import { FillOffer } from '../catalog/FillOffer';
import { compact, type Field, type Write } from '../catalog/fillRule';
import { compatibleUnits, useTemplates, useUnits } from '../catalog/reference';
import { useFieldFill } from '../catalog/useFieldFill';
import { CompanyPicker } from '../companies/CompanyPicker';
import { ParameterInput } from './ParameterInput';
import { PartFields } from './PartFields';
import { createBody, parameterField, partField, partSchema, partValues, type ParamInput, type PartValues } from './partForm';
import { supplierPartCreateBody, supplierPartField, supplierPartSchema, supplierPartValues, type SupplierPartValues } from './partLinkForms';
import { PartStoreLookup, type StoreAnswer } from './PartStoreLookup';
import { SupplierPartFields } from './SupplierPartFields';

/** The fields of each form that a product lookup fills. */
const PART_INPUTS: Partial<Record<keyof PartValues, Field>> = { name: 'name' };
const SUPPLIER_INPUTS: Partial<Record<keyof SupplierPartValues, Field>> = { companyId: 'vendor', sku: 'sku', url: 'productUrl', gtin: 'gtin' };
const SUPPLIER_INPUT = { sku: 'sku', productUrl: 'url', gtin: 'gtin' } as const;

interface Props {
  /** The template part to make a variant of; its category is kept. */
  templatePart?: Part | null;
  /** A refetch of the template part failed; the dialog goes on with the one it has. */
  templateError?: unknown;
  onClose: () => void;
  /** Called with the new part. */
  onCreated: (part: Part) => void;
}

/**
 * The dialog for creating a part, or a variant of a template part. A variant also asks for the parameters its template
 * part says variants fill in; it has no values of its own for any other, those it inherits.
 *
 * With a product lookup it can also create a supplier part, in a second request once the part is there.
 */
export function PartCreateDialog({ templatePart, templateError, onClose, onCreated }: Props) {
  const { t } = useTranslation('parts');
  // The part, once it exists while its supplier part does not yet.
  const [created, setCreated] = useState<Part | null>(null);
  // Both are being saved: closing now would leave the second one unsent or its failure unseen.
  const [saving, setSaving] = useState(false);
  const done = (part: Part) => {
    toaster.success({ title: t('createdToast') });
    onCreated(part);
  };
  const close = () => {
    if (saving) return;
    if (created) done(created);
    else onClose();
  };
  return (
    <AppDialog open onClose={close} title={templatePart ? t('newVariantOf', { name: templatePart.name }) : t('newPart')} size="lg">
      <PartCreateForm templatePart={templatePart} templateError={templateError} created={created} onPartCreated={setCreated} onSaving={setSaving} onDone={done} />
    </AppDialog>
  );
}

interface FormProps extends Pick<Props, 'templatePart' | 'templateError'> {
  created: Part | null;
  onPartCreated: (part: Part) => void;
  onSaving: (saving: boolean) => void;
  onDone: (part: Part) => void;
}

function PartCreateForm({ templatePart, templateError, created, onPartCreated, onSaving, onDone }: FormProps) {
  const { t } = useTranslation('parts');
  const create = useCreatePart();
  const link = useCreateSupplierPartOf();
  // Without access, nothing is asked of the purchasing backend.
  const canLookUp = useBackendAccess('procurementHub').status === 'granted';
  const form = useForm<PartValues>({
    resolver: zodResolver(partSchema),
    // A variant keeps its template part's category and unit, and is a part of its own.
    defaultValues: partValues(null, templatePart ? { categoryId: templatePart.categoryId, unit: templatePart.unit ?? '', trackingMode: templatePart.trackingMode } : {}),
  });
  const rest = useServerFieldErrors(form, create.error, partField);
  // Without the templates (yet), nothing is asked.
  const { byId } = useTemplates();
  const { units } = useUnits();
  const asked = (templatePart?.variantParameters ?? []).flatMap((id) => byId.get(id) ?? []);
  // By template id, apart from the templates: what was typed stays however the templates load.
  const [inputs, setInputs] = useState<Record<string, ParamInput>>({});
  const paramErrors: Record<string, string> = {};
  const otherIssues = rest.filter((issue) => {
    const id = parameterField(issue.field, create.variables?.parameters);
    if (!id || !asked.some((a) => a.id === id)) return true;
    paramErrors[id] ??= fieldIssueText(t, issue);
    return false;
  });

  // The supplier part that a lookup offers to add. It has a form of its own, which is validated only while it is added.
  const supplier = useForm({ resolver: zodResolver(supplierPartSchema), defaultValues: supplierPartValues(null) });
  const [found, setFound] = useState<LookupResult | null>(null);
  const [addSupplier, setAddSupplier] = useState(true);
  const offered = !!found && !!(found.sku.trim() || found.url);
  const withSupplier = offered && addSupplier;
  const supplierGroup = useRef<HTMLDivElement>(null);
  const fieldError = useFieldError();
  const supplierRest = useServerFieldErrors(supplier, link.error, supplierPartField);
  // A 409 duplicate or a unit error names its field too.
  const { setError } = supplier;
  useEffect(() => {
    const error = link.error;
    if (!(error instanceof ApiError) || error.code === 'invalid_request' || !Array.isArray(error.details.fields)) return;
    for (const { field } of error.details.fields as { field: string }[]) {
      const name = supplierPartField(field);
      if (name) setError(name, { type: 'server', message: errorMessage(t, error) });
    }
  }, [link.error, setError, t]);
  // The pack is measured like the part: a unit that no longer fits follows the part's again.
  const unit = useWatch({ control: form.control, name: 'unit' });
  const [companyId, packUnit] = useWatch({ control: supplier.control, name: ['companyId', 'packUnit'] });
  useEffect(() => {
    if (packUnit && units.length > 0 && !compatibleUnits(units, unit).some((u) => u.symbol === packUnit)) supplier.setValue('packUnit', '');
  }, [unit, packUnit, units, supplier]);

  const nameFill = useFieldFill({
    form,
    inputs: PART_INPUTS,
    read: () => ({ name: form.getValues('name') }),
    write: (change: Write) => {
      if (change.field === 'name') form.setValue('name', change.value ?? '', { shouldDirty: true, shouldValidate: form.formState.isSubmitted });
    },
  });
  const setSupplier = (key: 'companyId' | 'sku' | 'url' | 'gtin', value: string) =>
    supplier.setValue(key, value, { shouldDirty: true, shouldValidate: supplier.formState.isSubmitted });
  const supplierFill = useFieldFill({
    form: supplier,
    inputs: SUPPLIER_INPUTS,
    read: () => {
      const v = supplier.getValues();
      return { vendor: { id: v.companyId, name: '' }, sku: v.sku, productUrl: v.url, gtin: v.gtin };
    },
    write: (change: Write) => {
      if (change.field === 'vendor') setSupplier('companyId', change.value?.id ?? '');
      else if (change.field === 'sku' || change.field === 'productUrl' || change.field === 'gtin') setSupplier(SUPPLIER_INPUT[change.field], change.value ?? '');
    },
  });
  // No request is sent twice, and no answer of a lookup changes what is being saved.
  const sending = useRef(false);
  const partExists = useRef(false);
  const onFound = ({ result, company, gtin }: StoreAnswer) => {
    if (sending.current || partExists.current) return;
    // What the last lookup filled goes first: this one may be another product.
    nameFill.apply({}, { fresh: true });
    supplierFill.apply({}, { fresh: true });
    nameFill.apply({ store: compact({ name: result.name }) });
    supplierFill.apply({
      store: compact({ vendor: company ? { id: company.id, name: company.name } : undefined, sku: result.sku, productUrl: result.url, gtin }),
    });
    setFound(result);
  };
  const supplierOffer = (field: Field) => (
    <FillOffer offer={supplierFill.offer(field)} onUse={(o) => {
      supplierFill.take(o);
      if (o.field === 'sku' || o.field === 'productUrl' || o.field === 'gtin') supplier.setFocus(SUPPLIER_INPUT[o.field]);
    }} />
  );

  const settled = () => {
    sending.current = false;
    onSaving(false);
  };
  const saveSupplier = (part: Part, values: SupplierPartValues) => {
    onSaving(true);
    link.mutate({ partId: part.id, body: supplierPartCreateBody(values) }, { onSuccess: () => onDone(part), onSettled: settled });
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (sending.current) return;
    sending.current = true;
    let paired: SupplierPartValues | undefined;
    // First, so that focus goes to an invalid field of the part rather than one below.
    if (withSupplier) await supplier.handleSubmit((s) => { paired = s; })();
    if (created) {
      if (paired) saveSupplier(created, paired);
      else if (!withSupplier) onDone(created);
      else sending.current = false;
      return;
    }
    let sent = false;
    await form.handleSubmit((v) => {
      if (withSupplier && !paired) {
        supplierGroup.current?.scrollIntoView({ block: 'nearest' });
        return;
      }
      sent = true;
      if (paired) onSaving(true);
      create.mutate(createBody(v, templatePart?.id, asked.map((template) => ({ template, input: inputs[template.id] }))), {
        onSuccess: (part) => {
          if (!paired) return onDone(part);
          partExists.current = true;
          onPartCreated(part);
          saveSupplier(part, paired);
        },
        onError: settled,
      });
    })();
    if (!sent) sending.current = false;
  };
  return (
    <form onSubmit={(e) => void submit(e)} noValidate>
      <Dialog.Body>
        <Stack gap="3">
          <ErrorAlert error={templateError} />
          {canLookUp && (
            <PartStoreLookup disabled={!!created} filled={nameFill.has('store') || supplierFill.has('store')} onFound={onFound}>
              {/* Its fields are at the end, out of sight: what else will be created is said here. */}
              {offered && (
                <Stack gap="1">
                  <Checkbox.Root size="sm" checked={addSupplier} onCheckedChange={(e) => setAddSupplier(e.checked === true)}>
                    <Checkbox.HiddenInput />
                    <Checkbox.Control />
                    <Checkbox.Label>{t('alsoAddSupplierPart')}</Checkbox.Label>
                  </Checkbox.Root>
                  {addSupplier && (
                    <Text textStyle="xs" color="fg.muted" overflowWrap="anywhere">
                      {t('storeLookup.supplierNote', { product: [found.vendorName.trim(), found.sku.trim()].filter(Boolean).join(' · ') || found.url })}
                    </Text>
                  )}
                </Stack>
              )}
            </PartStoreLookup>
          )}
          {/* A part that exists is not edited here. */}
          <chakra.fieldset disabled={!!created} minW="0">
            <PartFields form={form} categoryLocked={!!templatePart} categoryHelp={t('categoryLockedNew')} variant={!!templatePart}
              nameNote={<FillOffer offer={nameFill.offer('name')} onUse={(o) => { nameFill.take(o); form.setFocus('name'); }} />}>
              {/* Near the top: at the end they would be out of sight. */}
              {asked.length > 0 && (
                <Stack gap="3" role="group" aria-label={t('parameters')}>
                  <Stack gap="1">
                    <Text textStyle="sm" fontWeight="medium">{t('parameters')}</Text>
                    <Text textStyle="xs" color="fg.muted">{t('variantParametersNote')}</Text>
                  </Stack>
                  {asked.map((template) => (
                    <ParameterInput
                      key={template.id} template={template} units={units} value={inputs[template.id] ?? { value: '', unit: '' }}
                      onChange={(next) => setInputs((all) => ({ ...all, [template.id]: next }))} errorText={paramErrors[template.id]}
                    />
                  ))}
                </Stack>
              )}
            </PartFields>
          </chakra.fieldset>
          {withSupplier && (
            <Stack ref={supplierGroup} gap="3" role="group" aria-label={t('supplierPart')} borderWidth="1px" rounded="md" p="3">
              <Text textStyle="sm" fontWeight="semibold">{t('supplierPart')}</Text>
              <Stack gap="1">
                <Controller control={supplier.control} name="companyId" render={({ field }) => (
                  <CompanyPicker label={t('supplier')} role="supplier" required value={field.value} onChange={field.onChange} errorText={fieldError(supplier.formState.errors.companyId)} />
                )} />
                {!companyId && found.vendorName.trim() && <Text textStyle="sm" color="fg.muted">{t('storeLookup.chooseCompany', { store: found.vendorName.trim() })}</Text>}
                {supplierOffer('vendor')}
              </Stack>
              <SupplierPartFields form={supplier} part={{ unit: unit || null }} notes={{ sku: supplierOffer('sku'), url: supplierOffer('productUrl'), gtin: supplierOffer('gtin') }} />
            </Stack>
          )}
          {created && !link.isPending && (
            <Alert.Root status="warning" role="status">
              <Alert.Indicator />
              <Alert.Content><Alert.Description>{t('storeLookup.linkFailed')}</Alert.Description></Alert.Content>
            </Alert.Root>
          )}
          <ErrorAlert error={create.error ?? link.error} issues={create.error ? otherIssues : supplierRest} />
        </Stack>
      </Dialog.Body>
      <DialogFooter><Button size="sm" type="submit" loading={create.isPending || link.isPending}>{t('common:actions.save')}</Button></DialogFooter>
    </form>
  );
}
