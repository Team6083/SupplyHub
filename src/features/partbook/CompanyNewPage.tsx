import { Card, Stack } from '@chakra-ui/react';
import { TitleBar } from '@team6083/ui';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { paths } from '../../paths';
import { CompanyForm } from './CompanyForm';
import { RequireMaintainer } from './RequireMaintainer';

/** Create a company (/companies/new), for maintainers. */
export function CompanyNewPage() {
  const { t } = useTranslation('companies');
  const navigate = useNavigate();
  return (
    <RequireMaintainer backTo={paths.companies}>
      <Stack gap="6">
        <TitleBar level={1} title={t('create')} />
        <Card.Root size="sm">
          <Card.Body>
            <CompanyForm company={null} onSaved={(c) => void navigate(paths.company(c.id))} onCancel={() => void navigate(paths.companies)} />
          </Card.Body>
        </Card.Root>
      </Stack>
    </RequireMaintainer>
  );
}
