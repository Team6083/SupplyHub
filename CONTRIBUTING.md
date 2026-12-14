# Contributing

## Checks

CI (`.github/workflows/ci.yml`) runs on every pull request and on `main`, with Node from `package.json` and `APP_COMMIT` set to the commit:

```sh
npm ci            # postinstall downloads the pinned OpenAPI file(s) and generates the API client(s)
npm run typecheck
npm run lint
npm test
npm run build
```

Run the same before you push. The end-to-end tests (`npm run e2e:ci`, see the README) run in `.github/workflows/e2e.yml` on `main`, and on a pull request that has the `e2e` label. No container image is built.

## OpenAPI pins and generated code

Each backend's API client is generated from its OpenAPI file at a pinned commit. The pin is `package.json` `config.<service>Openapi` (for partbook `config.partbookOpenapi`), a full 40-character commit SHA. `npm run gen:api` downloads the file to `.generated/` (`scripts/fetch-openapi.mjs`, which holds one table of service, config key and repository), runs openapi-typescript and orval, and writes `src/api/<service>/schema.d.ts` and `src/api/<service>/generated/`. Nothing downloaded or generated is committed.

To bump a pin:

1. Choose a commit **on the backend's `main` branch** (so the matching container image, for partbook `ghcr.io/team6083/partbook:sha-<first 7 characters>`, exists for the end-to-end tests).
2. Open a pull request that changes only the SHA (plus the code the new contract needs).
3. Let CI's typecheck show what broke, and fix it. Run the e2e tests (label `e2e`).

## Adding a backend

1. **Config key**: add the service under `apis` in `src/configSchema.ts` (the schema is strict), `config.example.json`, `e2e/config.json`, and the docs. `scripts/csp.mjs` already opens `connect-src` for every `apis.*` origin.
2. **OpenAPI pin**: add `config.<service>Openapi` to `package.json` and a row (config key and repository) to the table in `scripts/fetch-openapi.mjs`; add a `gen:api:<service>` step to `gen:api`, and the generated paths to `.gitignore` and `eslint.config.js` ignores if they are new.
3. **orval target**: add a project to `orval.config.mjs` with its own output directory `src/api/<service>/generated/`, its own mutator, and a URL/query-key prefix `/<service>` (`baseUrl`), so query keys of different backends never collide in the shared cache.
4. **Client and mutator**: add `src/api/<service>/client.ts` and `mutator.ts` (copy partbook's): the client uses `config.apis.<service>.baseUrl` over the shared token and 401 renewal (`src/api/client.ts`), the mutator sends through it. Register the client in `src/App.tsx` and `src/api/context.tsx`.
5. **`/me` gate**: add a `use<Service>Access` hook from the backend's own `GET /me` (200 available, 403 `missing_role`/`forbidden` denied, other errors an error state with retry) and wrap the section's routes in a gate like `src/auth/PartbookGate.tsx`.
6. **Navigation group**: add a group to `navGroups` in `src/components/AppFrame.tsx`; hide it only when its backend returned 403.
7. Add tests for the schema, the client and the gate, and e2e coverage with the backend in `e2e/docker-compose.yml`.

## Routes

Paths are named after objects, at the top level, without a system prefix. When two systems describe the same object, SupplyHub keeps **one main screen**:

- **Companies are the main screen for vendors.** partbook owns who a company is. When procurement screens arrive, procurement-hub's vendors only get an admin screen under `/admin/vendors` for purchasing-only fields and special actions. Do not create a `/vendors` page.
- The paths procurement-hub uses today (`/batches`, `/purchasing`, `/vendor-orders`, `/receiving`, `/deliveries`, `/admin/...`) are **reserved** for its screens, so old procurement-hub URLs can later redirect to the same path. Do not use them for other things.
- Navigation groups links by area ("Parts", later "Purchasing", "Inventory").
- List filters, sort and search text live in the URL query string, so a search can be shared and the Back button works.

## Paged lists

partbook pages lists by cursor. Every list that can grow past a page (parts search, companies, a company's manufacturer and supplier parts, a part's variants) shows one page of `PAGE_SIZE` rows with one pager under the table (`CursorPager`: previous and next only, since there is no total and no jumping to page N). The cursors of the pages visited are kept in order: in the URL as repeated `cursor` parameters for the parts search and the companies list (so Back and shared links work; changing a filter or the sort rewrites the URL without them, which is the first page), and in component state (`useCursorStack`) for the other lists. Do not add "load more" buttons.

## Versions and conflicts (`If-Match`)

- Every write that changes an existing resource sends `If-Match: "<version>"`, a strong quoted ETag built from the resource's own `version`: PATCH, DELETE, the parameter PUT and DELETE (the part's version) and the activate/deactivate POSTs. Never send `*` or a weak (`W/`) tag. The version is the one of the data the user is working from: the record a form or dialog was opened with, or the row a list action was taken on, and after a conflict the data loaded by Load latest. It is never read from a background refetch of the query cache.
- Writes on the same record run one after another (`serial` in `src/api/versioned.ts`), so quick successive edits do not conflict with each other.
- A conflict is **any 412, or a 409 with code `version_conflict`** (`isVersionConflict`). Keep both working.
- **Load latest is mandatory after a conflict.** The form keeps what the user typed and shows "This was changed by someone else.", but every way of saving that record stays disabled until the user presses Load latest, which refetches the record, replaces the input and the version the form will send, and only then unlocks it. This holds for every write on an existing record (part fields, parameters, activate/deactivate, company, manufacturer part, supplier part). `writeVersioned` refuses to send while a record is locked (`ConflictLockedError`), `useLoadLatest` is the shared Load latest step, and nothing is ever resent automatically. New write paths must go through them.
- On a conflict: keep the form open with the user's input, refetch the data, show "This was changed by someone else." with a **Load latest** button that replaces the input with the current data. Never resend automatically.
- A successful write puts the response into the cache (`setQueryData`) and invalidates the lists that show it (`src/api/partbook/mutations.ts`); do not invalidate everything.
- 428 `if_match_required` is a bug in this app and shows the generic error.

## Errors and text

Every visible string goes through i18n (`en` and `zh-TW`, `src/i18n/locales/`); a test checks both languages have the same keys. Error codes have their own texts in `errors.json`; unknown codes show the generic message, not the server's English one. The product name is one key (`app.name`).

## Repository rules

- **Nothing organization-specific** goes into the repository: no real host names, people, team or company names, internal URLs or credentials. Use `example.org` style names in examples, docs and tests.
- Copied procurement-hub code stays close to its original so the two front ends can be merged later; do not create a shared package for it.
- No delete actions, imports, audit views or category/template management screens in this app unless that is a deliberate new feature.
- Do not commit downloaded or generated files, `public/config.json`, `dist/`, or local notes.
