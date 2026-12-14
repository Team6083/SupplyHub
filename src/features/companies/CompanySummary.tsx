import { Button, Card, Text } from '@chakra-ui/react';
import { FactList, TitleBar } from '@team6083/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LuPencil } from 'react-icons/lu';
import type { Company } from '../../api/partbook/generated/model';
import { useCanWrite } from '../../auth/useAccess';
import { AliasList } from '../../components/AliasList';
import { ExternalUrl } from '../catalog/display';
import { CompanyForm } from './CompanyForm';
import { CompanyRoles } from './CompanyRoles';

/** The top of a company page: its title, its facts (edited in place by those who may write) and the sync note. */
export function CompanySummary({ company: c, reload }: { company: Company; reload: () => Promise<Company | undefined> }) {
  const { t } = useTranslation('companies');
  const canEdit = useCanWrite('partbook');
  const [editing, setEditing] = useState(false);
  return (
    <>
      <TitleBar
        level={1} title={c.name} after={<CompanyRoles company={c} />}
        description={c.description}
        end={canEdit && !editing && <Button variant="outline" onClick={() => setEditing(true)}><LuPencil />{t('common:actions.edit')}</Button>}
      />
      <Card.Root>
        <Card.Body>
          {editing ? (
            <CompanyForm company={c} onSaved={() => setEditing(false)} onCancel={() => setEditing(false)} reload={reload} />
          ) : (
            <FactList
              items={[
                { label: t('website'), value: <ExternalUrl url={c.website} label={t('openWebsiteOf', { name: c.name })} /> },
                { label: t('aliases'), value: <AliasList aliases={c.aliases} visible={5} /> },
                { label: t('currency'), value: c.defaultCurrency ?? '—' },
              ]}
            />
          )}
        </Card.Body>
      </Card.Root>
      <Text textStyle="sm" color="fg.muted">{t('syncNote')}</Text>
    </>
  );
}
