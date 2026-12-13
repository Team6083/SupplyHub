import { Alert, Button } from '@chakra-ui/react';
import { useTranslation } from 'react-i18next';
import { useVersionCheck } from '../version/useVersionCheck';

/** "SupplyHub has been updated, reload": shown once /version.json names another build than the running one. Writes are not blocked. */
export function UpdateBanner() {
  const { t } = useTranslation();
  const updated = useVersionCheck();
  if (!updated) return null;
  return (
    <Alert.Root status="warning" position="sticky" top="0" zIndex="banner" rounded="none" data-testid="app-outdated-banner">
      <Alert.Indicator />
      <Alert.Content>
        <Alert.Title>{t('update.title', { app: t('app.name') })}</Alert.Title>
        <Alert.Description>{t('update.body')}</Alert.Description>
      </Alert.Content>
      <Button size="sm" colorPalette="orange" alignSelf="center" onClick={() => window.location.reload()}>{t('update.reload')}</Button>
    </Alert.Root>
  );
}
