import { memberDisplayName } from '@team6083/ui';
import type { components } from '../api/procurementHub/schema';

type Person = { displayName: string; username?: string; profile?: components['schemas']['NameProfile'] };

/** A person's name by the team's display rule, else (no profile, or one without a name) the plain names. */
export const personName = (p: Person): string => (p.profile && memberDisplayName(p.profile)) || p.displayName || p.username || '';
