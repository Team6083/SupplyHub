// The runtime config.json contract. Plain zod with erasable-only TypeScript,
// so scripts/write-config.mjs can import it directly under Node's type stripping and the build
// and the app validate APP_CONFIG / config.json with the same rules.
import { z } from 'zod';

export const DEFAULT_SCOPE = 'openid profile email';

const scope = z
  .string()
  .trim()
  .min(1)
  .default(DEFAULT_SCOPE)
  .refine((s) => s.split(/\s+/).includes('openid'), { message: 'scope must include "openid"' })
  // Tokens are kept per tab only; offline tokens, which outlive the SSO session, are never requested.
  .refine((s) => !s.split(/\s+/).includes('offline_access'), { message: 'scope must not include "offline_access"' });

/** The origin of a backend: http(s)://host[:port], no path (requests go to <baseUrl>/api/v1/...). */
const origin = z
  .url({ protocol: /^https?$/ })
  .refine((v) => {
    try {
      const u = new URL(v);
      return u.pathname === '/' && !u.search && !u.hash && !u.username && !u.password;
    } catch {
      return false;
    }
  }, { message: 'must be an origin (http(s)://host[:port]) without a path, query or credentials' });

export const configSchema = z.strictObject({
  // The organization shown next to the app name in the header; left out, the header shows the app name only.
  orgName: z.string().trim().min(1).optional(),
  // One entry per backend service. Adding a backend adds a key here; nothing else is accepted.
  apis: z.strictObject({
    partbook: z.strictObject({ baseUrl: origin }),
    // Optional: a deployment without it has no purchasing pages and never calls that service.
    procurementHub: z.strictObject({ baseUrl: origin }).optional(),
    // Optional: a deployment without it cannot fill a new delivery from scan results and never calls that service.
    scantally: z.strictObject({ baseUrl: origin }).optional(),
  }),
  oidc: z.strictObject({
    authority: z.url({ protocol: /^https?$/ }),
    clientId: z.string().trim().min(1),
    scope,
  }),
});

export type AppConfig = z.infer<typeof configSchema>;
/** The backend services the app talks to: the keys of `apis`. */
export type ServiceName = keyof AppConfig['apis'];
