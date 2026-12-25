import { Alert, Button, Card, HStack, Input, SimpleGrid, Stack } from '@chakra-ui/react';
import { TitleBar } from '@team6083/ui';
import { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LuPlus, LuSave, LuTrash2 } from 'react-icons/lu';
import { useNavigate } from 'react-router';
import { useCreateDelivery, useOrderCandidates } from '../api/procurementHub/deliveries';
import { FormField } from '../components/ui/field';
import { todayLocal } from '../features/dates';
import { allocateBox, parseCount } from '../features/receiving/allocate';
import { BoxLineCard, emptyLine, lineErrors, type BoxLineDraft } from '../features/receiving/BoxLineCard';
import { RoleGuard } from '../auth/PurchasingGate';
import { usePurchasingRoles } from '../auth/usePurchasingRoles';
import { useMe } from '../api/procurementHub/me';
import { MAX_DELIVERY_LINES, MAX_NAME_BYTES, MAX_SKU_BYTES, truncateBytes } from '../features/receiving/limits';
import { clearDraft, isBlankLine, loadDraft, useDraftAutosave } from '../features/receiving/deliveryDraft';
import { ChosenOrders } from '../features/receiving/ChosenOrders';
import { DeliveryError } from '../features/receiving/DeliveryError';
import { OrderLines } from '../features/receiving/OrderLines';
import { orderRows, placeScan, withEntered, type OrderRow } from '../features/receiving/orderLines';
import { ScanImport } from '../features/receiving/ScanImport';
import { appendNote, keptLines, mergeLines, toDraftLines, type ScanItem } from '../features/receiving/scanImport';
import { paths } from '../paths';

function NewDelivery({ userId }: { userId: string }) {
  const { t } = useTranslation('receiving');
  const navigate = useNavigate();
  // The draft left from an earlier visit, read once; restored lines get keys r0, r1, … so new ones (l1, …) never clash.
  const [restored] = useState(() => loadDraft(userId, (i) => `r${i}`));
  const [showRestored, setShowRestored] = useState(restored !== null);
  const seq = useRef(1);
  const [receivedAt, setReceivedAt] = useState(() => restored?.receivedAt ?? todayLocal());
  const [source, setSource] = useState(restored?.source ?? '');
  const [note, setNote] = useState(restored?.note ?? '');
  const [lines, setLines] = useState<BoxLineDraft[]>(() => restored?.lines ?? [emptyLine('l0')]);
  const [orders, setOrders] = useState(() => restored?.orders ?? []);
  const [received, setReceived] = useState(() => restored?.received ?? []);
  const orderIds = orders.map((o) => o.id);
  const candidates = useOrderCandidates(orderIds);
  const rows = orderRows(orderIds, received, candidates.data);
  const [showErrors, setShowErrors] = useState(false);
  const draft = useMemo(() => ({ receivedAt, source, note, lines, orders, received }), [receivedAt, source, note, lines, orders, received]);
  const autosave = useDraftAutosave(userId, draft);
  // The draft is dropped on the mutation, not in mutate's callback, which does not run once the page is left
  // (a saved box must not come back as a draft); only the redirect depends on still being on the page.
  const create = useCreateDelivery(() => autosave.stop());

  // Functional updates: several lines may drop stale matches in the same render.
  const update = (i: number) => (l: BoxLineDraft) => setLines((prev) => prev.map((x, j) => (j === i ? l : x)));
  const add = () => setLines([...lines, emptyLine(`l${seq.current++}`)]);
  const discard = () => {
    clearDraft(userId);
    setReceivedAt(todayLocal());
    setSource('');
    setNote('');
    setLines([emptyLine(`l${seq.current++}`)]);
    setOrders([]);
    setReceived([]);
    setShowErrors(false);
    setShowRestored(false);
  };
  const importScan = (items: ScanItem[], noteLine: string) => {
    const { changed, rest } = placeScan(rows, lines, items);
    const added = toDraftLines(rest, () => `l${seq.current++}`);
    setReceived((prev) => withEntered(prev, changed));
    setLines((prev) => mergeLines(prev, added));
    setNote((prev) => appendNote(prev, noteLine));
  };
  const setQuantity = (row: OrderRow, good: string) =>
    setReceived((prev) => withEntered(prev, [{ ...row, good, fromScan: row.fromScan && good.trim() !== '' }]));
  const reportProblem = (row: OrderRow) => {
    const line = {
      ...emptyLine(`l${seq.current++}`), sku: row.sku, name: row.name, good: row.good.trim() || '0',
      chosen: row.capacity > 0 ? [{ vendorOrderLineId: row.vendorOrderLineId, capacity: row.capacity }] : [],
    };
    setLines((prev) => mergeLines(prev, [line]));
    setReceived((prev) => prev.filter((r) => r.vendorOrderLineId !== row.vendorOrderLineId));
  };

  // Order lines with nothing entered are not sent; beside entered ones, neither is an untouched box line.
  const arrived = rows.filter((r) => (parseCount(r.good) ?? 0) > 0);
  const typed = arrived.length > 0 ? lines.filter((l) => !isBlankLine(l)) : lines;
  const count = arrived.length + typed.length;
  const tooMany = count > MAX_DELIVERY_LINES;
  const invalid = tooMany || rows.some((r) => parseCount(r.good) === null) || typed.some((l) => Object.values(lineErrors(l)).some(Boolean));
  const allocations = allocateBox([
    ...rows.map((r) => ({ chosen: r.capacity > 0 ? [{ vendorOrderLineId: r.vendorOrderLineId, capacity: r.capacity }] : [], good: parseCount(r.good) ?? 0, problem: 0 })),
    ...lines.map((l) => ({ chosen: l.chosen, good: parseCount(l.good) ?? 0, problem: parseCount(l.problem) ?? 0 })),
  ]);
  const withMatches = (i: number) => {
    const matches = allocations[i]?.matches ?? [];
    return matches.length > 0 ? { matches } : {};
  };

  const save = () => {
    setShowErrors(true);
    if (invalid) return;
    create.mutate(
      {
        receivedAt: receivedAt || undefined,
        source: source.trim(),
        note: note.trim(),
        ...(orderIds.length > 0 ? { vendorOrderIds: orderIds } : {}),
        lines: [
          ...rows.flatMap((r, i) => {
            const good = parseCount(r.good) ?? 0;
            if (good === 0) return [];
            return [{
              sku: truncateBytes(r.sku.trim(), MAX_SKU_BYTES), name: truncateBytes(r.name.trim(), MAX_NAME_BYTES), goodQuantity: good, problemQuantity: 0,
              problemType: '' as const, problemNote: '', ...withMatches(i),
            }];
          }),
          ...lines.flatMap((l, i) => {
            if (!typed.includes(l)) return [];
            const good = parseCount(l.good) ?? 0;
            const problem = parseCount(l.problem) ?? 0;
            return [{
              sku: l.sku.trim(), name: l.name.trim(), goodQuantity: good, problemQuantity: problem,
              problemType: problem > 0 ? l.problemType : '' as const, problemNote: problem > 0 ? l.problemNote.trim() : '',
              ...withMatches(rows.length + i),
            }];
          }),
        ],
      },
      { onSuccess: (d) => void navigate(paths.delivery(d.id)) },
    );
  };

  return (
    <Stack gap="4">
      <TitleBar level={1} title={t('box.title')} description={t('box.intro')} end={<ScanImport note={note} lineCount={keptLines(lines).length + arrived.length} onImport={importScan} />} />
      {showRestored && (
        <Alert.Root status="info" size="sm" alignItems="center">
          <Alert.Indicator />
          <Alert.Content>
            <Alert.Title>{t('draft.restored')}</Alert.Title>
            <Alert.Description>{t('draft.restoredHelp')}</Alert.Description>
          </Alert.Content>
          <Button size="xs" variant="outline" onClick={discard}><LuTrash2 />{t('draft.discard')}</Button>
        </Alert.Root>
      )}
      <Card.Root size="sm">
        <Card.Body>
          <SimpleGrid columns={{ base: 1, md: 3 }} gap="3">
            <FormField label={t('box.receivedAt')}>
              <Input type="date" value={receivedAt} onChange={(e) => setReceivedAt(e.currentTarget.value)} />
            </FormField>
            <FormField label={t('box.source')} helperText={t('box.sourceHelp')}>
              <Input value={source} onChange={(e) => setSource(e.currentTarget.value)} />
            </FormField>
            <FormField label={t('box.note')}>
              <Input value={note} onChange={(e) => setNote(e.currentTarget.value)} />
            </FormField>
          </SimpleGrid>
        </Card.Body>
      </Card.Root>

      <Card.Root size="sm">
        <Card.Body>
          <Stack gap="3">
            <ChosenOrders value={orders} onChange={setOrders} />
            {orders.length > 0 && (
              <OrderLines
                rows={rows} allocations={allocations.slice(0, rows.length)} lines={lines} loading={candidates.isPending} error={candidates.error}
                onQuantity={setQuantity} onProblem={reportProblem}
              />
            )}
          </Stack>
        </Card.Body>
      </Card.Root>

      {lines.map((l, i) => (
        <BoxLineCard
          key={l.key} index={i} line={l} allocation={allocations[rows.length + i]!} showErrors={showErrors && typed.includes(l)} orderIds={orderIds} onChange={update(i)}
          onRemove={lines.length > 1 ? () => setLines(lines.filter((_, j) => j !== i)) : undefined}
        />
      ))}

      {tooMany && (
        <Alert.Root status="error" size="sm" role="alert">
          <Alert.Indicator />
          <Alert.Description>{t('box.tooManyLines', { count, max: MAX_DELIVERY_LINES })}</Alert.Description>
        </Alert.Root>
      )}
      <DeliveryError error={create.error} />
      <HStack justify="space-between" wrap="wrap" gap="2">
        <Button size="sm" variant="outline" onClick={add}><LuPlus />{t('box.addLine')}</Button>
        <Button size="sm" loading={create.isPending} onClick={save}><LuSave />{t('box.save')}</Button>
      </HStack>
    </Stack>
  );
}

/**
 * /deliveries/new: register one box line by line, phone first, matching on the spot or later. An unsent box is kept
 * as a draft in this browser for the signed-in user and restored when the page is opened again.
 * Purchasers and receivers only; system admins may look at receiving but not register boxes. */
export function DeliveryNewPage() {
  const { t } = useTranslation('receiving');
  const { canSeeReceiving } = usePurchasingRoles();
  const { me } = useMe();
  return (
    <RoleGuard allow={(a) => a.canReceive} description={t(canSeeReceiving ? 'access.readOnly' : 'access.denied')}>
      {me && <NewDelivery key={me.id} userId={me.id} />}
    </RoleGuard>
  );
}
