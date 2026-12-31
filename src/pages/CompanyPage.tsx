import { Stack } from '@chakra-ui/react';
import { useParams } from 'react-router';
import { useGetCompany } from '../api/partbook/generated/endpoints';
import { latestOf } from '../api/useLoadLatest';
import { BackendSection } from '../auth/BackendSection';
import { ErrorAlert } from '../components/ErrorAlert';
import { PageSkeleton } from '../components/PageStates';
import { NoCatalogAccess } from '../features/catalog/NoCatalogAccess';
import { CompanyManufacturerParts, CompanySupplierParts } from '../features/companies/CompanyPartSections';
import { CompanyPurchasing } from '../features/companies/CompanyPurchasing';
import { CompanySummary } from '../features/companies/CompanySummary';
import { LoadError, replacesPage } from './NotFound';

/**
 * One company (/companies/:id). The company itself is the page's primary data (denied: the whole page says so); what
 * the backends know about it is a section below, each hidden when its backend denies the user.
 */
export function CompanyPage() {
  const { id = '' } = useParams();
  const q = useGetCompany(id, { query: { enabled: !!id } });

  if (q.isPending) return <PageSkeleton />;
  if (!q.data || replacesPage(q.error)) return <LoadError error={q.error} noAccess={<NoCatalogAccess />} />;

  return (
    <Stack gap="6">
      <ErrorAlert error={q.error} />
      <CompanySummary company={q.data} reload={() => latestOf(q.refetch())} />
      <BackendSection service="partbook">
        <CompanyManufacturerParts companyId={id} />
        <CompanySupplierParts companyId={id} />
      </BackendSection>
      <BackendSection service="procurementHub">
        <CompanyPurchasing company={q.data} />
      </BackendSection>
    </Stack>
  );
}
