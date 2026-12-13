import { Alert, Button, List } from '@chakra-ui/react';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@team6083/ui';
import { errorMessage, fieldIssues, fieldIssueText, type FieldIssue } from '../api/errors';
import { isVersionConflict } from '../api/versioned';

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
}

/** Localized error box. For invalid_request the field errors that have no form field are listed too. */
export function ErrorAlert({ error, onLoadLatest, loadingLatest, issues }: Props) {
  const { t } = useTranslation();
  if (!error) return null;
  const invalid = error instanceof ApiError && error.code === 'invalid_request';
  const listed = invalid ? (issues ?? fieldIssues(error)) : [];
  const conflict = isVersionConflict(error);
  return (
    <Alert.Root status="error" role="alert">
      <Alert.Indicator />
      <Alert.Content>
        <Alert.Description>{errorMessage(t, error)}</Alert.Description>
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
        <Button size="xs" variant="outline" alignSelf="center" loading={loadingLatest} onClick={onLoadLatest}>
          {t('actions.loadLatest')}
        </Button>
      )}
    </Alert.Root>
  );
}
