# Keycloak setup

SupplyHub works with any OIDC provider that issues JWT access tokens; this guide uses Keycloak terms. The example origins are `https://app.example.org` (SupplyHub) and `https://sso.example.org/realms/example` (realm); replace them with your own.

SupplyHub is a static single-page app. It signs users in with Authorization Code + PKCE (S256), keeps tokens per tab in `sessionStorage` (see the security notes in [`SECURITY.md`](../SECURITY.md)), and sends one access token to every backend it talks to.

| Client | Purpose |
|---|---|
| `supplyhub-web` | The SPA. A public client that signs users in. |
| `partbook-api` | The part catalog API. It only serves as the token audience and holds partbook's client roles (`user`, `maintainer`, `admin`); nobody signs in with it. |

Each backend adds one API client (the audience) and one audience mapper on `supplyhub-web`; in this version there is only `partbook-api`.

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

Add an **Audience** mapper to the dedicated scope of `supplyhub-web` (*Client scopes -> supplyhub-web-dedicated -> Mappers*): *Included Client Audience* = `partbook-api`, *Add to access token* on. This puts `partbook-api` in `aud`; partbook is configured with `OIDC_AUDIENCE=partbook-api`. When a backend is added later, add one more audience mapper for its API client.

## 3. Roles

Create partbook's client roles on `partbook-api` (for example `user`, `maintainer`, `admin`) and assign each role the token should carry to the **dedicated scope** of `supplyhub-web` (*Scope -> Assign role*). With Full scope allowed off, a role that is not assigned there never appears in the token. Then grant the roles to users or groups.

partbook reads them with its role settings, for example `ALLOWED_ROLES=partbook-api:user`, `MAINTAINER_ROLES=partbook-api:maintainer`, `ADMIN_ROLES=partbook-api:admin` (the `client:role` notation). For a user without any of these roles `GET /me` answers `allowed: false` (older partbook versions: `403 missing_role`) and every other endpoint `403 missing_role`; SupplyHub shows "No access to the part catalog" for the part catalog section while the rest of the app keeps working. Maintainers and admins can change data; everyone else with access can read.

## 4. Token lifetimes

- **Access token lifespan: 5 minutes.** The SPA renews in the background with the refresh token (no iframe), also after a reload that finds the access token expired; when renewal fails it signs in again once, never in a loop.
- **Refresh token rotation on** (*Revoke Refresh Token* on, *Refresh Token Max Reuse* = 0).
- No `offline_access`.
- Idle time is governed by the realm's **SSO Session Idle** and **SSO Session Max**.

## 5. CORS on the backends

The browser calls each backend directly, so each backend's CORS setting must list the SupplyHub origin. For partbook set `CORS_ALLOWED_ORIGINS=https://app.example.org` (exact origins, no path or trailing slash). Without it, the browser blocks every call.

## 6. Checking the setup

- Sign in; the account menu in the header shows your name.
- In the browser's network tab, calls to partbook carry `Authorization: Bearer ...`. Decode the token: `aud` contains `partbook-api`, and `resource_access.partbook-api.roles` lists the roles you expect.
- A 401 on every call means the audience or issuer does not match partbook's `OIDC_AUDIENCE` / `OIDC_ISSUER`; `allowed: false` from `GET /me` or a 403 `missing_role` means the role is not in the token (check section 3).
