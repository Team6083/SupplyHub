/** URL builders for the app's routes; dynamic segments are encoded so any id stays one segment. */
export const paths = {
  parts: '/parts',
  newPart: '/parts/new',
  part: (id: string) => `/parts/${encodeURIComponent(id)}`,
  /** A new variant of a template part. */
  companies: '/companies',
  newCompany: '/companies/new',
  company: (id: string) => `/companies/${encodeURIComponent(id)}`,
  batches: '/batches',
  batch: (id: string) => `/batches/${encodeURIComponent(id)}`,
  purchasing: '/purchasing',
  vendorOrders: '/vendor-orders',
  vendorOrder: (id: string) => `/vendor-orders/${encodeURIComponent(id)}`,
  receiving: '/receiving',
  deliveries: '/deliveries',
  newDelivery: '/deliveries/new',
  delivery: (id: string) => `/deliveries/${encodeURIComponent(id)}`,
  team: (slug: string, tab = '') => `/teams/${encodeURIComponent(slug)}${tab && `/${tab}`}`,
  admin: '/admin',
  adminVendors: '/admin/vendors',
  referenceRates: '/admin/reference-rates',
  roleMappings: '/admin/role-mappings',
};
