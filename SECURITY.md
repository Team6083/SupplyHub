# Security policy

## Supported versions

Only the latest release and the current `main` branch receive security fixes.

## Reporting a vulnerability

Please **do not** open a public issue for a security problem. Report it privately through GitHub's private vulnerability reporting for this repository (the "Security" tab, "Report a vulnerability").

Include what you can of:

- the affected version or commit;
- steps to reproduce, or a proof of concept;
- the impact you expect (for example token exposure or a way around the access checks).

We aim to acknowledge a report within a few working days, keep you informed while we investigate, and credit you in the advisory unless you prefer otherwise. Please give us a reasonable time to release a fix before disclosing the issue.

## Scope

In scope: the SPA in this repository, its build scripts, its generated headers (`_headers`) and the CI workflows in `.github/`.

Out of scope: vulnerabilities in a deployment's own configuration (an OIDC provider or backend set up insecurely), in the backends themselves (report those to their repositories), and findings that need an already compromised account or browser.

## Security design notes

- Every authorization decision is made by the backends; the SPA only hides actions the user cannot take. A 403 on a write is shown as an error.
- Sign-in is Authorization Code + PKCE (S256). Refresh tokens are used for renewal, `offline_access` is never requested (the config schema rejects it), and when the API keeps rejecting fresh tokens the app signs in again at most once per minute, so redirects cannot loop.
- Access and refresh tokens are kept in `sessionStorage`, so a reload does not go through the identity provider. The trade-off: script injected into the page could read them. What limits this: they are kept per tab (a duplicated tab drops its copy and signs in itself), they are removed at sign-out, access tokens are short-lived, and the CSP limits which scripts run. Where the browser has no Web Locks (plain http other than localhost) or no usable storage, they stay in memory.
- The runtime config is validated with a strict schema; an invalid `config.json` stops the app before anything else starts.
- The deployed CSP starts from `default-src 'none'`; `connect-src` allows only the site, the configured backends, the OIDC authority and Cloudflare Web Analytics. `style-src 'unsafe-inline'` is needed by the UI library's runtime styles. Links to URLs typed by users are only made for http(s) addresses and open with `rel="noopener noreferrer"`.
- No secrets are in the repository or in the build: the SPA is a public client.
- Dependabot proposes weekly updates for npm and GitHub Actions; CI runs on every pull request with read-only permissions.
