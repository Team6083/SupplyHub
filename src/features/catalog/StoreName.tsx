import { Button, Flex, Text } from '@chakra-ui/react';
import { useTranslation } from 'react-i18next';

/** The name a store gives a part chosen from the catalog, offered while the name field (`current`) has another one. */
export function StoreName({ name, current, onUse }: { name: string | null; current: string; onUse: () => void }) {
  const { t } = useTranslation();
  if (!name || current.trim() === name) return null;
  return (
    <Flex wrap="wrap" align="center" columnGap="2" rowGap="1">
      <Text textStyle="sm" color="fg.muted" minW="0" overflowWrap="anywhere">{t('storeName.label', { name })}</Text>
      <Button type="button" size="sm" variant="outline" onClick={onUse}>{t('storeName.use')}</Button>
    </Flex>
  );
}
