import { Box, Flex, HStack, Spinner, Text } from '@chakra-ui/react';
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
  /** Whether the store has the product, when it says so. */
  inStock?: boolean | null;
  /** A price that was found but not filled in, being in another currency than the form's. */
  otherPrice?: { amount: string; currency: string };
}

/** The one status line of a form filled from the catalog or the product lookup. */
export function FillStatus({ state, priceMissing }: { state: FillState | null; priceMissing: boolean }) {
  const { t } = useTranslation();
  const source = state?.catalog && state.lookup ? t('fillStatus.fromBoth') : state?.catalog ? t('fillStatus.fromCatalog') : state?.lookup ? t('fillStatus.fromLookup') : '';
  const price = state?.otherPrice ? t('fillStatus.otherCurrency', state.otherPrice) : priceMissing ? t(state?.searched ? 'fillStatus.noPrice' : 'fillStatus.enterPrice') : '';
  const stock = state?.inStock == null ? '' : t(state.inStock ? 'fillStatus.inStock' : 'fillStatus.outOfStock');
  const empty = !state || (!state.looking && !source && !stock && !price);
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
          {(source || stock) && (
            <Flex wrap="wrap" columnGap="1">
              {source && <Text>{source}</Text>}
              {stock && <Text color={state.inStock ? 'fg.success' : 'fg.warning'}>{stock}</Text>}
            </Flex>
          )}
          {price && <Text color="fg.warning">{price}</Text>}
        </>
      )}
    </Box>
  );
}
