import { Button, Dialog, HStack, Stack, Text } from '@chakra-ui/react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LuListChecks, LuX } from 'react-icons/lu';
import type { DeliveryVendorOrder } from '../../api/procurementHub/types';
import { AppDialog, DialogFooter } from '../../components/ui/dialog';
import { orderLabel } from '../labels';
import { OrderPicker } from './OrderPicker';

function Choose({ value, onApply }: { value: DeliveryVendorOrder[]; onApply: (orders: DeliveryVendorOrder[]) => void }) {
  const { t } = useTranslation('receiving');
  const [picked, setPicked] = useState(value);
  return (
    <>
      <Dialog.Body>
        <OrderPicker value={picked} onChange={setPicked} />
      </Dialog.Body>
      <DialogFooter>
        <Button size="sm" onClick={() => onApply(picked)}>{t('orders.apply')}</Button>
      </DialogFooter>
    </>
  );
}

/** The orders a new delivery contains: each removable, and a dialog to choose them. */
export function ChosenOrders({ value, onChange }: { value: DeliveryVendorOrder[]; onChange: (orders: DeliveryVendorOrder[]) => void }) {
  const { t } = useTranslation('receiving');
  const [open, setOpen] = useState(false);
  return (
    <Stack gap="2">
      <Text textStyle="sm" fontWeight="medium">{t('orders.title')}</Text>
      <HStack gap="2" wrap="wrap">
        {value.map((o) => (
          <Button
            key={o.id} size="sm" variant="subtle" h="auto" py="1.5" whiteSpace="normal" textAlign="start"
            aria-label={t('orders.remove', { order: orderLabel(o.number) })} onClick={() => onChange(value.filter((c) => c.id !== o.id))}
          >
            {`${orderLabel(o.number)} · ${o.vendorName}`}<LuX />
          </Button>
        ))}
        <Button size="sm" variant="outline" onClick={() => setOpen(true)}><LuListChecks />{t('orders.choose')}</Button>
      </HStack>
      <AppDialog open={open} onClose={() => setOpen(false)} title={t('orders.title')}>
        <Choose value={value} onApply={(orders) => { onChange(orders); setOpen(false); }} />
      </AppDialog>
    </Stack>
  );
}
