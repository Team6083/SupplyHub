import { Fieldset, HStack, IconButton, Stack, Text } from '@chakra-ui/react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LuX } from 'react-icons/lu';
import type { User, VendorOrder } from '../../api/procurementHub/types';
import { UserSearchSelect } from '../../components/UserSearchSelect';
import { personName } from '../people';

interface Props {
  /** The buyers' user ids. */
  value: string[];
  onChange: (ids: string[]) => void;
  /** The order's buyers, for their names. */
  known: VendorOrder['buyers'];
  inDialog: boolean;
}

/**
 * The buyers of an order. Anyone who has signed in can be one, too many to list, so the chosen ones are always shown and
 * more are added by search.
 */
export function BuyerPicker({ value, onChange, known, inDialog }: Props) {
  const { t } = useTranslation('purchasing');
  // Added here: the order does not name them until it is saved.
  const [added, setAdded] = useState<User[]>([]);
  const nameOf = (id: string) => {
    const person = known.find((b) => b.id === id) ?? added.find((u) => u.id === id);
    return person ? personName(person) : t('timeline.someone');
  };
  return (
    <Fieldset.Root>
      <Fieldset.Legend textStyle="sm" fontWeight="medium">{t('details.buyers')}</Fieldset.Legend>
      <Stack gap="2">
        {value.length === 0 ? <Text textStyle="sm" color="fg.muted">{t('details.noBuyers')}</Text> : (
          <Stack as="ul" listStyleType="none" gap="1">
            {value.map((id) => (
              <HStack as="li" key={id} justify="space-between" gap="2">
                <Text textStyle="sm">{nameOf(id)}</Text>
                <IconButton type="button" size="sm" variant="ghost" aria-label={t('details.removeBuyer', { name: nameOf(id) })} onClick={() => onChange(value.filter((x) => x !== id))}>
                  <LuX />
                </IconButton>
              </HStack>
            ))}
          </Stack>
        )}
        <UserSearchSelect
          label={t('details.addBuyer')} value={null} excludeIds={value} inDialog={inDialog} clearOnPick
          onChange={(id, user) => {
            if (!id || !user) return;
            setAdded((cur) => [...cur.filter((u) => u.id !== id), user]);
            onChange([...value, id]);
          }}
        />
        <Text textStyle="xs" color="fg.muted">{t('details.buyersHelp')}</Text>
      </Stack>
    </Fieldset.Root>
  );
}
