import { Button, Checkbox, Input, Skeleton, Stack, Text } from '@chakra-ui/react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { DeliveryVendorOrder } from '../../api/procurementHub/types';
import { useOpenOrders } from '../../api/procurementHub/vendorOrders';
import { ErrorAlert } from '../../components/ErrorAlert';
import { FormField } from '../../components/ui/field';
import { orderLabel } from '../labels';
import { MAX_DELIVERY_ORDERS } from './limits';

/**
 * A searchable checklist of the placed orders still to receive. Orders already chosen are listed even when they are
 * no longer among those, so they can be kept or unchecked.
 */
export function OrderPicker({ value, onChange }: { value: DeliveryVendorOrder[]; onChange: (orders: DeliveryVendorOrder[]) => void }) {
  const { t } = useTranslation('receiving');
  const { t: common } = useTranslation();
  const [search, setSearch] = useState('');
  // The choice as it was on opening stays on top, so a row does not jump when it is unchecked.
  const [initial] = useState(value);
  const open = useOpenOrders();
  const listed = open.data ?? [];
  const options = [
    ...initial.filter((c) => !listed.some((o) => o.id === c.id)).map((c) => ({ ...c, externalOrderNo: '' })),
    ...listed,
  ];
  const needle = search.trim().toLocaleLowerCase();
  const shown = options.filter((o) => `${orderLabel(o.number)} ${o.vendorName} ${o.externalOrderNo}`.toLocaleLowerCase().includes(needle));
  const full = value.length >= MAX_DELIVERY_ORDERS;

  return (
    <Stack gap="2">
      <FormField label={t('orders.search')}>
        <Input value={search} autoComplete="off" onChange={(e) => setSearch(e.currentTarget.value)} />
      </FormField>
      {open.isPending && <Skeleton h="10" />}
      {open.error && (
        <Stack gap="2" alignItems="flex-start">
          <ErrorAlert error={open.error} />
          <Button size="sm" variant="outline" onClick={() => void open.refetch()}>{common('actions.retry')}</Button>
        </Stack>
      )}
      {open.data && shown.length === 0 && <Text textStyle="sm" color="fg.muted">{t(needle ? 'orders.noMatch' : 'orders.none')}</Text>}
      {full && <Text textStyle="sm" color="fg.muted">{t('orders.max', { max: MAX_DELIVERY_ORDERS })}</Text>}
      {shown.map((o) => {
        const checked = value.some((c) => c.id === o.id);
        return (
          <Checkbox.Root
            key={o.id} size="sm" alignItems="flex-start" borderWidth="1px" rounded="l2" p="3" checked={checked} disabled={!checked && full}
            onCheckedChange={(e) => onChange(e.checked ? [...value, { id: o.id, number: o.number, vendorName: o.vendorName }] : value.filter((c) => c.id !== o.id))}
          >
            <Checkbox.HiddenInput />
            <Checkbox.Control mt="0.5" />
            <Checkbox.Label flex="1" minW="0">
              <Text textStyle="sm">{`${orderLabel(o.number)} · ${o.vendorName}`}</Text>
              {o.externalOrderNo && <Text textStyle="xs" color="fg.muted" wordBreak="break-all">{o.externalOrderNo}</Text>}
            </Checkbox.Label>
          </Checkbox.Root>
        );
      })}
    </Stack>
  );
}
