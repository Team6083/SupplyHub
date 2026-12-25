import { HStack } from '@chakra-ui/react';
import { useTranslation } from 'react-i18next';
import { StatusBadge } from '../../components/StatusBadge';
import { shortDay } from '../dates';
import type { NeededState } from './neededDate';

/** The line under an item's name that says when it is needed, with a badge when that is past or close. */
export function NeededBy({ date, state }: { date: string; state: NeededState | null }) {
  const { t } = useTranslation('batches');
  return (
    <HStack as="span" gap="1" wrap="wrap" textStyle="xs" fontWeight="normal" color="fg.muted">
      <span>{t('neededBy.line', { date: shortDay(date) })}</span>
      {state && <StatusBadge tone={state === 'overdue' ? 'bad' : 'attention'}>{t(`neededBy.${state}`)}</StatusBadge>}
    </HStack>
  );
}
