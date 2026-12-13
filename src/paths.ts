/** URL builders for the app's routes; dynamic segments are encoded so any id stays one segment. */
export const paths = {
  parts: '/parts',
  newPart: '/parts/new',
  part: (id: string) => `/parts/${encodeURIComponent(id)}`,
  /** A new variant of a template part. */
  newVariant: (templateId: string) => `/parts/new?variantOf=${encodeURIComponent(templateId)}`,
  companies: '/companies',
  newCompany: '/companies/new',
  company: (id: string) => `/companies/${encodeURIComponent(id)}`,
};
