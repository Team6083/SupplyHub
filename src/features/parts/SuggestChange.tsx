import type { Part } from '../../api/partbook/generated/model';
import { lazyForm, SuggestButton } from '../catalog/SuggestDialog';

const SuggestForm = lazyForm(() => import('./SuggestForm'));

/** "Suggest a change" of a managed part's own fields and parameters (see SuggestButton). */
export function SuggestChange({ part }: { part: Part }) {
  return <SuggestButton managedBy={part.managedBy}>{(target) => <SuggestForm part={part} target={target} />}</SuggestButton>;
}
