import { Input, InputGroup } from '@chakra-ui/react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LuSearch } from 'react-icons/lu';
import { useNavigate } from 'react-router';
import { emptyFilters, partListPath } from './partFilters';

/** A search box that opens the part list with what was typed; nothing is searched before it is submitted. */
export function PartSearchBox() {
  const { t } = useTranslation('parts');
  const navigate = useNavigate();
  const [q, setQ] = useState('');

  return (
    <form
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        void navigate(partListPath({ ...emptyFilters, q }));
      }}
    >
      <InputGroup startElement={<LuSearch />}>
        <Input type="search" maxLength={200} value={q} onChange={(e) => setQ(e.currentTarget.value)} placeholder={t('search')} aria-label={t('search')} />
      </InputGroup>
    </form>
  );
}
