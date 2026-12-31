import { useSearchParams } from 'react-router';
import { PageSkeleton } from '../components/PageStates';
import { NoCatalogAccess } from '../features/catalog/NoCatalogAccess';
import { RequireMaintainer } from '../features/catalog/RequireMaintainer';
import { usePartLookup } from '../features/catalog/reference';
import { paths } from '../paths';
import { LoadError, replacesPage } from './NotFound';
import { PartsPage } from './PartsPage';

/**
 * /parts/new (`?variantOf=<id>` for a variant of a template part): the parts list with the create dialog open, for
 * maintainers. Closing the dialog goes to /parts.
 */
export function PartNewPage() {
  const [search] = useSearchParams();
  const variantOf = search.get('variantOf') ?? '';
  const template = usePartLookup(variantOf || undefined);
  if (variantOf && template.isPending) return <PageSkeleton />;
  if (variantOf && (!template.data || replacesPage(template.error))) return <LoadError error={template.error} noAccess={<NoCatalogAccess />} />;
  return (
    <RequireMaintainer backTo={paths.parts}>
      <PartsPage creating templatePart={template.data ?? null} templateError={template.error} />
    </RequireMaintainer>
  );
}
