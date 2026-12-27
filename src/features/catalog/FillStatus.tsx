import { Box, HStack, Spinner, Text } from '@chakra-ui/react';
import { useTranslation } from 'react-i18next';

/** How filling a form's product fields is going, or where its values came from. */
export interface FillState {
  looking: boolean;
  /** Values came from the parts catalog. */
  catalog: boolean;
  /** Values came from the product lookup. */
  lookup: boolean;
  /** The product lookup was asked, so a price that is still missing was not found. */
  searched: boolean;
  /** A price that was found but not filled in, being in another currency than the form's. */
  otherPrice?: { amount: string; currency: string };
}

/** The one status line of a form filled from the catalog or the product lookup. */
export function FillStatus({ state, priceMissing }: { state: FillState | null; priceMissing: boolean }) {
  const { t } = useTranslation();
  const source = state?.catalog && state.lookup ? t('fillStatus.fromBoth') : state?.catalog ? t('fillStatus.fromCatalog') : state?.lookup ? t('fillStatus.fromLookup') : '';
  const price = state?.otherPrice ? t('fillStatus.otherCurrency', state.otherPrice) : priceMissing ? t(state?.searched ? 'fillStatus.noPrice' : 'fillStatus.enterPrice') : '';
  const empty = !state || (!state.looking && !source && !price);
  // Always there, so that what appears in it is announced; out of the layout while it has nothing to say.
  return (
    <Box role="status" srOnly={empty || undefined} textStyle="sm" color="fg.muted">
      {state?.looking ? (
        <HStack gap="2">
          <Spinner size="xs" aria-hidden />
          <Text>{t('fillStatus.looking')}</Text>
        </HStack>
      ) : state && (
        <>
          {source && <Text>{source}</Text>}
          {price && <Text color="fg.warning">{price}</Text>}
        </>
      )}
    </Box>
  );
}
