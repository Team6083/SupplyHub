import { useRef, useState } from 'react';
import { usePutItem } from '../../api/procurementHub/batches';
import type { BatchItem as Item } from '../../api/procurementHub/batches';
import type { Batch } from '../../api/procurementHub/types';
import { itemToForm, toItemRequest } from './itemForm';
import { showResubmit, type Caller } from './rules';

/** A failed inline save. `after` is the number of saves started before it failed: only a later save of the same item clears it. */
export interface QuantityFailure { item: Item; quantity: number; error: unknown; after: number }

/**
 * Saving a quantity edited inline in the items table: the failed saves, and the offer to resubmit
 * a returned item once its quantity is saved (as the edit dialog's "save and resubmit" does).
 */
export function useQuantitySave(batch: Batch, caller: Caller, items: Item[]) {
  const putItem = usePutItem();
  // The failed saves, one per item, kept apart from putItem's state so a later save of another row cannot hide them
  // (nor the way to Load latest for an item a conflict locked).
  const [failures, setFailures] = useState<QuantityFailure[]>([]);
  const saves = useRef(0);
  const [savedReturned, setSavedReturned] = useState<Item | null>(null);

  const saveQuantity = (item: Item, quantity: number) => {
    const n = ++saves.current;
    // mutateAsync, not mutate with callbacks: those run only for the hook's latest call, so a failure could go unnoticed.
    const saving = putItem.mutateAsync({ item, body: toItemRequest({ ...itemToForm(item), quantity: String(quantity) }) });
    saving.then(
      (saved) => {
        setFailures((all) => all.filter((f) => f.item.id !== saved.id || n <= f.after));
        if (showResubmit(saved, batch, caller)) setSavedReturned(saved);
      },
      (e: unknown) => setFailures((all) => [...all.filter((f) => f.item.id !== item.id), { item, quantity, error: e, after: saves.current }]),
    );
    return saving;
  };
  /** An item was saved some other way (the edit dialog): its failed inline save no longer applies. */
  const clearError = (itemId: string) => setFailures((all) => all.filter((f) => f.item.id !== itemId));

  const offer = savedReturned && items.find((i) => i.id === savedReturned.id);
  const resubmitOffer = offer && showResubmit(offer, batch, caller) ? (offer.version >= savedReturned.version ? offer : savedReturned) : null;
  // Once the item is no longer returned (resubmitted elsewhere, rejected, gone), drop the offer so it cannot come back later.
  if (savedReturned && !resubmitOffer) setSavedReturned(null);
  const dismissOffer = () => setSavedReturned(null);

  return { saveQuantity, failures, clearError, resubmitOffer, dismissOffer };
}
