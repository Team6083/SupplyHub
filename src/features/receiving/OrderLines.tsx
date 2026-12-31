import { Box, Button, HStack, Input, Skeleton, Stack, Text } from '@chakra-ui/react';
import { useTranslation } from 'react-i18next';
import { ErrorAlert } from '../../components/ErrorAlert';
import { FormField } from '../../components/ui/field';
import { orderLabel } from '../labels';
import { parseCount, type allocate } from './allocate';
import type { BoxLineDraft } from './BoxLineCard';
import { coveringLine, type OrderRow } from './orderLines';

interface Props {
  rows: OrderRow[];
  /** What each row's order line gets, in the order of `rows`. */
  allocations: ReturnType<typeof allocate>[];
  lines: BoxLineDraft[];
  loading: boolean;
  error: unknown;
  onQuantity: (row: OrderRow, good: string) => void;
  /** Turns the row into a box line, where problem units and matching can be edited. */
  onProblem: (row: OrderRow) => void;
}

/** The outstanding lines of the chosen orders, one quantity each. */
export function OrderLines({ rows, allocations, lines, loading, error, onQuantity, onProblem }: Props) {
  const { t } = useTranslation('receiving');
  return (
    <Stack gap="2" as="section" aria-label={t('orders.lines')}>
      <Text textStyle="sm" color="fg.muted">{t('orders.linesHelp')}</Text>
      {loading && <Skeleton h="10" />}
      <ErrorAlert error={error} />
      {!loading && !error && rows.length === 0 && <Text textStyle="sm" color="fg.muted">{t('orders.nothing')}</Text>}
      {rows.map((r, i) => {
        const covered = coveringLine(r, lines);
        const count = parseCount(r.good);
        const left = allocations[i]?.left ?? 0;
        const where = `${orderLabel(r.vendorOrderNumber)} #${r.lineNo}`;
        return (
          <HStack key={r.vendorOrderLineId} borderWidth="1px" rounded="l2" p="2" gap="3" align="flex-start">
            <Stack gap="0.5" flex="1" minW="0">
              <Text textStyle="sm" fontWeight="medium" wordBreak="break-word">{r.name}</Text>
              <Text textStyle="xs" color="fg.muted" wordBreak="break-all">
                {[where, r.vendorName, r.sku, r.unitsPerPack > 1 && t('common:partSearch.pack', { size: r.unitsPerPack }), !r.gone && t('candidates.capacity', { count: r.capacity })].filter(Boolean).join(' · ')}
              </Text>
              {r.gone && <Text textStyle="xs" color="fg.warning">{t('orders.gone')}</Text>}
              {!r.gone && left > 0 && <Text textStyle="xs" color="fg.warning">{t('candidates.leftPending', { count: left })}</Text>}
              {covered >= 0 && (
                <Text textStyle="xs" color={r.good.trim() ? 'fg.warning' : 'fg.muted'}>{t(r.good.trim() ? 'orders.twice' : 'orders.inLine', { n: covered + 1 })}</Text>
              )}
              {covered < 0 && (
                <Box>
                  <Button size="sm" variant="ghost" px="0" aria-label={t('orders.problemFor', { line: where })} onClick={() => onProblem(r)}>{t('orders.problem')}</Button>
                </Box>
              )}
            </Stack>
            <FormField w="6rem" errorText={count === null ? t('box.countInvalid') : undefined} disabled={covered >= 0 && !r.good.trim()}>
              <Input
                value={r.good} inputMode="numeric" placeholder="0" textAlign="end" aria-label={t('orders.quantityFor', { line: where })}
                onChange={(e) => onQuantity(r, e.currentTarget.value)}
              />
            </FormField>
          </HStack>
        );
      })}
    </Stack>
  );
}
