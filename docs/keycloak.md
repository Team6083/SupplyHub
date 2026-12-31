# Keycloak setup

SupplyHub works with any OIDC provider that issues JWT access tokens; this guide uses Keycloak terms. The example origins are `https://app.example.org` (SupplyHub) and `https://sso.example.org/realms/example` (realm); replace them with your own.

SupplyHub is a static single-page app. It signs users in with Authorization Code + PKCE (S256), keeps tokens per tab in `sessionStorage` (see the security notes in [`SECURITY.md`](../SECURITY.md)), and sends one access token to every backend it talks to.

| Client | Purpose |
|---|---|
| `supplyhub-web` | The SPA. A public client that signs users in. |
| `partbook-api` | The part catalog API. It only serves as the token audience and holds partbook's client roles (`user`, `maintainer`, `admin`); nobody signs in with it. |
| `procurement-hub-api` | Only with `apis.procurementHub`: the purchasing API's audience and client roles. |
| `scantally-api` | Only with `apis.scantally`: the audience ScanTally's external API requires (its `OIDC_AUDIENCE`). |

Each backend adds its audience (one audience mapper on `supplyhub-web`) and its roles (dedicated scope). Set up only those of the backends you configure. Because one token goes to every backend, each of them receives a token the others would accept: configure only backends you trust.

## 1. Client

Create `partbook-api` with every flow switched off (Client authentication off, Standard flow off, Direct access grants off). It needs no redirect URIs.

Create the SPA client `supplyhub-web`:

| Setting | Value |
|---|---|
| Client authentication | Off (public client) |
| Standard flow | On (Authorization Code) |
| Direct access grants, Implicit flow | Off |
| Proof Key for Code Exchange (PKCE) method | `S256` |
| Valid redirect URIs | `<origin><base>auth/callback`, for example `https://app.example.org/auth/callback` (add `http://localhost:5173/auth/callback` for local development) |
| Valid post logout redirect URIs | `<origin><base>`, with the trailing slash, for example `https://app.example.org/` |
| Web origins | `https://app.example.org` |
| Use refresh tokens | On (the default) |
| **Full scope allowed** | **Off** (*Client scopes -> supplyhub-web-dedicated -> Scope*) |

Under a base path (`VITE_BASE_PATH=/supply/`) the redirect URI is `https://app.example.org/supply/auth/callback` and the post-logout URI `https://app.example.org/supply/`. Keycloak compares both literally.

The SPA requests the scope `openid profile email` (set in `config.json`). `offline_access` is never requested and the config schema rejects it.

## 2. Audience mapper

Add an **Audience** mapper to the dedicated scope of `supplyhub-web` (*Client scopes -> supplyhub-web-dedicated -> Mappers*): *Included Client Audience* = `partbook-api`, *Add to access token* on. This puts `partbook-api` in `aud`; partbook is configured with `OIDC_AUDIENCE=partbook-api`. Each optional backend needs one more audience mapper, see below.

### Name in the account menu

The account menu reads the user's name from the ID token's claims (`given_name`, `family_name`, `middle_name`, `nickname`, `name`). For the user attributes `name_preference` (`full_name` or `nickname`) and `name_order_preference` (`given_family` or `family_given`) to take effect there, each needs a **User Attribute** mapper in a client scope the SPA gets (for example the realm's `profile` scope) with *Add to ID token* on. Turn *Add to access token* on too, since backends read names from the access token. Without these mappers the order of the name is chosen from its script.

## 3. Roles

Create partbook's client roles on `partbook-api` (for example `user`, `maintainer`, `admin`) and assign each role the token should carry to the **dedicated scope** of `supplyhub-web` (*Scope -> Assign role*). With Full scope allowed off, a role that is not assigned there never appears in the token. Then grant the roles to users or groups.

partbook reads them with its role settings, for example `ALLOWED_ROLES=partbook-api:user`, `MAINTAINER_ROLES=partbook-api:maintainer`, `ADMIN_ROLES=partbook-api:admin` (the `client:role` notation). For a user without any of these roles `GET /me` answers `allowed: false` (older partbook versions: `403 missing_role`) and every other endpoint `403 missing_role`; SupplyHub shows "No access to the part catalog" for the part catalog section while the rest of the app keeps working. Maintainers and admins can change data; everyone else with access can read.

### procurement-hub (purchasing)

Create the client `procurement-hub-api` (every flow off) and add to `supplyhub-web`'s dedicated scope:

- an **Audience** mapper for `procurement-hub-api` (procurement-hub: `OIDC_AUDIENCE=procurement-hub-api`);
- a **Group Membership** mapper, *Token Claim Name* = `groups` (procurement-hub's `OIDC_GROUPS_CLAIM`), *Full group path* on, *Add to access token* on, when its role-mapping rules match groups;
- the client roles of `procurement-hub-api` (*Scope -> Assign role*), for example `user`, `admin`, `purchaser`, `receiver`.

procurement-hub is configured with, for example, `ADMIN_ROLES=procurement-hub-api:admin`, `PURCHASER_ROLES=procurement-hub-api:purchaser`, `RECEIVER_ROLES=procurement-hub-api:receiver`, `ALLOWED_ROLES=procurement-hub-api:user`, and:

- `MEMBERSHIP_SYNC_CLIENTS=supplyhub-web`: team memberships are updated only from tokens issued to the clients listed there. While procurement-hub's own web app is still in use, list both.
- `CORS_ALLOWED_ORIGINS=https://app.example.org` and `FRONTEND_URL=https://app.example.org` (links it builds; SupplyHub uses the same paths).
- `PARTBOOK_URL`, if set, must point at the same partbook as SupplyHub's `apis.partbook`: a vendor is linked to a company by its partbook id, and the company page shows the linked vendor.

A user without an allowed role gets `403 missing_role`; the purchasing entries and sections are then absent. A missing audience shows as an error on the purchasing screens, not as a new sign-in; the part catalog keeps working. Details are in procurement-hub's own `docs/keycloak.md` and `docs/configuration.md`.

### ScanTally (scan results)

**ScanTally's API does not support CORS yet**, so a browser on another origin cannot call it. Leave `apis.scantally` out until it does, or serve it through a proxy that adds the CORS headers for the SupplyHub origin (answering preflight requests, which carry no token, and allowing the `Authorization` header).

SupplyHub calls its external API with the signed-in user's token, so that token needs what a ScanTally API client needs:

- an **Audience** mapper on `supplyhub-web` for `scantally-api` (the value of ScanTally's `OIDC_AUDIENCE`; create that client with every flow off);
- a role listed in ScanTally's `API_READ_ROLES`, for example the client role `inventory-api-read` of its console client (`API_READ_ROLES=scantally-console:inventory-api-read`), assigned to `supplyhub-web`'s dedicated scope and granted to the users who fill deliveries from scan results.

ScanTally must use the same realm (`OIDC_ISSUER`). The role lets its holder read every job the external API serves; SupplyHub offers closed ones only and never writes. A user without the role does not see the action. See ScanTally's `docs/oidc-keycloak.md`.

## 4. Token lifetimes

- **Access token lifespan: 5 minutes.** The SPA renews in the background with the refresh token (no iframe), also after a reload that finds the access token expired. When Keycloak refuses the renewal (an OAuth error such as `invalid_grant`) or there is no refresh token, it signs in again once, never in a loop. When the renewal fails for a passing reason (no network, for example right after the computer wakes up, a timeout, a 5xx or a proxy's error page, `server_error`, `temporarily_unavailable` or `unknown_error`), it does not redirect: the page stays as it is, and it retries when the browser is back online and at growing intervals (5 to 60 seconds).
- **Refresh token rotation on** (*Revoke Refresh Token* on, *Refresh Token Max Reuse* = 0).
- No `offline_access`.
- Idle time is governed by the realm's **SSO Session Idle** and **SSO Session Max**.

## 5. CORS on the backends

The browser calls each backend directly, so each backend's CORS setting must list the SupplyHub origin. For partbook and procurement-hub set `CORS_ALLOWED_ORIGINS=https://app.example.org` (exact origins, no path or trailing slash). Without it, the browser blocks every call. ScanTally has no such setting yet (see above).

## 6. Checking the setup

- Sign in; the account menu in the header shows your name.
- In the browser's network tab, calls to partbook carry `Authorization: Bearer ...`. Decode the token: `aud` contains `partbook-api`, and `resource_access.partbook-api.roles` lists the roles you expect.
- A 401 on every call means the audience or issuer does not match partbook's `OIDC_AUDIENCE` / `OIDC_ISSUER`; `allowed: false` from `GET /me` or a 403 `missing_role` means the role is not in the token (check section 3).
- With purchasing: `aud` also contains `procurement-hub-api`, `resource_access.procurement-hub-api.roles` lists the roles, and `groups` is present if role-mapping rules use it.
- With scan results: `aud` also contains `scantally-api` and the token carries the API read role. A missing audience shows as an error in the dialog, not as a new sign-in.
