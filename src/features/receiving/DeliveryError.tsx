import { Alert } from '@chakra-ui/react';
import { ApiError } from '@team6083/ui';
import type { ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import { ErrorAlert } from '../../components/ErrorAlert';

/** ErrorAlert for writes that choose vendor orders: the shared text of order_not_placed is about something else. */
export function DeliveryError(props: ComponentProps<typeof ErrorAlert>) {
  const { t } = useTranslation('receiving');
  if (!props.locked && props.error instanceof ApiError && props.error.code === 'order_not_placed') {
    return (
      <Alert.Root status="error" role="alert">
        <Alert.Indicator />
        <Alert.Description>{t('orders.notPlaced')}</Alert.Description>
      </Alert.Root>
    );
  }
  return <ErrorAlert {...props} />;
}
