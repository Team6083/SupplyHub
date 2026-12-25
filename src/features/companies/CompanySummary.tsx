import { Button, Card, HStack } from '@chakra-ui/react';
import { FactList, TitleBar } from '@team6083/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LuPencil } from 'react-icons/lu';
import type { Company } from '../../api/partbook/generated/model';
import { useCanWrite } from '../../auth/useAccess';
import { AliasList } from '../../components/AliasList';
import { ExternalUrl, levelBadges } from '../catalog/display';
import { isManaged, ManagedBadge } from '../catalog/ManagedBadge';
import { lazyForm, SuggestButton } from '../catalog/SuggestDialog';
import { CompanyDialog } from './CompanyForm';
import { CompanyRoles } from './CompanyRoles';
import { useVendorFacts } from './useVendorFacts';

const SuggestCompanyForm = lazyForm(() => import('./SuggestCompanyForm'));

/** The top of a company page: its title and its facts (edited in place by those who may write). */
export function CompanySummary({ company: c, reload }: { company: Company; reload: () => Promise<Company | undefined> }) {
  const { t } = useTranslation('companies');
  const canEdit = useCanWrite('partbook');
  const [editing, setEditing] = useState(false);
  const vendor = useVendorFacts(c.id);
  return (
    <>
      <TitleBar
        css={levelBadges} level={1} title={c.name} after={<HStack gap="2" wrap="wrap"><CompanyRoles company={c} /><ManagedBadge record={c} link /></HStack>}
        description={c.description}
        end={canEdit && (isManaged(c)
          ? <SuggestButton managedBy={c.managedBy}>{(target) => <SuggestCompanyForm company={c} target={target} />}</SuggestButton>
          : <Button size="sm" variant="outline" onClick={() => setEditing(true)}><LuPencil />{t('common:actions.edit')}</Button>)}
      />
      <Card.Root>
        <Card.Body>
          <FactList
            items={[
              { label: t('website'), value: <ExternalUrl url={c.website} label={t('openWebsiteOf', { name: c.name })} /> },
              { label: t('aliases'), value: <AliasList aliases={c.aliases} visible={5} /> },
              { label: t('currency'), value: c.defaultCurrency ?? '—' },
              ...vendor.facts,
            ]}
          />
        </Card.Body>
      </Card.Root>
      {editing && <CompanyDialog open company={c} onSaved={() => setEditing(false)} onClose={() => setEditing(false)} reload={reload} />}
      {vendor.dialog}
    </>
  );
}
