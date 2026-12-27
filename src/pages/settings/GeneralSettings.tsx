import { Alert, Button, Card, chakra, Fieldset, HStack, Input, SimpleGrid, Stack, Switch, Text, Textarea } from '@chakra-ui/react';
import { zodResolver } from '@hookform/resolvers/zod';
import { toaster, TitleBar } from '@team6083/ui';
import { useId, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { SUPPORTED_LANGUAGES } from '../../i18n/detect';
import { useReloadTeam, useTeamMutation } from '../../api/procurementHub/teams';
import { teamKey } from '../../api/procurementHub/recordKeys';
import { useLoadLatest, useUnlockOnLeave } from '../../api/useLoadLatest';
import { isVersionConflict, useConflictLocked } from '../../api/versioned';
import type { PatchTeamRequest, Team } from '../../api/procurementHub/types';
import { usePurchasingRoles } from '../../auth/usePurchasingRoles';
import { ErrorAlert } from '../../components/ErrorAlert';
import { Forbidden } from '../../components/PageStates';
import { ReasonModal } from '../../components/ReasonModal';
import { FormField } from '../../components/ui/field';
import { useFieldError } from '../../components/ui/form';
import { SelectField } from '../../components/ui/select';
import { useTeamCtx } from '../../features/teams/TeamContext';
import { diffGeneral, toForm } from '../../features/teams/general';
import { PRIORITIES } from '../../features/teams/priority';
import { generalSchema } from '../../features/teams/schemas';

/**
 * Name, description, visibility, locale, and the priorities in use with their labels. The form works from the team as
 * it was when the page opened; after a version conflict it keeps the input until Load latest replaces it.
 */
function GeneralSettingsForm({ team }: { team: Team }) {
  const { t } = useTranslation('teams');
  // The data the form was filled from: what is compared, and whose version is sent.
  const [base, setBase] = useState(team);
  const form = useForm({ resolver: zodResolver(generalSchema), defaultValues: toForm(team) });
  const save = useTeamMutation<PatchTeamRequest>(team.id, (api, body, headers) => api.patch<Team>(`/teams/${team.id}`, body, { headers }));
  const reload = useReloadTeam(team.id);
  const { locked, loading, loadLatest } = useLoadLatest(
    teamKey(team.id),
    reload,
    (latest) => {
      setBase(latest);
      form.reset(toForm(latest));
    },
    save.reset,
  );
  useUnlockOnLeave(teamKey(team.id));
  const fieldError = useFieldError();
  const labelsId = useId();
  const err = form.formState.errors;
  const submit = form.handleSubmit((v) => {
    const body = diffGeneral(base, v);
    if (Object.keys(body).length === 0) return;
    save.mutate({ ...body, version: base.version }, {
      onSuccess: (saved) => {
        setBase(saved);
        form.reset(toForm(saved));
        toaster.success({ title: t('common:actions.saved') });
      },
    });
  });
  // From the form's current value, not the rendered one: the switch reports a change after the click, so two quick ones could overwrite each other.
  const setPriorityUsed = (level: number, used: boolean) => {
    const others = form.getValues('enabledPriorities').filter((p) => p !== level);
    form.setValue('enabledPriorities', used ? [...others, level].sort() : others, { shouldDirty: true, shouldValidate: form.formState.isSubmitted });
  };
  return (
    <Card.Root size="sm">
      <Card.Body>
        <form onSubmit={submit} noValidate>
          <Fieldset.Root disabled={team.archived}>
            <Stack gap="3">
              <FormField label={t('general.name')} required errorText={fieldError(err.name)}>
                <Input {...form.register('name')} />
              </FormField>
              <FormField label={t('general.description')}>
                <Textarea autoresize rows={2} {...form.register('description')} />
              </FormField>
              <SimpleGrid columns={{ base: 1, sm: 2 }} gap="3">
                <Controller control={form.control} name="visibility" render={({ field }) => (
                  <SelectField
                    label={t('general.visibility')} name={field.name} value={field.value} onChange={(v) => v && field.onChange(v)} onBlur={field.onBlur}
                    options={(['public', 'members'] as const).map((v) => ({ value: v, label: t(`team.visibility.${v}`) }))}
                  />
                )} />
                <Controller control={form.control} name="locale" render={({ field }) => (
                  <SelectField
                    label={t('general.locale')} helperText={t('general.localeHelp')} name={field.name} value={field.value} onChange={(v) => v && field.onChange(v)} onBlur={field.onBlur}
                    options={SUPPORTED_LANGUAGES.map((l) => ({ value: l, label: t(`common:language.${l}`) }))}
                  />
                )} />
              </SimpleGrid>
              <TitleBar level={4} title={t('general.priorityLabels')} description={t('general.priorityHelp')} pt="2" />
              <SimpleGrid columns={{ base: 1, sm: 2 }} gap="3">
                {PRIORITIES.map((k) => (
                  <Stack key={k} gap="1.5">
                    {/* Not FormField's label: a switch inside the field would take its ids. */}
                    <HStack gap="2">
                      <chakra.label htmlFor={`${labelsId}-${k}`} textStyle="sm" fontWeight="medium" userSelect="none" opacity={team.archived ? 0.5 : undefined}>
                        {t('priority.level', { n: k })}
                      </chakra.label>
                      <Controller control={form.control} name="enabledPriorities" render={({ field }) => (
                        <Switch.Root
                          size="sm" disabled={team.archived} checked={field.value.includes(Number(k))}
                          onCheckedChange={(e) => setPriorityUsed(Number(k), e.checked)}
                        >
                          <Switch.HiddenInput onBlur={field.onBlur} />
                          <Switch.Control />
                          <Switch.Label srOnly>{t('priority.use', { n: k })}</Switch.Label>
                        </Switch.Root>
                      )} />
                    </HStack>
                    <FormField errorText={fieldError(err.priority?.[k])}>
                      <Input id={`${labelsId}-${k}`} placeholder={t(`priority.default.${k}`)} {...form.register(`priority.${k}`)} />
                    </FormField>
                  </Stack>
                ))}
              </SimpleGrid>
              {err.enabledPriorities && <Text role="alert" textStyle="sm" color="fg.error">{t('validation.priorities')}</Text>}
            </Stack>
          </Fieldset.Root>
          {/* Outside the fieldset, so Load latest works on an archived team too. */}
          <Stack gap="3" mt="3">
            <ErrorAlert error={save.error} locked={locked} onLoadLatest={() => void loadLatest()} loadingLatest={loading} />
            <HStack justify="flex-end">
              <Button size="sm" type="submit" loading={save.isPending} disabled={team.archived || locked}>{t('common:actions.save')}</Button>
            </HStack>
          </Stack>
        </form>
      </Card.Body>
    </Card.Root>
  );
}

/** Archiving (system admins only); archived teams are read-only. */
function ArchiveControl({ team }: { team: Team }) {
  const { t } = useTranslation('teams');
  const [confirming, setConfirming] = useState(false);
  const toggle = useTeamMutation<{ archived: boolean }>(team.id, (api, body, headers) => api.patch<Team>(`/teams/${team.id}`, body, { headers }));
  // A conflict here locks the team; Load latest is on the form above, which it also brings up to date.
  const locked = useConflictLocked(teamKey(team.id));
  const set = (archived: boolean, onSuccess?: () => void) => toggle.mutate({ archived, version: team.version }, { onSuccess });
  return (
    <Stack gap="2">
      <TitleBar level={2} title={t('general.archive.title')} />
      <Card.Root size="sm">
        <Card.Body gap="3">
          <Text color="fg.muted">{t('general.archive.help')}</Text>
          <ErrorAlert error={confirming || isVersionConflict(toggle.error) ? null : toggle.error} />
          <HStack>
            <Button
              size="sm" variant="outline" colorPalette={team.archived ? undefined : 'red'} loading={toggle.isPending && !confirming} disabled={locked}
              onClick={() => { toggle.reset(); if (team.archived) set(false); else setConfirming(true); }}
            >
              {team.archived ? t('general.archive.unarchive') : t('general.archive.archive')}
            </Button>
          </HStack>
        </Card.Body>
      </Card.Root>
      <ReasonModal
        open={confirming} danger title={t('general.archive.confirmTitle')} body={t('general.archive.confirmBody')}
        confirmLabel={t('general.archive.archive')} loading={toggle.isPending} error={toggle.error} onClose={() => setConfirming(false)}
        locked={locked}
        onConfirm={() => set(true, () => setConfirming(false))}
      />
    </Stack>
  );
}

/** /teams/:slug/settings: the team's general settings (team admins). */
export function GeneralSettings() {
  const { t } = useTranslation('teams');
  const { full, canAdmin } = useTeamCtx();
  const { isSystemAdmin } = usePurchasingRoles();
  if (!full || !canAdmin) return <Forbidden />;
  return (
    <Stack gap="6">
      {full.archived && (
        <Alert.Root status="warning">
          <Alert.Indicator />
          <Alert.Description>{t('settings.archivedNotice')}</Alert.Description>
        </Alert.Root>
      )}
      <GeneralSettingsForm team={full} />
      {isSystemAdmin && <ArchiveControl team={full} />}
    </Stack>
  );
}
