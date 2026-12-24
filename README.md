# SupplyHub

SupplyHub is the web front end for a team's parts and supply data. It is a static single-page app (React, Vite, Chakra UI) that signs users in with OIDC and talks to backend APIs directly from the browser. It serves no API of its own.

In this version it shows the **part catalog**, owned by [partbook](https://github.com/Team6083/partbook): search and edit parts and their parameters, and manage companies (manufacturers and suppliers) with their manufacturer parts and supplier parts. Later versions add procurement and inventory screens next to it.

## Backends

| Backend | Config key | Used for |
|---|---|---|
| partbook | `apis.partbook` | Parts, categories, parameter templates, units, companies, manufacturer parts, supplier parts |

Users see parts and companies, not backends. Each backend's access comes from its own `GET /me`: a section of a page whose backend denies the user hides itself, and a page whose main data is denied shows a "no access" page, while the rest of the app works. Write actions are shown to maintainers only; the server stays the authority. Code layout and the design rules are in [CONTRIBUTING.md](CONTRIBUTING.md).

## Setup

Requires Node 26 (see `engines` in `package.json`).

```sh
npm ci                                   # also downloads the pinned OpenAPI file and generates the API client
cp config.example.json public/config.json
npm run dev
```

`public/config.json` is git-ignored. Edit it to point at your partbook and your OIDC provider; see [docs/configuration.md](docs/configuration.md) and [docs/keycloak.md](docs/keycloak.md). The partbook origin must list the SupplyHub origin in its CORS setting.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Dev server |
| `npm run build` | Typecheck and production build into `dist/` (needs a commit: `APP_COMMIT` or git) |
| `npm run build:cloudflare` | `build`, then validates `APP_CONFIG` and writes `dist/config.json`, `dist/_headers` and `wrangler.generated.jsonc` |
| `npm run preview` | Serves `dist/` locally |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | ESLint |
| `npm test` | Unit tests (Vitest + Testing Library) |
| `npm run gen:api` | Downloads the pinned OpenAPI files and generates the API clients (runs on `postinstall`, `predev`, `prebuild`) |
| `npm run e2e:up` / `e2e` / `e2e:down` / `e2e:ci` | End-to-end environment and Playwright tests (below) |

The downloaded OpenAPI file (`.generated/`) and the generated client (`src/api/*/generated/`) are not committed.

## End-to-end tests

Playwright (Chromium, a desktop and a phone viewport) runs against real services in Docker Compose: Keycloak with an example realm, MongoDB, partbook, and nginx serving `dist/`. The partbook image is `ghcr.io/team6083/partbook:sha-<first 7 characters of config.partbookOpenapi>`; override it with `PARTBOOK_IMAGE`. The test users are a maintainer, a plain user and a user without a partbook role (see `e2e/keycloak/realm-example.json`).

```sh
npx playwright install chromium   # once
npm run e2e:ci                    # build, start the environment, run the tests, tear down
# or step by step:
npm run e2e:up && npm run e2e && npm run e2e:down
```

The environment uses the ports 18173 (SupplyHub), 18180 (Keycloak), 18090 and 19092 (partbook) on localhost.

## Deployment (Cloudflare Workers static assets)

```sh
APP_COMMIT=$(git rev-parse HEAD) APP_CONFIG='{ ... }' npm run build:cloudflare
npx wrangler deploy -c wrangler.generated.jsonc
```

`APP_CONFIG` is the whole `config.json`, validated at build time; the build fails when it is missing or invalid. The generated `_headers` sets the CSP (every configured API origin, the OIDC authority and GitHub's raw file host in `connect-src`), other hardening headers and the cache rules; `index.html`, `config.json` and `version.json` are never cached for long, so a new deployment is noticed and the running app asks the user to reload (`@team6083/ui` banner). The footer shows this app's build and partbook's, read from partbook's `X-App-Version` / `X-App-Commit` headers. Details: [docs/configuration.md](docs/configuration.md).

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Report security problems as described in [SECURITY.md](SECURITY.md). Licensed under the Apache License 2.0 ([LICENSE](LICENSE)).
