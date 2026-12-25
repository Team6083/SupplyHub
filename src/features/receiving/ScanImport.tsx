import { Alert, Box, Button, Checkbox, Dialog, HStack, Input, List, Skeleton, Stack, Text } from '@chakra-ui/react';
import { ApiError } from '@team6083/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LuArrowLeft, LuScanBarcode } from 'react-icons/lu';
import { useDeliveriesMentioning } from '../../api/procurementHub/deliveries';
import type { Job } from '../../api/scantally/generated/model';
import { useClosedJobs, useJobSummary } from '../../api/scantally/jobs';
import { useBackendAccess } from '../../auth/useAccess';
import { ErrorAlert } from '../../components/ErrorAlert';
import { RouteAnchor } from '../../components/RouteLinks';
import { AppDialog, DialogFooter } from '../../components/ui/dialog';
import { FormField } from '../../components/ui/field';
import { paths } from '../../paths';
import { shortDate } from '../dates';
import { deliveryLabel } from '../labels';
import { MAX_DELIVERY_LINES, MAX_SKU_BYTES } from './limits';
import { filterJobs, previewSummary, sortJobs, type ScanItem, type SkippedItem } from './scanImport';

interface Props {
  /** The form's note: a job named there is already in the form. */
  note: string;
  /** How many lines of the form stay when the chosen items are added. */
  lineCount: number;
  /** Adds the chosen items to the form, with the line that records where they came from. */
  onImport: (items: ScanItem[], noteLine: string) => void;
}

/**
 * "Fill from scan results" on a new delivery: pick a finished count, look over what it holds, add it to the form.
 * Absent when the user has no access to the scan results (or the deployment has none).
 */
export function ScanImport(props: Props) {
  const { t } = useTranslation('receiving');
  const access = useBackendAccess('scantally');
  const [open, setOpen] = useState(false);
  // Each opening starts over at the job list, also when the last one has not finished closing.
  const [opening, setOpening] = useState(0);
  if (access.status === 'pending' || access.status === 'denied') return null;
  return (
    <>
      <Button size="sm" variant="outline" onClick={() => { setOpening((n) => n + 1); setOpen(true); }}><LuScanBarcode />{t('scan.action')}</Button>
      <AppDialog open={open} onClose={() => setOpen(false)} title={t('scan.title')} size="lg">
        <Picker key={opening} {...props} onDone={() => setOpen(false)} />
      </AppDialog>
    </>
  );
}

/** A failed load, with a retry; a refused token gets its own text, as signing in again here would not help. */
function LoadFailure({ error, retry }: { error: unknown; retry: () => void }) {
  const { t } = useTranslation('receiving');
  const { t: common } = useTranslation();
  return (
    <Stack gap="2" alignItems="flex-start">
      {error instanceof ApiError && error.status === 401 ? (
        <Alert.Root status="error" role="alert">
          <Alert.Indicator />
          <Alert.Description>{t('scan.refused')}</Alert.Description>
        </Alert.Root>
      ) : (
        <ErrorAlert error={error} />
      )}
      <Button size="sm" variant="outline" onClick={retry}>{common('actions.retry')}</Button>
    </Stack>
  );
}

const Loading = () => (
  <Stack gap="2">
    <Skeleton h="10" />
    <Skeleton h="10" />
    <Skeleton h="10" />
  </Stack>
);

/** The dialog's content: the job list, then the picked job's preview. */
function Picker({ note, lineCount, onImport, onDone }: Props & { onDone: () => void }) {
  const [job, setJob] = useState<Job | null>(null);
  const [filter, setFilter] = useState('');
  return job ? (
    <Preview job={job} note={note} lineCount={lineCount} onBack={() => setJob(null)} onImport={(items, line) => { onImport(items, line); onDone(); }} />
  ) : (
    <JobList filter={filter} onFilter={setFilter} onPick={setJob} />
  );
}

function JobList({ filter, onFilter, onPick }: { filter: string; onFilter: (v: string) => void; onPick: (j: Job) => void }) {
  const { t } = useTranslation('receiving');
  const jobs = useClosedJobs();
  const all = jobs.data ? sortJobs(jobs.data) : [];
  const shown = filterJobs(all, filter);
  return (
    <>
      <Dialog.Body>
        <Stack gap="3">
          <Text textStyle="sm" color="fg.muted">{t('scan.help')}</Text>
          {jobs.isPending && <Loading />}
          {jobs.error && <LoadFailure error={jobs.error} retry={() => void jobs.refetch()} />}
          {jobs.data && all.length === 0 && <Text textStyle="sm">{t('scan.empty')}</Text>}
          {all.length > 0 && (
            <FormField label={t('scan.filter')}>
              <Input value={filter} autoComplete="off" onChange={(e) => onFilter(e.currentTarget.value)} />
            </FormField>
          )}
          {all.length > 0 && shown.length === 0 && <Text textStyle="sm" color="fg.muted">{t('scan.noMatch')}</Text>}
          {shown.map((j) => (
            <Button key={j.id} variant="outline" h="auto" py="2" justifyContent="flex-start" textAlign="start" whiteSpace="normal" onClick={() => onPick(j)}>
              <Stack gap="0" minW="0">
                <Text wordBreak="break-word">{j.name}</Text>
                <Text textStyle="xs" color="fg.muted">{t('scan.closed', { date: shortDate(j.closedAt) })}</Text>
              </Stack>
            </Button>
          ))}
        </Stack>
      </Dialog.Body>
      <DialogFooter />
    </>
  );
}

function ItemText({ item }: { item: ScanItem }) {
  const { t } = useTranslation('receiving');
  return (
    <HStack justify="space-between" gap="3" flex="1" minW="0" alignItems="flex-start">
      <Box minW="0">
        <Text textStyle="sm" wordBreak="break-all">{item.name || item.sku}</Text>
        {item.name && item.sku && <Text textStyle="xs" color="fg.muted" wordBreak="break-all">{item.sku}</Text>}
      </Box>
      <Text textStyle="sm" flexShrink="0">{t('scan.quantity', { count: item.quantity })}</Text>
    </HStack>
  );
}

/** One group of the preview, every item with its own checkbox. */
function ItemList({ title, help, items, excluded, onToggle }: { title: string; help?: string; items: ScanItem[]; excluded: ReadonlySet<string>; onToggle: (key: string, on: boolean) => void }) {
  return (
    <Stack as="section" gap="2" aria-label={title}>
      <Text textStyle="sm" fontWeight="medium">{title}</Text>
      {help && <Text textStyle="sm" color="fg.muted">{help}</Text>}
      {items.map((i) => (
        <Checkbox.Root key={i.key} size="sm" alignItems="flex-start" checked={!excluded.has(i.key)} onCheckedChange={(e) => onToggle(i.key, !!e.checked)}>
          <Checkbox.HiddenInput />
          <Checkbox.Control mt="0.5" />
          <Checkbox.Label flex="1" minW="0"><ItemText item={i} /></Checkbox.Label>
        </Checkbox.Root>
      ))}
    </Stack>
  );
}

/** What is not imported, one warning per reason. */
function Skipped({ items }: { items: SkippedItem[] }) {
  const { t } = useTranslation('receiving');
  const reasons = [
    { reason: 'quantity', text: t('scan.skipped') },
    { reason: 'skuTooLong', text: t('scan.skippedSku', { max: MAX_SKU_BYTES }) },
    { reason: 'noSplit', text: t('scan.skippedSplit') },
  ] as const;
  return reasons.map(({ reason, text }) => {
    const listed = items.filter((s) => s.reason === reason);
    if (listed.length === 0) return null;
    return (
      <Alert.Root key={reason} status="warning" size="sm">
        <Alert.Indicator />
        <Alert.Content>
          <Alert.Description>{text}</Alert.Description>
          <List.Root textStyle="sm" ps="4">
            {listed.map((s) => (
              <List.Item key={s.key} wordBreak="break-all">{reason === 'quantity' ? t('scan.skippedLine', { label: s.label, quantity: s.quantity }) : s.label}</List.Item>
            ))}
          </List.Root>
        </Alert.Content>
      </Alert.Root>
    );
  });
}

function Preview({ job, note, lineCount, onBack, onImport }: { job: Job; note: string; lineCount: number; onBack: () => void; onImport: Props['onImport'] }) {
  const { t } = useTranslation('receiving');
  const summary = useJobSummary(job.id);
  const earlier = useDeliveriesMentioning(job.id);
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(new Set());
  // Only a frozen (closed) result is used, and not one left in the cache while it is asked again or after that failed.
  const fresh = summary.isFetching || summary.isError ? undefined : summary.data;
  const preview = fresh?.frozen ? previewSummary(fresh.lines) : null;
  const items = preview ? [...preview.matched, ...preview.unresolved] : [];
  const chosen = items.filter((i) => !excluded.has(i.key));
  const total = lineCount + chosen.length;
  const tooMany = chosen.length > 0 && total > MAX_DELIVERY_LINES;
  const toggle = (key: string, on: boolean) => {
    const next = new Set(excluded);
    if (on) next.delete(key);
    else next.add(key);
    setExcluded(next);
  };

  return (
    <>
      <Dialog.Body>
        <Stack gap="3">
          <Button size="sm" variant="ghost" alignSelf="flex-start" onClick={onBack}><LuArrowLeft />{t('scan.back')}</Button>
          <Box>
            <Text fontWeight="medium" wordBreak="break-word">{job.name}</Text>
            <Text textStyle="xs" color="fg.muted">{t('scan.closed', { date: shortDate(job.closedAt) })}</Text>
          </Box>

          {note.includes(job.id) && (
            <Alert.Root status="warning" size="sm">
              <Alert.Indicator />
              <Alert.Description>{t('scan.inForm')}</Alert.Description>
            </Alert.Root>
          )}
          {!!earlier.data?.length && (
            <Alert.Root status="warning" size="sm">
              <Alert.Indicator />
              <Alert.Content>
                <Alert.Description>{t('scan.imported')}</Alert.Description>
                <HStack gap="2" wrap="wrap">
                  {earlier.data.map((d) => <RouteAnchor key={d.id} to={paths.delivery(d.id)}>{deliveryLabel(d.number)}</RouteAnchor>)}
                </HStack>
              </Alert.Content>
            </Alert.Root>
          )}
          {earlier.error && <Text textStyle="sm" color="fg.muted">{t('scan.duplicateUnknown')}</Text>}

          {summary.isFetching && <Loading />}
          {!summary.isFetching && summary.error && <LoadFailure error={summary.error} retry={() => void summary.refetch()} />}
          {fresh && !fresh.frozen && <Text textStyle="sm">{t('scan.reopened')}</Text>}
          {preview && preview.matched.length + preview.unresolved.length === 0 && <Text textStyle="sm">{t('scan.nothing')}</Text>}

          {items.length > 0 && (
            <HStack gap="2">
              <Button size="sm" variant="outline" onClick={() => setExcluded(new Set())}>{t('scan.selectAll')}</Button>
              <Button size="sm" variant="outline" onClick={() => setExcluded(new Set(items.map((i) => i.key)))}>{t('scan.selectNone')}</Button>
            </HStack>
          )}
          {!!preview?.matched.length && <ItemList title={t('scan.matched')} items={preview.matched} excluded={excluded} onToggle={toggle} />}
          {!!preview?.unresolved.length && (
            <ItemList title={t('scan.unresolved')} help={t('scan.unresolvedHelp')} items={preview.unresolved} excluded={excluded} onToggle={toggle} />
          )}
          {preview && <Skipped items={preview.skipped} />}
        </Stack>
      </Dialog.Body>
      {/* Outside the scrolling body, so it is seen while choosing. */}
      {tooMany && (
        <Alert.Root status="warning" size="sm" role="alert" px="6">
          <Alert.Indicator />
          <Alert.Description>{t('scan.tooMany', { count: total, max: MAX_DELIVERY_LINES })}</Alert.Description>
        </Alert.Root>
      )}
      <DialogFooter>
        {/* Waits for the duplicate check too, so its warning is seen before the lines are added. */}
        <Button size="sm" disabled={chosen.length === 0 || tooMany || earlier.isFetching} onClick={() => onImport(chosen, t('scan.note', { name: job.name, id: job.id }))}>
          {t('scan.apply')}
        </Button>
      </DialogFooter>
    </>
  );
}
