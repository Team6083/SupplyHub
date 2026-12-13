import { Badge, HStack } from '@chakra-ui/react';
import { useTranslation } from 'react-i18next';
import { LuFactory, LuStore } from 'react-icons/lu';
import type { Company } from '../../api/partbook/generated/model';

/** What a company is in partbook, as grey badges told apart by icon: roles, not statuses, so no status colours. */
export function CompanyRoles({ company }: { company: Company }) {
  const { t } = useTranslation('companies');
  return (
    <HStack gap="1" wrap="wrap">
      {company.isSupplier && <Badge><LuStore />{t('supplier')}</Badge>}
      {company.isManufacturer && <Badge><LuFactory />{t('manufacturer')}</Badge>}
    </HStack>
  );
}
