import { ApiError, StatusPage } from '@team6083/ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { LuSearchX } from 'react-icons/lu';
import { isNoAccess } from '../auth/useAccess';
import { ErrorAlert } from '../components/ErrorAlert';
import { RouteButton } from '../components/RouteLinks';

const HomeLink = () => {
  const { t } = useTranslation();
  return <RouteButton size="sm" to="/" variant="outline">{t('notFound.home')}</RouteButton>;
};

/** A page or record that does not exist, or that the user may not know exists (the API answers 404 for both). */
export function NotFound() {
  const { t } = useTranslation();
  return <StatusPage icon={<LuSearchX />} title={t('pages.notFound')} description={t('notFound.body')} actions={<HomeLink />} />;
}

export const isNotFound = (err: unknown) => err instanceof ApiError && err.status === 404;

/**
 * Whether a failed refetch takes the place of a page that already has its primary data: the record is gone, or the
 * user may no longer see it. Any other failure keeps the page (and what is typed in it), with the error above.
 */
export const replacesPage = (err: unknown) => isNotFound(err) || isNoAccess(err);

/**
 * A page's primary data failed to load: NotFound for a 404, `noAccess` (that data's own "no access" page) when its
 * backend denies the user, otherwise the error.
 */
export function LoadError({ error, noAccess }: { error: unknown; noAccess: ReactNode }) {
  if (isNotFound(error)) return <NotFound />;
  if (isNoAccess(error)) return <>{noAccess}</>;
  return <ErrorAlert error={error} />;
}
