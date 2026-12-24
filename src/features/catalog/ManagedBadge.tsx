import { Badge } from '@chakra-ui/react';
import { useTranslation } from 'react-i18next';
import { LuExternalLink, LuFolderGit2 } from 'react-icons/lu';
import type { ManagedBy } from '../../api/partbook/generated/model';
import { sourceFileUrl } from '../../lib/sourceFileUrl';
import { useExternalSource } from './reference';

/** `managedBy` is undefined on records of the older API: those are managed here. */
type Managed = { managedBy?: ManagedBy | null };

/** Whether an external source manages the record, which then cannot be changed here. */
export const isManaged = (record: Managed): boolean => !!record.managedBy;

/**
 * The mark of a managed record (nothing for any other). With `link` it opens the record's file when the source has a
 * URL; while that is unknown, or cannot be asked, it is the plain mark.
 */
export function ManagedBadge({ record, link = false }: { record: Managed; link?: boolean }) {
  const { t } = useTranslation();
  const managedBy = record.managedBy;
  const source = useExternalSource(link ? managedBy?.source : undefined);
  if (!managedBy) return null;
  const href = link ? sourceFileUrl(source.data?.url, managedBy.path) : undefined;
  const content = <><LuFolderGit2 />{t('managedInGit')}</>;
  if (!href) return <Badge title={managedBy.path}>{content}</Badge>;
  return (
    <Badge asChild>
      <a href={href} target="_blank" rel="noopener noreferrer" title={managedBy.path}>{content}<LuExternalLink /></a>
    </Badge>
  );
}
