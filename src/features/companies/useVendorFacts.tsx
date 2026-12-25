import { HStack, IconButton, Text } from '@chakra-ui/react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { LuPencil } from 'react-icons/lu';
import type { Vendor } from '../../api/procurementHub/types';
import { useVendors } from '../../api/procurementHub/vendors';
import { useBackendAccess } from '../../auth/useAccess';
import { usePurchasingRoles } from '../../auth/usePurchasingRoles';
import { StatusBadge } from '../../components/StatusBadge';
import { VendorModal } from '../vendors/VendorModal';

/**
 * What purchasing keeps about a company, as facts of the company's card, and the dialog that edits it. There are none
 * until a linked vendor is known: while loading, after a failure (the purchasing section below shows it), and for
 * users purchasing denies.
 */
export function useVendorFacts(companyId: string): { facts: { label: string; value: ReactNode }[]; dialog: ReactNode } {
  const { t } = useTranslation('companies');
  const granted = useBackendAccess('procurementHub').status === 'granted';
  const { canEditVendors } = usePurchasingRoles();
  // Inactive vendors stay linked to their company, so they count.
  const vendors = useVendors(true, granted);
  // The row the dialog was opened with: its version is the one sent.
  const [editing, setEditing] = useState<Vendor | null>(null);
  const vendor = granted ? (vendors.data as Vendor[] | undefined)?.find((v) => v.partbookCompanyId === companyId) : undefined;
  const facts = vendor
    ? [
        {
          label: t('vendorStatus'),
          value: (
            <HStack gap="2" wrap="wrap">
              {vendor.active ? <StatusBadge tone="done">{t('vendorActive')}</StatusBadge> : <StatusBadge tone="neutral">{t('common:status.inactive')}</StatusBadge>}
              {canEditVendors && <IconButton size="2xs" variant="ghost" aria-label={t('editPurchasing')} title={t('editPurchasing')} onClick={() => setEditing(vendor)}><LuPencil /></IconButton>}
            </HStack>
          ),
        },
        ...(vendor.notes ? [{ label: t('vendorNotes'), value: <Text whiteSpace="pre-wrap">{vendor.notes}</Text> }] : []),
      ]
    : [];
  // Not tied to `vendor`, so it stays open when a refetch no longer finds it (unlinked meanwhile).
  return { facts, dialog: <VendorModal vendor={editing} onClose={() => setEditing(null)} /> };
}
