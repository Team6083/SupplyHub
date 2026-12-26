/** Record labels as users read them: vendor orders are `VO-12`, deliveries `DL-7`. The one place that knows the prefixes. */
export const orderLabel = (n: number | string) => `VO-${n}`;
export const deliveryLabel = (n: number | string) => `DL-${n}`;

/** `#<number> <title>`, or just the title for a proposal draft, which has no number yet. */
export const batchLabel = (b: { number: number | null; title: string }) => (b.number === null ? b.title : `#${b.number} ${b.title}`);
