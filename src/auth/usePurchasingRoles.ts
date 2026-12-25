import { useMe } from '../api/procurementHub/me';
import { isNoAccess } from './useAccess';
import { canAdminTeam, isTeamMember } from '../features/teams/roles';

/**
 * Every purchasing role check of the app in one place. Purchasing and receiving are global roles; a purchaser
 * can also receive; system admins may look at purchasing and receiving but change nothing there. Without the
 * backend, or when it denies the user, there are no roles.
 */
export function usePurchasingRoles() {
  const { me: data, error, configured, isPending } = useMe();
  // A refetch that fails keeps the last answer; a 403 takes it away.
  const me = error && isNoAccess(error) ? undefined : data;
  const isSystemAdmin = !!me?.isSystemAdmin;
  const isPurchaser = !!me?.isPurchaser;
  const canReceive = isPurchaser || !!me?.isReceiver;
  return {
    isPending: configured && isPending,
    isSystemAdmin,
    isPurchaser,
    /** Registers and matches deliveries (purchasers and receivers). */
    canReceive,
    /** Sees the receiving pages, read-only for system admins. */
    canSeeReceiving: canReceive || isSystemAdmin,
    /** Edits the shared vendor list. */
    canEditVendors: isPurchaser || isSystemAdmin,
    canAdminTeam: (teamId: string | undefined) => canAdminTeam(me, teamId),
    isTeamMember: (teamId: string | undefined) => isTeamMember(me, teamId),
  };
}

export type PurchasingRoles = ReturnType<typeof usePurchasingRoles>;
