import { HStack } from '@chakra-ui/react';
import { useTranslation } from 'react-i18next';
import { StatusBadge } from '../../components/StatusBadge';
import { shortDay } from '../dates';
import type { NeededState } from './neededDate';

/** A needed-by date, with a badge when it is past or close. */
export function NeededBy({ date, state }: { date: string; state: NeededState | null }) {
  const { t } = useTranslation('batches');
  return (
    <HStack as="span" display="inline-flex" gap="1" wrap="wrap">
      <span>{shortDay(date)}</span>
      {state && <StatusBadge tone={state === 'overdue' ? 'bad' : 'attention'}>{t(`neededBy.${state}`)}</StatusBadge>}
    </HStack>
  );
}
