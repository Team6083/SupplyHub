/*
 * The purchasing data of the screenshots: realistic and without run ids. Seeding is idempotent: teams and vendors are
 * reused by name, and when the last thing it creates exists (the unmatched delivery) everything is only looked up.
 */
import type { APIRequestContext, Browser } from '@playwright/test';
import { apiAs, openWithToken } from './api';
import { approvedBatch, ensureUsdRate, inDays } from './purchasing';
import type { UserKey } from './env';

type Api = ReturnType<typeof apiAs>;
type Rec = { id: string; name: string; slug: string; title: string; status: string };
type Order = { id: string; number: number; lines: Line[] };
type Line = { id: string; teamId: string; name: string; quantity: number; unitsPerPack: number; itemId: string | null };
type Delivery = { id: string };

export interface PurchasingSeed {
  teamSlug: string;
  /** Batches of the first team, by state. */
  batches: { approved: string; collecting: string; reviewing: string; proposed: string; draft: string; memberDraft: string };
  placedOrderId: string;
  draftOrderId: string;
  /** A delivery whose line is still to be matched, and one that is matched and has a problem. */
  unmatchedDeliveryId: string;
  matchedDeliveryId: string;
}

const MARKER = 'Courier parcel without a slip';
const list = async <T = Rec>(api: Api, path: string) => (await api<{ items: T[] }>('GET', path)).body.items;

export async function seedPurchasing(browser: Browser, request: APIRequestContext, companies: { acme: string; northwind: string }): Promise<PurchasingSeed> {
  const session = async (user: UserKey) => {
    const s = await openWithToken(browser, user);
    await s.context.close();
    return apiAs(request, s.token);
  };
  const sys = await session('sysadmin');
  const tara = await session('tara');
  const alice = await session('alice');
  const pat = await session('pat');
  const rita = await session('rita');
  const id = async (api: Api) => (await api<{ id: string }>('GET', '/me')).body.id;
  const taraId = await id(tara);

  const team = async (slug: string, name: string, description: string) => {
    const found = (await list(sys, '/teams')).find((t) => t.slug === slug);
    if (found) return found.id;
    return (await sys<Rec>('POST', '/teams', { slug, name, description, firstAdminUserId: taraId })).body.id;
  };
  const rover = await team('rover', 'Rover team', 'Builds the six-wheeled rover for the spring field trial.');
  const drone = await team('drone', 'Drone team', 'Survey drone and its ground station.');

  const done = (await list<Delivery & { source: string }>(rita, '/deliveries?limit=200')).some((d) => d.source === MARKER);
  if (!done) {
    for (const user of [alice, await session('bob'), await session('carol')]) {
      const userId = await id(user);
      for (const t of [rover, drone]) await tara('POST', `/teams/${t}/members`, { userId, role: 'member' });
    }
    let t = await tara('GET', `/teams/${rover}`);
    t = await tara('POST', `/teams/${rover}/subgroups`, { name: 'Drivetrain', aliases: ['drive', 'wheels'] }, t.etag);
    await tara('POST', `/teams/${rover}/subgroups`, { name: 'Electronics', aliases: ['elec'] }, t.etag);
  }
  await ensureUsdRate(sys, pat, rover, 'screens');

  const vendor = async (name: string, defaultCurrency: string, extra: Record<string, unknown> = {}) =>
    (await list(pat, '/vendors?includeInactive=true')).find((v) => v.name === name)?.id
    ?? (await pat<Rec>('POST', '/vendors', { name, aliases: [], defaultCurrency, ...extra })).body.id;
  const acme = (await list(pat, '/vendors?includeInactive=true')).find((v) => v.name === 'Acme Fasteners')?.id
    ?? (await pat<Rec>('POST', '/vendors/import-from-partbook', { partbookCompanyId: companies.acme })).body.id;
  const digi = await vendor('DigiParts', 'USD', { aliases: ['Digi'], website: 'https://digiparts.example.org', notes: 'Ships on Mondays.' });
  const lakeside = await vendor('Lakeside Machining', 'TWD');
  // A local vendor with a supplier company's name: the vendors page lists the clash.
  await vendor('Northwind Electronics', 'USD');

  const usd = (amount: string) => ({ amount, currency: 'USD' });
  const batchByTitle = async (api: Api, title: string) => (await list(api, '/batches?limit=200')).find((b) => b.title === title)?.id;

  if (!done) {
    const item = (name: string, vendorId: string, quantity: number, price: string, purpose: string, productUrl = '') =>
      ({ name, vendorId, quantity, estimatedUnitPrice: usd(price), purpose, productUrl });
    const spring = await approvedBatch(tara, rover, 'Spring drivetrain parts', [
      item('Flanged bearing 8 mm', acme, 24, '1.80', 'Wheel hubs', 'https://acme.example.org/bearings/fb-8'),
      item('M3 x 12 machine screw, pack of 100', acme, 3, '6.50', 'Chassis'),
      item('Timing belt GT2, 2 m', acme, 4, '9.90', 'Steering'),
    ]);
    const elec = await approvedBatch(tara, drone, 'Flight electronics', [
      item('Brushless motor 2212', digi, 6, '14.00', 'Four motors and two spares'),
      item('Power distribution board', digi, 2, '11.20', 'Airframe'),
      item('Carbon tube 10 mm', lakeside, 8, '4.00', 'Arms', 'https://lakeside.example.org/tubes/10'),
    ]);

    const collecting = async (title: string) => {
      let b = await tara<Rec>('POST', `/teams/${rover}/batches`, { title, description: 'Add what your subsystem needs before the deadline.' });
      const path = `/batches/${b.body.id}`;
      b = await tara('PATCH', path, { deadline: inDays(10) }, b.etag);
      b = await tara('PUT', `${path}/assignments`, { approvers: [taraId], purchasers: [] }, b.etag);
      await tara('POST', `${path}/transitions`, { action: 'open' }, b.etag);
      const items = [
        { name: 'Limit switch with roller', quantity: 6, priority: 4, estimatedUnitPrice: usd('0.90'), purpose: 'End stops of the arm', productUrl: 'https://hardware.example.org/limit-switch', vendorName: 'Corner hardware shop' },
        { name: 'Silicone wire 18 AWG, red and black', quantity: 2, priority: 3, estimatedUnitPrice: usd('7.50'), purpose: 'Battery leads', vendorId: digi },
        { name: 'Heat-set insert M3', quantity: 200, priority: 2, estimatedUnitPrice: usd('0.08'), purpose: 'Printed brackets', vendorId: acme },
      ];
      for (const [i, it] of items.entries()) await (i === 1 ? alice : tara)('POST', `${path}/items`, it);
      return path;
    };
    await collecting('Sensor restock');
    const reviewing = await collecting('Arm prototype');
    await tara('POST', `${reviewing}/transitions`, { action: 'close' }, (await tara('GET', reviewing)).etag);

    const proposal = async (title: string, submit: boolean) => {
      const b = await alice<Rec>('POST', `/teams/${rover}/batches`, { title });
      const path = `/batches/${b.body.id}`;
      await alice('POST', `${path}/items`, { name: 'Soldering tips, set of 5', quantity: 1, priority: 3, estimatedUnitPrice: usd('12'), purpose: 'The old ones are pitted' });
      if (submit) await alice('POST', `${path}/submit_proposal`, undefined, (await alice('GET', path)).etag);
    };
    await proposal('Workshop consumables', true);
    await proposal('Field trial spares', false);
    // Still a draft, ready to be opened.
    const draft = await tara<Rec>('POST', `/teams/${drone}/batches`, { title: 'Ground station upgrade' });
    await tara('PUT', `/batches/${draft.body.id}/assignments`, { approvers: [taraId], purchasers: [] }, draft.etag);

    // A placed order with prices, costs and a charged amount.
    let order = await pat<Order>('POST', '/vendor-orders', { vendorId: acme, currency: 'USD', itemIds: spring.itemIds });
    const prices = ['1.65', '6.20', '9.40'];
    for (const [i, line] of order.body.lines.entries()) {
      order = await pat<Order>('PUT', `/vendor-order-lines/${line.id}`, { teamId: line.teamId, name: line.name, quantity: line.quantity, unitsPerPack: line.unitsPerPack, unitPrice: prices[i % 3] }, order.etag);
    }
    order = await pat<Order>('PUT', `/vendor-orders/${order.body.id}`, { vendorId: acme, currency: 'USD', externalOrderNo: 'AF-2041', paymentNote: 'Team card', chargedAmountBase: null, expectedDeliveryDate: null, ownerIds: [] }, order.etag);
    order = await pat<Order>('POST', `/vendor-orders/${order.body.id}/cost-entries`, { type: 'shipping', settlement: 'with_checkout', currency: 'USD', amount: '12', note: 'Air freight' }, order.etag);
    order = await pat<Order>('POST', `/vendor-orders/${order.body.id}/place`, undefined, order.etag);
    await pat('POST', `/vendor-orders/${order.body.id}/cost-entries`, { type: 'fee', settlement: 'separate', currency: 'TWD', amount: '180', note: 'Customs' }, order.etag);

    // A draft order, still without prices.
    const draftOrder = await pat<Order>('POST', '/vendor-orders', { vendorId: digi, itemIds: elec.itemIds.slice(0, 2) });
    // The six motors are bought as three packs of two.
    const motors = draftOrder.body.lines[0]!;
    await pat('PUT', `/vendor-order-lines/${motors.id}`, { teamId: motors.teamId, name: motors.name, quantity: 3, unitsPerPack: 2, unitPrice: null }, draftOrder.etag);

    const [bearing, screws] = order.body.lines as [Line, Line, Line];
    const box = (source: string, note: string, lines: unknown[]) => rita<Delivery>('POST', '/deliveries', { source, note, lines });
    // One matched with a damaged unit (an open problem), one with a problem already settled, one short.
    await box('Acme Fasteners', 'First of two parcels', [
      { name: bearing.name, goodQuantity: 20, problemQuantity: 1, problemType: 'damaged', problemNote: 'Seal is torn', matches: [{ vendorOrderLineId: bearing.id, goodQuantity: 20, problemQuantity: 1 }] },
    ]);
    await box('Acme Fasteners', '', [
      { name: screws.name, goodQuantity: 2, problemQuantity: 1, problemType: 'wrong_item', problemNote: 'M3 x 16 instead', matches: [{ vendorOrderLineId: screws.id, goodQuantity: 2, problemQuantity: 1 }] },
    ]);
    const problems = await list<{ id: string; version: number; vendorOrderLineId: string }>(pat, '/problems?status=open');
    const wrong = problems.find((p) => p.vendorOrderLineId === screws.id)!;
    await pat('POST', `/problems/${wrong.id}/resolve`, { action: 'exchange', note: 'Replacement on the way' }, `"${wrong.version}"`);
    await box(MARKER, 'Left at the front desk', [{ name: 'Timing belt GT2', goodQuantity: 4 }]);
  }

  const orders = async (vendorId: string) => (await list<Order>(pat, `/vendor-orders?vendorId=${vendorId}`))[0]!.id;
  const deliveries = await list<{ id: string; source: string; number: number }>(rita, '/deliveries?limit=200');
  const slugTitle = async (api: Api, title: string) => (await batchByTitle(api, title))!;
  return {
    teamSlug: 'rover',
    batches: {
      approved: await slugTitle(tara, 'Spring drivetrain parts'),
      collecting: await slugTitle(tara, 'Sensor restock'),
      reviewing: await slugTitle(tara, 'Arm prototype'),
      proposed: await slugTitle(tara, 'Workshop consumables'),
      draft: await slugTitle(tara, 'Ground station upgrade'),
      memberDraft: await slugTitle(alice, 'Field trial spares'),
    },
    placedOrderId: await orders(acme),
    draftOrderId: await orders(digi),
    unmatchedDeliveryId: deliveries.find((d) => d.source === MARKER)!.id,
    matchedDeliveryId: deliveries.filter((d) => d.source === 'Acme Fasteners').sort((a, b) => a.number - b.number)[0]!.id,
  };
}
