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

### Screenshots for reviewing a UI change

`e2e/00-screenshots.spec.ts` seeds realistic data through the API (nested categories, a template part with variants, manufacturer and supplier parts, companies) and saves a desktop and a phone screenshot of every page and of the main dialogs and pickers, the purchasing ones included (`e2e/support/screenshotData.ts` seeds those; the scan results are faked), to `e2e/screenshots/` (git-ignored). It is part of `npm run e2e:ci`; against a running environment (`npm run e2e:up`) run just that spec with `npm run e2e:screenshots`. Its file name starts with `00-` so it runs first in `e2e:ci`, before the other specs add their own data to the lists; on a long-lived environment, start from a fresh one (`npm run e2e:down`, `npm run e2e:up`) for the same reason. Look at the images, on both sizes, before you ask for a review of a layout change.

## OpenAPI pins and generated code

Each backend's API client is generated from its OpenAPI file at a pinned commit. The pin is `package.json` `config.<service>Openapi` (`config.partbookOpenapi`, `config.procurementHubOpenapi`, `config.scantallyOpenapi`), a full 40-character commit SHA. `npm run gen:api` downloads the file to `.generated/` (`scripts/fetch-openapi.mjs`, which holds one table of service, config key and repository), runs openapi-typescript and orval, and writes `src/api/<service>/schema.d.ts` and `src/api/<service>/generated/`. Nothing downloaded or generated is committed.

To bump a pin:

1. Choose a commit **on the backend's `main` branch** (so the matching container image, `ghcr.io/team6083/partbook:sha-<first 7 characters>` or `ghcr.io/team6083/procurement-hub:sha-...`, exists for the end-to-end tests). ScanTally has no image there: after changing its pin, check `e2e/support/scantally.ts`, which fakes its answers, against the new contract.
2. Open a pull request that changes only the SHA (plus the code the new contract needs).
3. Let CI's typecheck show what broke, and fix it. Run the e2e tests (label `e2e`).

## Design rules

SupplyHub is one designed app, not several backends side by side. Backends are an implementation detail.

- **The UI never names a backend system.** Users see objects and tasks (parts, companies, purchase orders, stock). No visible string, error message or page may say "partbook", "procurement-hub" or "the inventory system". The only exception is the build list in the footer, which names each service as it is called ("partbook API"); a test of the locale files enforces this.
- **One main page per object.** A part has one page, a company has one page. What each backend knows about the object is a section on that page: the part page shows catalog data and later stock and purchasing history; the company page shows company data (the purchasing status and notes among its facts) and vendor orders. A new backend adds sections to existing pages before it adds pages.
- **Access is per section.** A section whose backend denies the user (its `GET /me` says `allowed: false`, or answers 403 `missing_role` or `forbidden`; see [Optional backends](#optional-backends) for what else counts as denied) hides itself and the rest of the page still shows (`BackendSection`). Only when the page's *primary* data is denied (the part itself on the part page, the company itself on the company page, the main list on a list page) does the whole page show the no-access page. Another `/me` failure shows an error with a retry in the affected section, or the page when it is primary. Write actions in a section appear only when that section's backend says the user may write (`useCanWrite`).
- **Navigation is by object or task, not by system.** Entries are flat top-level links: Parts, Companies, Purchasing, Admin (system admins). Purchasing is one section with URL-routed tabs: Batches, To purchase (purchasers), Vendor orders, Receiving (those who may receive, and system admins; also current on deliveries); it is current on all their pages and on the batch, order and delivery pages. Reference rates are a page every purchasing user may read: system admins reach it under Admin (with role mappings), purchasers from the Vendor orders tab. A nav group (a menu) is only for admin-style sets of pages, never one per backend. An entry is hidden when the backend of that entry's primary data denied the user (another failure keeps it, so its page can show the error). Admin is also hidden without the role that opens it, so it shows only once that backend's `GET /me` has answered.
- **The home page** starts with the global search, whose text is in the URL (`/?q=`); its results replace the rest of the page while there is text. Below it, for those the catalog grants, are links to the part list by top-level category (the first eight, the rest behind "Show more") and one to all parts, for finding a part without knowing its name. It then lists the user's tasks as one list, each row with its link and kind, then their teams. On the part list, a chosen category with subcategories shows them the same way under its path, so one can go on down without the tree.
- **Global search** (`src/features/search/`) covers every list with a server-side `q` (parts, companies, batches, vendor orders, deliveries), each asked only when its backend grants the user (deliveries: only those who see receiving); variants are rows of their own there, so a SKU finds the variant that has it; elsewhere than the home page it is a dialog over the current page. The header button, `/` and Ctrl/Cmd+K focus or open it. A new backend with a searchable list adds a section there.
- **Variants are listed under their template part.** The part list has one row per template part, which counts its variants (and how many match the search and filters) and links to the list of just those (`variantOf`). Rows of their own for variants are a choice in the filter panel (`variants=separate`).
- **Tables on phones.** Below `md` a `DataTable` row is a card, and a `secondary` column cannot be seen there: outside links and what identifies a record (vendor, part number) are never `secondary`. A cell without a value returns `null` (with `emptyCell="—"` for the table), not "—", so its line leaves the card.
- **Filling a form from the catalog or a store.** A field the user has not touched is filled by the system, with what the store has before what the catalog has; a field the user has touched is never changed by it, and a differing value is shown below that field with a button to use it ("Undo" where the store's value took the place of the catalog's). This holds for every way of filling, the logic is in one place (`src/features/catalog/fillRule.ts`), and there is no overwrite prompt.
- **Control sizes.** Buttons (and icon buttons), checkboxes, checkbox cards and switches are `size="sm"`, as in the other team apps (the button of a value offered below a field is a plain `xs` text button); form fields (inputs, textareas, selects, comboboxes) keep the default size.
- **Create and edit in dialogs.** Parts and companies are created and edited in dialogs, over their list or detail page. `/parts/new` (also `?variantOf=<id>`) and `/companies/new` stay as URLs that render the list with the create dialog open. A part is created with its own fields; its parameters are set afterwards in the Parameters section of the part page (partbook allows missing required values and the page marks them). The one exception: the "New variant" dialog also asks, optionally, for the parameters the template part lists for its variants to fill in (`variantParameters`; a variant has values of its own for no others), and sends the filled ones with the new part. That list is edited in the Parameters section of the template part's page.
- **Externally managed records are read-only.** A record with `managedBy` (a part, company, manufacturer part or supplier part; its source is a git repository) is marked "Managed in git" (`ManagedBadge`, linked to its file where the page is about it) and offers no edit, status or parameter change: the app never writes it through the API. A part, company, manufacturer part or supplier part whose source is on GitHub offers "Suggest a change" instead, an edit form filled from the record's file (a manufacturer or supplier part is nested in its part's file) whose only result is a change to that file (a patch, or the new content) for the user to take to git (`src/features/catalog/Suggest*.tsx`; the file editors are `src/lib/yamlEdit.ts` with `partFile.ts`, `linkFile.ts` and `companyFile.ts` in the feature folders). It only edits what is there: adding, removing and deactivating records is done in git by hand. Each record is judged on its own: a managed part still takes new variants, manufacturer parts and supplier parts, which are managed here. No `managedBy` (also the older API) means managed here.
- **Part images are links.** The app stores and uploads no files: a part's image is an https URL on some other host, loaded without a referrer. `effectiveImages` is what is shown (a variant without its own shows its template part's); editing reads and writes the part's own `images` only. In a list of parts, once one row has an image every row keeps a thumbnail slot (`src/features/catalog/PartImage.tsx`). Parts managed in git have no images in their files, so the suggestion form has no image fields.
- **Objects link to each other across backends** (a purchase item links to its part, stock links to its part). That needs the backends to reference the same ids, so adding a backend includes checking which ids it shares with the others and how they resolve to pages.
- **People are shown by one rule.** A person from the purchasing API is named with `personName` (`src/features/people.ts`), never by `displayName` directly: it applies the person's name preference and order.
- **Code layout.** `src/api/<service>/` holds that backend's client only (generated client, mutator, mutations). `src/features/<domain>/` holds domain logic and the sections, forms and hooks of one domain (`parts`, `companies`, `batches`, `orders`, `receiving`, `teams`, `vendors`; `catalog` for the shared display helpers and reference data). A feature may use several backends. `src/pages/` holds thin route pages that compose feature sections; no folder under `features` is named after a backend. Per-backend access hooks live in `src/auth/useAccess.ts`, one entry per backend.
- **Purchasing roles are checked in one place.** `usePurchasingRoles` (`src/auth/usePurchasingRoles.ts`) answers every role question from that backend's `GET /me` (purchaser, receiver, system admin, team admin). Every purchasing page sits under `PurchasingGate` (`src/auth/PurchasingGate.tsx`), which renders, and so sends requests, only once access is granted; `RoleGuard` closes a page to the wrong role. The server stays the authority.

## Optional backends

partbook is required. `apis.procurementHub` and `apis.scantally` are optional, so a deployment can leave them out. A backend that is not configured counts as **denied**: its navigation entries, sections and actions are absent, its pages show "no access", and **no request is ever sent to it**. `/` shows the home page (my tasks and teams) when purchasing is granted and leads to `/parts` when it is denied. When purchasing access fails, `/` leads to `/parts` if the catalog is granted, and otherwise shows the error with a retry.

A 401 from an optional backend that survives a token renewal never starts a new sign-in (a missing audience would end with the whole app rejected): the request fails, so that backend's access is an error and the rest of the app works (`signInOnRefusedToken` of `createApiClient`). A renewal that itself fails does start one for the procurement-hub.

The scan-results source (ScanTally) is a read-only helper of one action, "Fill from scan results" on a new delivery. Its external API has no `GET /me`, so its access hook probes `GET /jobs?limit=1` (403 `missing_role` means denied). The probe is sent only where the action is shown: the hook is not part of `useAllBackendAccess`, which feeds the navigation. Its client starts no sign-in at all, not even when the renewal fails; the dialog shows the error.

## Adding a backend

1. **Config key**: add the service under `apis` in `src/configSchema.ts` (the schema is strict; make it optional unless the app is useless without it), `config.example.json`, `e2e/config.json`, and the docs. `scripts/csp.mjs` already opens `connect-src` for every `apis.*` origin.
2. **OpenAPI pin**: add `config.<service>Openapi` to `package.json` and a row (config key and repository) to the table in `scripts/fetch-openapi.mjs`; add a `gen:api:<service>` step to `gen:api`, and the generated paths to `.gitignore` and `eslint.config.js` ignores if they are new.
3. **orval target**: add a project to `orval.config.mjs` with its own output directory `src/api/<service>/generated/`, its own mutator, and a URL/query-key prefix `/<service>` (`baseUrl`), so query keys of different backends never collide in the shared cache.
4. **Client and mutator**: add `src/api/<service>/client.ts` and `mutator.ts` (copy partbook's; an optional backend's client is undefined when not configured, see `useOptionalApi`): the client uses `config.apis.<service>.baseUrl` over the shared token and 401 renewal (`src/api/client.ts`; an optional backend passes `signInOnRefusedToken: false`), the mutator sends through it. Register the client in `src/App.tsx` and `src/api/context.tsx`.
5. **Access**: add the backend's hook (from its own `GET /me`: 200 available and whether writes are allowed, or denied when it says `allowed: false`; 403 `missing_role`/`forbidden`, the older spelling, also denied; other errors an error state with retry) as one entry of `ACCESS_HOOKS` in `src/auth/useAccess.ts` (and of `useAllBackendAccess` when the navigation depends on it). Without the configuration the hook answers denied and asks nothing. Wrap the sections that show its data in `BackendSection`; see the design rules above for when a whole page is denied.
6. **Navigation**: add entries (with their `service`) to `NAV` in `src/components/AppFrame.tsx`; keep it flat, a nav group only for admin-style pages.
7. **Pages and sections**: put the domain logic and sections in `src/features/<domain>/` and compose them in the object's existing page in `src/pages/`.
8. Add tests for the schema, the client and the gate, and e2e coverage with the backend in `e2e/docker-compose.yml`.

## Routes

Paths are named after objects, at the top level, without a system prefix. When two systems describe the same object, SupplyHub keeps **one main screen**:

- **Companies are the main screen for vendors.** partbook owns who a company is; the company page adds the linked vendor's purchasing status, notes and orders, and lets purchasers and system admins edit the purchasing settings or make a vendor of a supplier. New vendors come only from companies. Vendors not in the company list, and companies whose name such a vendor uses, are handled by purchasers and system admins at the bottom of `/companies`; those who may also write the catalog can add such a vendor to the list, which creates the company and links the vendor to it. There is no vendor screen: do not create one; `/admin/vendors` and `/purchasing/vendors` redirect to `/companies`.
- The purchasing screens keep the paths procurement-hub's own web app uses (`/batches`, `/purchasing`, `/vendor-orders`, `/receiving`, `/deliveries`, `/admin/...`, `/teams/...`), so its old URLs can redirect to the same path.
- The purchasing pages are loaded when first shown (`lazyPage`, `src/components/lazyPage.tsx`); a page whose code cannot be fetched (after a new deployment, for one) says so and offers a reload.
- Navigation is flat by object or task, see the design rules.
- List filters, sort and search text live in the URL query string, so a search can be shared and the Back button works.

## Paged lists

The backends page lists by cursor. Every list that can grow past a page (parts search, companies, batches, vendor orders, deliveries, a company's manufacturer and supplier parts and vendor orders, a part's variants, a team's batches) shows one page of `PAGE_SIZE` rows with one pager under the table (`CursorPager`: previous and next only, since there is no total and no jumping to page N). The cursors of the pages visited are kept in order: in the URL as repeated `cursor` parameters for the lists that are a page of their own (so Back and shared links work; changing a filter or the sort rewrites the URL without them, which is the first page), and in component state (`useCursorStack`) for lists that are a section of a page. Do not add "load more" buttons to lists; only an audit timeline has one, since it is one log whose groups span pages.

## Versions and conflicts (`If-Match`)

- Every write that changes an existing resource sends `If-Match: "<version>"`, a strong quoted ETag built from the resource's own `version`: PATCH, DELETE, the parameter PUT and DELETE (the part's version) and the activate/deactivate POSTs. Never send `*` or a weak (`W/`) tag. The version is the one of the data the user is working from: the record a form or dialog was opened with, or the row a list action was taken on, and after a conflict the data loaded by Load latest. It is never read from a background refetch of the query cache.
- `writeVersioned` sends the version of this session's last write on the record instead when the caller's version is not older than the start of this session's unbroken chain of writes, so successive edits work. An older version predates someone else's change and is sent as it is (the server answers 412). A write made of several requests reports each successful step to `wrote`, its callback's second argument.
- Writes on the same record run one after another (`serial` in `src/api/versioned.ts`), so quick successive edits do not conflict with each other.
- A conflict is **any 412, or a 409 with code `version_conflict`** (`isVersionConflict`). Keep both working.
- **Load latest is mandatory after a conflict.** The form keeps what the user typed and shows "This was changed by someone else.", but every way of saving that record stays disabled until the user presses Load latest, which refetches the record, replaces the input and the version the form will send, and only then unlocks it. This holds for every write on an existing record (part fields, parameters, activate/deactivate, company, manufacturer part, supplier part). `writeVersioned` refuses to send while a record is locked (`ConflictLockedError`), `useLoadLatest` is the shared Load latest step, and nothing is ever resent automatically. New write paths must go through them.
- On a conflict: keep the form open with the user's input, refetch the data, show "This was changed by someone else." with a **Load latest** button that replaces the input with the current data. Never resend automatically.
- A successful partbook write puts the response into the cache (`setQueryData`) and invalidates the lists that show it (`src/api/partbook/mutations.ts`); do not invalidate everything.
- Every procurement-hub write, successful or not, refetches **every query of that backend, and of no other** (`useHubMutation`, `invalidateHub`): one write there changes many objects (a delivery changes orders, items and batches), and lists per mutation kept missing some. This works because every query key of a backend, generated or hand-written (`src/api/procurementHub/keys.ts`), starts with its `/<service>` prefix. New purchasing writes go through `useHubMutation`.
- 428 `if_match_required` is a bug in this app and shows the generic error.

## Errors and text

Every visible string goes through i18n (`en` and `zh-TW`, `src/i18n/locales/`); a test checks both languages have the same keys. Error codes have their own texts in `errors.json`; unknown codes show the generic message, not the server's English one. The product name is one key (`app.name`).

## Repository rules

- **Nothing organization-specific** goes into the repository: no real host names, people, team or company names, internal URLs or credentials. Use `example.org` style names in examples, docs and tests.
- Copied procurement-hub code stays close to its original so the two front ends can be merged later; do not create a shared package for it.
- The catalog screens have no delete actions, imports, audit views or category/template management unless that is a deliberate new feature. The purchasing screens have what procurement-hub's web app has.
- Do not commit downloaded or generated files, `public/config.json`, `dist/`, or local notes.
