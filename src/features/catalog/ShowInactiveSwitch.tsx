import { Switch } from '@chakra-ui/react';
import { useTranslation } from 'react-i18next';

/** The "show inactive" toggle of a section, for the `after` of its TitleBar. */
export function ShowInactiveSwitch({ checked, onChange }: { checked: boolean; onChange: (checked: boolean) => void }) {
  const { t } = useTranslation('parts');
  return (
    <Switch.Root size="sm" checked={checked} onCheckedChange={(e) => onChange(e.checked)}>
      <Switch.HiddenInput />
      <Switch.Control />
      <Switch.Label>{t('showInactive')}</Switch.Label>
    </Switch.Root>
  );
}
