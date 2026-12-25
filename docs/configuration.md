# Configuration

SupplyHub is built once and configured at runtime: the build contains no environment values. The browser loads `config.json` from the site root (relative to the base path, `cache: 'no-cache'`) before anything else. A missing or invalid file shows a configuration error page and initializes nothing.

## `config.json`

```json
{
  "apis": {
    "partbook": { "baseUrl": "https://partbook.example.org" },
    "procurementHub": { "baseUrl": "https://procurement.example.org" },
    "scantally": { "baseUrl": "https://scan.example.org" }
  },
  "oidc": {
    "authority": "https://sso.example.org/realms/example",
    "clientId": "supplyhub-web",
    "scope": "openid profile email"
  }
}
```

The schema is strict: unknown fields are rejected.

| Field | Required | Meaning |
|---|---|---|
| `apis.partbook.baseUrl` | yes | Origin of the partbook API: `http(s)://host[:port]`, no path, query or credentials. Requests go to `<baseUrl>/api/v1/...`. The origin must allow the SupplyHub origin in its CORS setting (`CORS_ALLOWED_ORIGINS` for partbook). |
| `apis.procurementHub.baseUrl` | no | Origin of the procurement-hub API, same form. Left out, there are no purchasing screens and it is never called. Set its `CORS_ALLOWED_ORIGINS` to include the SupplyHub origin. |
| `apis.scantally.baseUrl` | no | Origin of the ScanTally API (its external API, `/api/v1`, read only), same form. Left out, a new delivery cannot be filled from scan results and it is never called. Its API does not support CORS yet: see [keycloak.md](keycloak.md#scantally-scan-results). |
| `orgName` | no | The organization shown next to the app name in the header. Left out, the header shows the app name only. |
| `oidc.authority` | yes | The OIDC issuer URL (the Keycloak realm URL). |
| `oidc.clientId` | yes | The public client of the SPA, `supplyhub-web` (see [keycloak.md](keycloak.md)). |
| `oidc.scope` | no | Default `openid profile email`. Must include `openid`; must not include `offline_access`. |

`apis` has one key per backend. `apis.partbook` is required, `apis.procurementHub` and `apis.scantally` are optional, and no other key is accepted; adding a backend adds a key (see [CONTRIBUTING.md](../CONTRIBUTING.md)). The access token is the same for every backend: see [keycloak.md](keycloak.md) for the audiences, roles and claims it needs.

## Local development

Copy the example and start the dev server (`public/config.json` is git-ignored):

```sh
cp config.example.json public/config.json
npm run dev
```

http origins are fine for local development. The production build step below accepts https only.

## `APP_CONFIG` (Cloudflare build)

`npm run build:cloudflare` runs the build, then reads the whole config from the `APP_CONFIG` environment variable, validates it with the same schema as the app, and writes:

- `dist/config.json`: the validated config (the default scope filled in);
- `dist/_headers`: the Content-Security-Policy and other headers (see below);
- `wrangler.generated.jsonc` (not committed): Workers static assets config, `assets.not_found_handling = "single-page-application"`.

The build fails when `APP_CONFIG` is missing, is not JSON, fails the schema, or has an origin that is not `https://` (the CSP only allows https origins). Example:

```sh
APP_COMMIT=$(git rev-parse HEAD) \
APP_CONFIG='{"apis":{"partbook":{"baseUrl":"https://partbook.example.org"}},"oidc":{"authority":"https://sso.example.org/realms/example","clientId":"supplyhub-web"}}' \
npm run build:cloudflare
npx wrangler deploy -c wrangler.generated.jsonc
```

`WORKERS_DEV=false` turns the `workers.dev` URL off in the generated wrangler config.

### Headers

`dist/_headers` sets, for every path: a CSP starting from `default-src 'none'` with `connect-src` listing `'self'`, **every** `apis.*.baseUrl` origin, the OIDC authority's origin, `https://raw.githubusercontent.com` (the "Suggest a change" form of a record managed in a GitHub repository reads the record's file from there) and Cloudflare Web Analytics; `style-src 'self' 'unsafe-inline'` (the UI library injects styles); `X-Content-Type-Options`, `Referrer-Policy` and `Permissions-Policy`. `/assets/*` is cached immutably for one year; `/`, `/index.html`, `/config.json` and `/version.json` are `Cache-Control: no-cache`. Check a deployment with `curl -I https://app.example.org/` and `curl -I https://app.example.org/config.json`.

## Other build variables

| Variable | Meaning |
|---|---|
| `VITE_BASE_PATH` | Base path the app is served under, for example `/supply/`. Default `/`. Routes, `config.json`, `version.json` and the OIDC redirect URIs are relative to it. |
| `APP_COMMIT` | The commit the build is made from (a SHA). A production build fails without a commit: it is taken from `APP_COMMIT`, then `CF_PAGES_COMMIT_SHA`, `WORKERS_CI_COMMIT_SHA` and `git rev-parse HEAD` (see `scripts/commit.mjs`). It is shown in the footer and written to `dist/version.json`. |
| `WORKERS_DEV` | `build:cloudflare` only; see above. |

## `dist/version.json` and the build footer

Every build writes `version.json` (`{"commit": "...", "builtAt": "..."}`). The running app polls it with `useFrontendOutdated` from `@team6083/ui` (on start, when the tab becomes visible again and every five minutes); when it names another commit than the running build, the library's banner asks the user to reload. Writes are not blocked, and the check only compares the front end with its own deployment, never with a backend. It is off for a build whose commit is not a SHA.

The footer's build line shows this app's commit and build time. Its details also list each backend's build, read from the `X-App-Version` and `X-App-Commit` response headers of that backend, for display only (never compared). A browser lets the app read them only when the backend lists them in `Access-Control-Expose-Headers`; partbook does when `CORS_ALLOWED_ORIGINS` is set. procurement-hub exposes them for its `CORS_ALLOWED_ORIGINS`. Without that, the backend is listed without a version. A backend appears once it has answered. Another backend adds one entry in `src/components/AppFrame.tsx`.

## OpenAPI pins

`package.json` `config.partbookOpenapi`, `config.procurementHubOpenapi` and `config.scantallyOpenapi` are commit SHAs of the partbook, procurement-hub and ScanTally repositories whose `api/openapi.yaml` each API client is generated from. `npm run gen:api` (also run by `postinstall`, `predev` and `prebuild`) downloads those files to `.generated/` and generates `src/api/<service>/`. Neither is committed. See [CONTRIBUTING.md](../CONTRIBUTING.md) for how to change the pin.
