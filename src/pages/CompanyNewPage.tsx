import { paths } from '../paths';
import { RequireMaintainer } from '../features/catalog/RequireMaintainer';
import { CompaniesPage } from './CompaniesPage';

/** /companies/new: the companies list with the create dialog open (for maintainers; closing goes to /companies). */
export function CompanyNewPage() {
  return (
    <RequireMaintainer backTo={paths.companies}>
      <CompaniesPage creating />
    </RequireMaintainer>
  );
}
