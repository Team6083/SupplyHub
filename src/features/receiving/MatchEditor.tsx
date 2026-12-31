import { Alert, Button, Dialog, HStack, Input, Separator, Skeleton, Stack, Text, Textarea } from '@chakra-ui/react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useReloadDelivery, useSetMatches, useSuggestions } from '../../api/procurementHub/deliveries';
import { deliveryKey } from '../../api/procurementHub/recordKeys';
import { useLoadLatest, useUnlockOnLeave } from '../../api/useLoadLatest';
import type { Candidate, Delivery, DeliveryLine, MatchRequest } from '../../api/procurementHub/types';
import { ErrorAlert } from '../../components/ErrorAlert';
import { AppDialog, DialogFooter } from '../../components/ui/dialog';
import { FormField } from '../../components/ui/field';
import { BlockerList } from '../../components/Blockers';
import { parseCount } from './allocate';
import { CandidateLabel } from './CandidateLabel';

interface Row {
  vendorOrderLineId: string;
  candidate?: Candidate;
  vendorOrderNumber: number;
  lineNo: number;
  name: string;
  unitsPerPack: number;
  /** Units this row can hold: what the line still lacks plus what this delivery line already gave it. */
  max: number;
}

/** Existing matches and the server's candidates as one list; the start values are the current matches plus the suggested split. */
function buildRows(line: DeliveryLine, candidates: Candidate[]): { rows: Row[]; start: Record<string, { good: string; problem: string }> } {
  const rows: Row[] = [];
  const start: Record<string, { good: string; problem: string }> = {};
  for (const m of line.matches) {
    const c = candidates.find((x) => x.vendorOrderLineId === m.vendorOrderLineId);
    rows.push({ vendorOrderLineId: m.vendorOrderLineId, candidate: c, vendorOrderNumber: m.vendorOrderNumber, lineNo: m.lineNo, name: m.lineName, unitsPerPack: m.unitsPerPack, max: m.goodQuantity + m.problemQuantity + (c?.capacity ?? 0) });
    start[m.vendorOrderLineId] = { good: String(m.goodQuantity + (c?.suggestedGoodQuantity ?? 0)), problem: String(m.problemQuantity + (c?.suggestedProblemQuantity ?? 0)) };
  }
  for (const c of candidates) {
    if (start[c.vendorOrderLineId]) continue;
    rows.push({ vendorOrderLineId: c.vendorOrderLineId, candidate: c, vendorOrderNumber: c.vendorOrderNumber, lineNo: c.lineNo, name: c.name, unitsPerPack: c.unitsPerPack, max: c.capacity });
    start[c.vendorOrderLineId] = { good: String(c.suggestedGoodQuantity), problem: String(c.suggestedProblemQuantity) };
  }
  return { rows, start };
}

interface FormProps {
  line: DeliveryLine;
  candidates: Candidate[];
  restReason: string;
  onRestReason: (v: string) => void;
  saving: boolean;
  error: unknown;
  locked: boolean;
  loadingLatest: boolean;
  onLoadLatest: () => void;
  onSave: (matches: MatchRequest[], markRest?: string) => void;
}

/** The inputs, seeded once from the line it is given: Load latest mounts it again. */
function Form({ line, candidates, restReason, onRestReason, saving, error, locked, loadingLatest, onLoadLatest, onSave }: FormProps) {
  const { t } = useTranslation('receiving');
  const [{ rows, start }] = useState(() => buildRows(line, candidates));
  const [values, setValues] = useState(start);

  const parsed = rows.map((r) => ({ r, good: parseCount(values[r.vendorOrderLineId]?.good ?? ''), problem: parseCount(values[r.vendorOrderLineId]?.problem ?? '') }));
  const badCount = parsed.some((p) => p.good === null || p.problem === null);
  const sumGood = parsed.reduce((s, p) => s + (p.good ?? 0), 0);
  const sumProblem = parsed.reduce((s, p) => s + (p.problem ?? 0), 0);
  const tooMany = sumGood > line.goodQuantity || sumProblem > line.problemQuantity;
  // Over-delivery: a line takes at most what it lacks; the rest stays pending instead of failing.
  const matches: MatchRequest[] = [];
  let over = false;
  for (const { r, good, problem } of parsed) {
    const g = Math.min(good ?? 0, r.max);
    const p = Math.min(problem ?? 0, r.max - g);
    if ((good ?? 0) + (problem ?? 0) > r.max) over = true;
    if (g + p > 0) matches.push({ vendorOrderLineId: r.vendorOrderLineId, goodQuantity: g, problemQuantity: p });
  }
  const set = (id: string, k: 'good' | 'problem', v: string) => setValues({ ...values, [id]: { ...(values[id] ?? { good: '', problem: '' }), [k]: v } });

  return (
    <>
      <Dialog.Body>
        <Stack gap="4">
          <Text>{t('match.help', { good: line.goodQuantity, problem: line.problemQuantity })}</Text>
          {rows.length === 0 && <Text color="fg.muted">{t('candidates.none')}</Text>}
          {parsed.map(({ r, good, problem }, i) => {
            const v = values[r.vendorOrderLineId] ?? { good: '', problem: '' };
            const extra = (good ?? 0) + (problem ?? 0) - r.max;
            return (
              <Stack key={r.vendorOrderLineId} gap="2">
                {i > 0 && <Separator />}
                <CandidateLabel
                  vendorOrderNumber={r.vendorOrderNumber} vendorName={r.candidate?.vendorName} lineNo={r.lineNo} name={r.name} sku={r.candidate?.sku} unitsPerPack={r.unitsPerPack}
                  capacity={r.max} matchedBy={r.candidate?.matchedBy}
                />
                <HStack gap="3" align="flex-start">
                  <FormField label={t('match.good')} errorText={good === null ? t('box.countInvalid') : undefined} flex="1">
                    <Input value={v.good} inputMode="numeric" aria-label={t('match.goodFor', { n: r.lineNo, order: r.vendorOrderNumber })} onChange={(e) => set(r.vendorOrderLineId, 'good', e.currentTarget.value)} />
                  </FormField>
                  <FormField label={t('match.problem')} errorText={problem === null ? t('box.countInvalid') : undefined} flex="1" disabled={line.problemQuantity === 0}>
                    <Input value={v.problem} inputMode="numeric" aria-label={t('match.problemFor', { n: r.lineNo, order: r.vendorOrderNumber })} onChange={(e) => set(r.vendorOrderLineId, 'problem', e.currentTarget.value)} />
                  </FormField>
                </HStack>
                {extra > 0 && (
                  <Alert.Root status="warning" size="sm">
                    <Alert.Indicator />
                    <Alert.Description>{t('match.overHint', { short: r.max, extra })}</Alert.Description>
                  </Alert.Root>
                )}
              </Stack>
            );
          })}
          <Text color={tooMany ? 'fg.error' : 'fg.muted'}>
            {t('match.totals', { good: sumGood, goodOf: line.goodQuantity, problem: sumProblem, problemOf: line.problemQuantity })}
          </Text>
          {tooMany && <Text color="fg.error">{t('match.tooMany')}</Text>}
          {over && (
            <FormField label={t('match.restReason')} helperText={t('match.restHelp')}>
              <Textarea value={restReason} rows={2} autoresize onChange={(e) => onRestReason(e.currentTarget.value)} />
            </FormField>
          )}
          <BlockerList error={error} />
          <ErrorAlert error={error} locked={locked} onLoadLatest={onLoadLatest} loadingLatest={loadingLatest} />
        </Stack>
      </Dialog.Body>
      <DialogFooter>
        {over && (
          <Button size="sm" variant="outline" loading={saving} disabled={locked || badCount || tooMany || !restReason.trim()} onClick={() => onSave(matches, restReason.trim())}>
            {t('match.saveAndMarkRest')}
          </Button>
        )}
        <Button size="sm" loading={saving} disabled={locked || badCount || tooMany} onClick={() => onSave(matches)}>{t('match.save')}</Button>
      </DialogFooter>
    </>
  );
}

interface Target {
  /** The delivery as it was when the editor was opened. */
  delivery: Delivery;
  lineId: string;
}

/**
 * Holds what the form was filled from (the delivery and the candidates), whose version is sent. After a version
 * conflict the input stays until Load latest replaces both.
 */
function Editor({ delivery, lineId, candidates, refetchCandidates, onClose }: Target & {
  candidates: Candidate[];
  refetchCandidates: () => Promise<{ data?: Candidate[]; isError: boolean }>;
  onClose: () => void;
}) {
  const { t } = useTranslation('receiving');
  const [base, setBase] = useState({ delivery, candidates, load: 0 });
  const [restReason, setRestReason] = useState(() => t('match.overReason'));
  const save = useSetMatches(delivery.id);
  const reload = useReloadDelivery(delivery.id);
  const { locked, loading, loadLatest } = useLoadLatest(
    deliveryKey(delivery.id),
    async () => {
      const [latest, suggested] = await Promise.all([reload(), refetchCandidates()]);
      return latest && suggested.data && !suggested.isError ? { delivery: latest, candidates: suggested.data } : undefined;
    },
    (latest) => setBase((b) => ({ ...latest, load: b.load + 1 })),
    save.reset,
  );
  // Closing the dialog releases a conflict lock.
  useUnlockOnLeave(deliveryKey(delivery.id));
  const line = base.delivery.lines.find((l) => l.id === lineId);
  if (!line) return null;
  return (
    <Form
      key={base.load} line={line} candidates={base.candidates} restReason={restReason} onRestReason={setRestReason}
      saving={save.isPending} error={save.error} locked={locked} loadingLatest={loading} onLoadLatest={() => void loadLatest()}
      onSave={(matches, markRest) => save.mutate({ lineId, matches, markRest, version: base.delivery.version }, { onSuccess: onClose })}
    />
  );
}

function Loader({ delivery, lineId, onClose }: Target & { onClose: () => void }) {
  const suggestions = useSuggestions(lineId);
  if (suggestions.isPending) return <Dialog.Body><Skeleton h="24" rounded="l2" /></Dialog.Body>;
  // A failed refetch keeps the editor (and the input) over the candidates it has.
  if (!suggestions.data) return <Dialog.Body><ErrorAlert error={suggestions.error} /></Dialog.Body>;
  return <Editor delivery={delivery} lineId={lineId} candidates={suggestions.data} refetchCandidates={suggestions.refetch} onClose={onClose} />;
}

/** The matches of one delivery line, opened on the system's suggested split and saved all or nothing. */
export function MatchEditor({ target, onClose }: { target: Target | null; onClose: () => void }) {
  const { t } = useTranslation('receiving');
  const line = target?.delivery.lines.find((l) => l.id === target.lineId);
  return (
    <AppDialog open={!!target} onClose={onClose} size="lg" title={line ? t('match.title', { n: line.lineNo, name: line.name || line.sku }) : ''}>
      {target && <Loader delivery={target.delivery} lineId={target.lineId} onClose={onClose} />}
    </AppDialog>
  );
}
