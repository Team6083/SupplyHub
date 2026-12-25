import { Text } from '@chakra-ui/react';
import { useTranslation } from 'react-i18next';

/** What a choice from the catalog left to know: the SKU it filled, its pack size, or that there was no supplier. */
export interface Picked {
  sku: string;
  pack: string | null;
  noSupplier: boolean;
}

export function PickNotes({ picked, sku }: { picked: Picked | null; sku: string }) {
  const { t } = useTranslation();
  if (!picked) return null;
  return (
    <>
      {picked.noSupplier && <Text textStyle="sm" color="fg.muted">{t('partSearch.noSupplier')}</Text>}
      {/* The pack belongs to the SKU: typing another one ends the hint. */}
      {picked.pack && sku === picked.sku && <Text textStyle="sm" color="fg.warning">{t('partSearch.packHint', { size: picked.pack })}</Text>}
    </>
  );
}
