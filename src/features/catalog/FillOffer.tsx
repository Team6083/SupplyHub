import { Button, Flex, Text } from '@chakra-ui/react';
import { useTranslation } from 'react-i18next';
import { offerText, type Offer } from './fillRule';

/** Below a field: what the catalog or a store has for it that the field does not. */
export function FillOffer({ offer, onUse }: { offer: Offer | null; onUse: (offer: Offer) => void }) {
  const { t } = useTranslation();
  if (!offer) return null;
  const value = offerText(offer.value);
  return (
    <Flex wrap="wrap" align="center" columnGap="2" rowGap="1">
      <Text textStyle="sm" color="fg.muted" minW="0" overflowWrap="anywhere">{t(`offer.${offer.source}`, { value })}</Text>
      <Button type="button" size="sm" variant="outline" aria-label={t('offer.useLabel', { value, field: t(`offer.fields.${offer.field}`) })} onClick={() => onUse(offer)}>
        {t('offer.use')}
      </Button>
    </Flex>
  );
}
