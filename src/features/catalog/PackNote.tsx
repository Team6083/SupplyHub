import { Text } from '@chakra-ui/react';
import { useTranslation } from 'react-i18next';

/** What a choice from the catalog left to know: the SKU it filled, its pack size, or that there was no supplier. */
export interface Picked {
  sku: string;
  pack: string | null;
  noSupplier: boolean;
}

/** By the quantity: how many pieces one unit of the chosen SKU is. */
export function PackNote({ picked, sku }: { picked: Picked | null; sku: string }) {
  const { t } = useTranslation();
  // The pack belongs to the SKU: typing another one ends the hint.
  if (!picked?.pack || sku !== picked.sku) return null;
  return <Text textStyle="sm" color="fg.warning">{t('partSearch.packHint', { size: picked.pack })}</Text>;
}
