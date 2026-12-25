import { Alert, Button, List } from '@chakra-ui/react';
import { useTranslation } from 'react-i18next';
import { ApiError, useApiErrorMessage } from '@team6083/ui';
import { errorMessage, fieldIssues, fieldIssueText, staleItemIdsOf, type FieldIssue } from '../api/errors';
import { ConflictLockedError, isVersionConflict } from '../api/versioned';

interface Props {
  error: unknown;
  /**
   * For a form that keeps the user's input through a version conflict: the alert says the record was changed by
   * someone else and offers this action to replace the input with the latest data (it is up to the caller to refetch).
   */
  onLoadLatest?: () => void;
  /** The latest data is being fetched: the button waits. */
  loadingLatest?: boolean;
  /**
   * The field errors that belong in this alert. A form that puts field errors on their fields passes the rest here;
   * without it an invalid_request lists all of them.
   */
  issues?: FieldIssue[];
  /**
   * The record is locked by an unresolved conflict (saving is off until Load latest). The alert then shows the
   * conflict whatever this form's own error is, so Load latest is always there while the lock is.
   */
  locked?: boolean;
  /** Replaces the generic invalid_request text, which points at highlighted fields, where there is no form to highlight. */
  invalidText?: string | null;
  /** The items of a review request, to name the stale ones when the server answers 412 with `details.items`. */
  items?: { id: string; seqNo: number; name: string }[];
  /** Replaces the text above the stale items, which speaks of review decisions. */
  staleText?: string;
}

/** Localized error box. For invalid_request the field errors that have no form field are listed too. */
export function ErrorAlert({ error: own, onLoadLatest, loadingLatest, issues, locked, invalidText, items, staleText }: Props) {
  const { t } = useTranslation();
  const standard = useApiErrorMessage();
  const error = locked && !isVersionConflict(own) ? new ConflictLockedError() : own;
  if (!error) return null;
  const invalid = error instanceof ApiError && error.code === 'invalid_request';
  const listed = invalid ? (issues ?? fieldIssues(error)) : [];
  const conflict = isVersionConflict(error);
  // The stale items are those of this form's own error, also once the lock stands in for it.
  const stale = staleItemIdsOf(own);
  return (
    <Alert.Root status="error" role="alert">
      <Alert.Indicator />
      <Alert.Content>
        <Alert.Description>{invalid && invalidText ? invalidText : errorMessage(t, error, standard)}</Alert.Description>
        {stale.length > 0 && (
          <>
            <Alert.Description>{staleText ?? t('errors:staleItems')}</Alert.Description>
            <List.Root textStyle="sm" mt="1" ps="4">
              {stale.map((id) => {
                const it = items?.find((i) => i.id === id);
                return <List.Item key={id}>{it ? `#${it.seqNo} ${it.name}` : id}</List.Item>;
              })}
            </List.Root>
          </>
        )}
        {listed.length > 0 && (
          <List.Root textStyle="sm" mt="1" ps="4">
            {listed.map((issue, i) => (
              <List.Item key={`${issue.field}-${i}`}>
                {issue.field}: {fieldIssueText(t, issue)}
              </List.Item>
            ))}
          </List.Root>
        )}
      </Alert.Content>
      {conflict && onLoadLatest && (
        <Button size="sm" variant="outline" alignSelf="center" loading={loadingLatest} onClick={onLoadLatest}>
          {t('actions.loadLatest')}
        </Button>
      )}
    </Alert.Root>
  );
}
