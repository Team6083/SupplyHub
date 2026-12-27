import { Button, Flex, Text } from '@chakra-ui/react';
import { useTranslation } from 'react-i18next';
import { offerText, type Offer } from './fillRule';

/** Below a field: what the catalog or a store has for it that the field does not. `undo`: the store's value replaced it. */
export function FillOffer({ offer, onUse }: { offer: (Offer & { undo: boolean }) | null; onUse: (offer: Offer) => void }) {
  const { t } = useTranslation();
  if (!offer) return null;
  const value = offerText(offer.value);
  return (
    <Flex wrap="wrap" align="center" columnGap="1">
      <Text textStyle="sm" color="fg.muted" minW="0" overflowWrap="anywhere">{t(`offer.${offer.source}`, { value })}</Text>
      {/* A text button in the line of the value: next to the form's own buttons it is a side matter. */}
      <Button type="button" size="xs" variant="plain" h="6" minW="0" px="1" textDecoration="underline" aria-label={t(offer.undo ? 'offer.undoLabel' : 'offer.useLabel', { value, field: t(`offer.fields.${offer.field}`) })} onClick={() => onUse(offer)}>
        {t(offer.undo ? 'offer.undo' : 'offer.use')}
      </Button>
    </Flex>
  );
}
