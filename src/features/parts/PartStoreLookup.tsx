import { Alert, Button, Link as ChakraLink, Group, Input, Separator, Stack } from '@chakra-ui/react';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError } from '@team6083/ui';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link as RouterLink } from 'react-router';
import { errorMessage } from '../../api/errors';
import type { Company } from '../../api/partbook/generated/model';
import { useMeta } from '../../api/procurementHub/meta';
import { useHubApi } from '../../api/procurementHub/useHubApi';
import { FormField } from '../../components/ui/field';
import { paths } from '../../paths';
import type { LookupResult } from '../batches/productLookup';
import { FillStatus } from '../catalog/FillStatus';
import { barcodeProblem, barcodeSearchText } from './barcode';
import { findInCatalog, findStoreCompany, type Existing } from './storeLookup';

export interface StoreAnswer {
  result: LookupResult;
  /** The store's supplier company, when the catalog has it. */
  company: Company | null;
  /** What was looked up, when it is a barcode. */
  gtin: string;
}

interface Props {
  disabled: boolean;
  /** Fields of the form hold what the store has. */
  filled: boolean;
  onFound: (answer: StoreAnswer) => void;
  /** Shown below the answer. */
  children?: ReactNode;
}

/**
 * The lookup box of the New part dialog. Only for those with purchasing access (its requests go to that backend); absent
 * where products cannot be looked up.
 */
export function PartStoreLookup(props: Props) {
  const meta = useMeta();
  return meta.data?.lookupEnabled === true ? <LookupBox {...props} /> : null;
}

function LookupBox({ disabled, filled, onFound, children }: Props) {
  const { t } = useTranslation('parts');
  const api = useHubApi();
  const qc = useQueryClient();
  const [query, setQuery] = useState('');
  const [looking, setLooking] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [existing, setExisting] = useState<Existing | null>(null);
  // Answers to an older lookup, or after closing, are dropped.
  const seq = useRef(0);
  useEffect(() => () => { seq.current = -1; }, []);

  const run = async () => {
    const q = barcodeSearchText(query.trim());
    if (!q || disabled) return;
    const mine = ++seq.current;
    setLooking(true);
    setError(null);
    try {
      const result = await api.get<LookupResult>('/lookup', { query: { q } });
      const company = await findStoreCompany(qc, result);
      if (mine !== seq.current) return;
      setLooking(false);
      setExisting(null);
      // Some SKUs are digits that pass for a barcode.
      onFound({ result, company, gtin: !barcodeProblem(q) && q !== result.sku.trim() ? q : '' });
      const found = await findInCatalog(qc, result, company?.id);
      if (mine === seq.current) setExisting(found);
    } catch (e) {
      if (mine !== seq.current) return;
      setLooking(false);
      setError(e);
    }
  };

  return (
    <Stack gap="2">
      <FormField label={t('storeLookup.label')} helperText={t('storeLookup.help')}>
        <Group attached w="full">
          <Input flex="1" value={query} placeholder={t('storeLookup.placeholder')} autoComplete="off" disabled={disabled}
            onChange={(e) => setQuery(e.currentTarget.value)}
            onKeyDown={(e) => {
              // Enter while an input method is composing only picks its characters.
              if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
              e.preventDefault();
              // The next scan replaces the text.
              e.currentTarget.select();
              void run();
            }} />
          <Button type="button" size="sm" h="auto" alignSelf="stretch" variant="outline" disabled={disabled || looking} onClick={() => void run()}>
            {t('storeLookup.action')}
          </Button>
        </Group>
      </FormField>
      <FillStatus state={looking || filled ? { looking, catalog: false, lookup: filled, searched: true } : null} priceMissing={false} />
      {error != null && (
        <Alert.Root status="warning" role="status">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Description>{error instanceof ApiError && error.code === 'lookup_not_found' ? t('storeLookup.notFound') : errorMessage(t, error)}</Alert.Description>
          </Alert.Content>
        </Alert.Root>
      )}
      {existing && (
        <Alert.Root status="info" role="status">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Description overflowWrap="anywhere">
              {t('storeLookup.existing')}{' '}
              <ChakraLink asChild textDecoration="underline"><RouterLink to={paths.part(existing.partId)}>{existing.name}</RouterLink></ChakraLink>
            </Alert.Description>
          </Alert.Content>
        </Alert.Root>
      )}
      {children}
      <Separator mt="1" />
    </Stack>
  );
}
