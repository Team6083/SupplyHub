/*
 * The conflict-lock key of each record of this backend (writeVersioned, useLoadLatest, useConflictLocked): every
 * write on the record's version shares it. Order lines and cost entries carry their order's version, delivery lines
 * their delivery's.
 */
export const batchKey = (id: string) => `hub-batch:${id}`;
/** Review decisions carry their items' versions, not the batch's, so they lock apart from the batch's own writes. */
export const reviewKey = (batchId: string) => `hub-review:${batchId}`;
/** A move carries its items' versions too, and locks apart from reviews. */
export const moveKey = (batchId: string) => `hub-move:${batchId}`;
export const itemKey = (id: string) => `hub-item:${id}`;
export const teamKey = (id: string) => `hub-team:${id}`;
export const memberKey = (teamId: string, userId: string) => `hub-member:${teamId}:${userId}`;
export const roleMappingKey = (id: string) => `hub-role-mapping:${id}`;
export const vendorKey = (id: string) => `hub-vendor:${id}`;
export const rateKey = (currency: string) => `hub-rate:${currency}`;
export const orderKey = (id: string) => `hub-order:${id}`;
export const deliveryKey = (id: string) => `hub-delivery:${id}`;
export const problemKey = (id: string) => `hub-problem:${id}`;
