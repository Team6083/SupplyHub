import { Button } from '@chakra-ui/react';
import { useTranslation } from 'react-i18next';
import { LuLink } from 'react-icons/lu';

/** Starts useVendorMatch. */
export function MatchVendorsButton({ loading, disabled, onClick }: { loading: boolean; disabled: boolean; onClick: () => void }) {
  const { t } = useTranslation('batches');
  return (
    <Button size="sm" variant="outline" title={t('matchVendors.hint')} loading={loading} disabled={disabled} onClick={onClick}>
      <LuLink />
      {t('matchVendors.button')}
    </Button>
  );
}
