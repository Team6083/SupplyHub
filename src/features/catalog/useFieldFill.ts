import { useEffect, useRef, useState } from 'react';
import { useWatch, type FieldValues, type UseFormReturn } from 'react-hook-form';
import { isSame, offerFor, planFill, storeFilled, type Field, type Fields, type Offer, type Origins, type Source, type Sources, type Write } from './fillRule';

interface Options<T extends FieldValues> {
  form: UseFormReturn<T>;
  /** Which field each input of the form belongs to. Must not change between renders. */
  inputs: Partial<Record<string, Field>>;
  read: () => Partial<Fields>;
  write: (change: Write) => void;
  /** The form was opened with values of its own: those that are not empty count as touched. */
  prefilled?: boolean;
}

const none: { sources: Sources; origins: Origins } = { sources: {}, origins: {} };

/** Keeps what the rule of `fillRule` needs for a form: what each source has, what the user touched and who filled what. */
export function useFieldFill<T extends FieldValues>({ form, inputs, read, write, prefilled = false }: Options<T>) {
  const initial = () => new Set<Field>(prefilled ? Object.values(inputs).flatMap((f) => (f ? [f] : [])) : []);
  const [state, setState] = useState(none);
  // The same, for what runs after an answer has arrived.
  const latest = useRef(none);
  const touched = useRef(initial());
  // What is offered depends on the values.
  useWatch({ control: form.control });

  useEffect(() => form.subscribe({
    formState: { values: true },
    // Only the user's own edits are of type "change".
    callback: ({ name, type }) => {
      const field = type === 'change' && name ? inputs[name] : undefined;
      if (!field) return;
      touched.current.add(field);
      if (!latest.current.origins[field]) return;
      const origins = { ...latest.current.origins };
      delete origins[field];
      latest.current = { sources: latest.current.sources, origins };
      setState(latest.current);
    },
  }), [form, inputs]);

  const commit = (sources: Sources, origins: Origins) => {
    latest.current = { sources, origins };
    setState(latest.current);
  };

  return {
    /** Takes what the sources now have, and fills the form by the rule (see `planFill`). */
    apply: (sources: Sources, options: { fresh?: boolean; search?: Field } = {}) => {
      const plan = planFill({ ...options, current: read(), sources, touched: touched.current, origins: latest.current.origins });
      for (const change of plan.writes) {
        touched.current.delete(change.field);
        write(change);
      }
      commit(sources, plan.origins);
    },
    /** Uses an offered value: the user's choice, so no later run changes it. */
    take: ({ field, value, source }: Offer) => {
      write({ field, value } as Write);
      touched.current.add(field);
      commit(latest.current.sources, { ...latest.current.origins, [field]: { by: source, value } });
    },
    /** Puts what is looked up into its empty field. */
    seed: (field: 'sku' | 'productUrl', value: string) => {
      write({ field, value });
      touched.current.delete(field);
      commit(latest.current.sources, { ...latest.current.origins, [field]: { by: 'query', value } });
    },
    sources: () => latest.current.sources,
    reset: () => {
      touched.current = initial();
      commit({}, {});
    },
    offer: (field: Field) => {
      const current = read()[field];
      const offer = offerFor(field, current, state.sources);
      // The catalog's value, where the store's has taken its place: not one kept from an earlier choice.
      const replaced = state.origins[field]?.by === 'store' && isSame(field, current, state.sources.store?.[field]);
      return offer && { ...offer, undo: offer.source === 'catalog' && replaced };
    },
    storeFields: storeFilled(read(), state.origins),
    has: (source: Source) => Object.values(state.origins).some((o) => o?.by === source),
  };
}
