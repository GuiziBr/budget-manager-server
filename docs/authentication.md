# Authentication & Authorization

Status: **implemented in `development`** (backend). The frontend (Next.js on Vercel) is not part of this repository. The approach was validated in a spike and then by the e2e suite (see [Validation](#validation)). This document is the contract for both the backend and the frontend.

Decisions are recorded in [ADR-007](architecture-decisions.md#adr-007-authentication-with-better-auth-hosted-in-the-nestjs-server) (authentication) and [ADR-008](architecture-decisions.md#adr-008-lookup-tables-are-global-with-admin-only-writes) (lookup tables and roles). Open points are in [section 10](#10-open-points).

---

## 1. Requirements

| Question | Answer |
|---|---|
| Single or multi-user? | **Multi-user.** Every user sees and changes only their own budget data. |
| Mechanism | **Cookie-based, server-side sessions**, issued by [Better Auth](https://github.com/better-auth/better-auth) running inside this NestJS server. |
| Which endpoints are protected? | **All of them.** There is no public data surface. The only routes reachable without a session are sign-in under `/api/auth/*` and the owner's user-management API under `/admin/*`, which has its own API-key check ([section 3.1](#31-user-management-admin-api)). |
| How are users created? | **Only by the owner, through an admin API called manually** (curl or Postman). There is **no public sign-up** and no sign-up page in the frontend. |
| Sign-in method (phase 1) | Email + password. |
| Roles | Two: `user` (default) and `admin`. An admin is a normal user for budget data and **additionally can create, update and delete lookup-table records** (Category, PaymentType, Bank, Store). See [section 4.3](#43-roles). |
| Planned later | MFA, passkeys, self-service password reset, magic link, social login. Future scope, undated ([section 8](#8-roadmap)). |

## 2. Architecture

```
Browser ──► Next.js (Vercel)  ──── rewrites ───►  NestJS API  ──►  PostgreSQL
            app.example.com        /api/auth/*       global AuthGuard   users, sessions,
                                   /api/backend/*    + userId scoping   accounts, + budget data
                                                     + @Roles on lookups

Owner (curl/Postman) ──x-admin-api-key──► NestJS /admin/users
```

- **The NestJS server owns authentication.** Users, sessions and credentials live in the same PostgreSQL database as the budget data, so every user-owned table can reference `users.id` with a real foreign key.
- **The browser only talks to the Next.js origin.** Next.js forwards auth and API calls to NestJS using `rewrites()` (see [Frontend integration](#5-frontend-integration)). The session cookie is therefore **first-party** to the frontend domain, which avoids third-party and cross-site cookie problems.
- **The session cookie is `HttpOnly`**, so JavaScript cannot read it, and nothing is stored in `localStorage`. Better Auth's sign-in and get-session **response bodies also contain the session `token`**, which JavaScript can read. The frontend must ignore it: never store, log or forward it. The backend does not strip it, so this is a frontend rule. An XSS bug could still make same-origin requests as the signed-in user, so XSS prevention (CSP, no unsafe HTML) remains required.
- **Sessions are stored in the database**, so sign-out and password-change revocation take effect immediately (unlike stateless JWTs).
- **Fail closed.** A global NestJS guard (`AuthGuard`) is registered for the whole app. A new controller is protected automatically. Public access is opt-in per route with `@AllowAnonymous()` and is used only for the admin API (which has its own key guard) and for `GET /health` (see [APIs/health.md](APIs/health.md)), which returns no user or budget data.

Stack: `better-auth` (core, Prisma adapter, `admin` plugin) and `@thallesp/nestjs-better-auth` (NestJS module, global guard, `@Session()` and role decorators). Better Auth's tables are managed by Prisma migrations in this repository.

## 3. Auth endpoints

### 3.0 Sign-in and session (served by Better Auth)

Per-route reference: [APIs/auth.md](APIs/auth.md).

Mounted under `/api/auth` on the NestJS server. Browser calls must come from a [trusted origin](#6-configuration) (the `Origin` header is checked).

**Public sign-up is disabled** (`emailAndPassword.disableSignUp: true`): `POST /api/auth/sign-up/email` is rejected with `400` `{ code: "EMAIL_PASSWORD_SIGN_UP_DISABLED" }`. The frontend must not offer a sign-up form. **Better Auth's own admin routes (`/api/auth/admin/*`) must not be reachable over HTTP by any user session, admins included.** By default the plugin's `admin` role may call `impersonate-user`, `set-role`, `set-user-password`, `list-users` and more, which would let a lookup-editing admin read other users' budget data or take over accounts. The project must therefore:
1. Define custom access control for the plugin in which the `admin` and `user` roles have **no** `user` or `session` permissions (the roles exist only so `users.role` can drive the lookup check), and
2. As defense in depth, reject `/api/auth/admin/*` with `404` in a Nest middleware that runs before the Better Auth handler.

The owner's admin API ([3.1](#31-user-management-admin-api)) is the only supported way to manage users.

Behaviour of the routes (verified in the spike and the e2e suite; sign-up is closed in the shipped design):

| Method | Route | Purpose | Success | Failure |
|---|---|---|---|---|
| POST | `/api/auth/sign-up/email` | **Disabled.** | | `400` `EMAIL_PASSWORD_SIGN_UP_DISABLED` |
| POST | `/api/auth/sign-in/email` | Body `{ email, password }`. Sets the session cookie. | `200` `{ redirect: false, token, user }` | `401` `{ message, code: "INVALID_EMAIL_OR_PASSWORD" }` |
| GET | `/api/auth/get-session` | Current session and user | `200` `{ session, user }` | |
| GET | `/api/auth/ok` | Liveness of the auth handler | `200` | |

Provided by Better Auth, to be confirmed against its generated reference when building the frontend (the frontend should use the typed `authClient` rather than calling these by hand):

| Route | Purpose |
|---|---|
| `POST /api/auth/sign-out` | Invalidate the current session |
| `POST /api/auth/change-password` | Change own password. The frontend sends `revokeOtherSessions: true` so other sessions are signed out. |
| `GET /api/auth/list-sessions`, `POST /api/auth/revoke-session`, `POST /api/auth/revoke-other-sessions` | Session management UI |

Not available in phase 1: self-service password reset (`request-password-reset`, `reset-password`) and email verification. They need an email provider and are future scope. A user who forgets their password asks the owner, who resets it through the admin API.

User shape returned to the client:

| Field | Type | Notes |
|---|---|---|
| `id` | uuid | |
| `name` | string | |
| `email` | string | unique, stored lower-cased |
| `emailVerified` | boolean | always `false` in phase 1 (verification is not used) |
| `image` | string \| null | |
| `role` | `"user"` \| `"admin"` | use it to show or hide lookup-editing screens |
| `createdAt`, `updatedAt` | date | |

`externalUserId` (see [4.4](#44-external-spend-api-mapping)) is server-side only: the field is declared with `returned: false`, so it never appears in sign-in or session responses. Server code reads it from the `users` table by `userId` (not from the session object).

Session shape: `{ id, userId, token, expiresAt, ipAddress, userAgent, createdAt, updatedAt }`. Session lifetime is **7 days** (Better Auth default).

### 3.1 User management (admin API)

Per-route reference: [APIs/admin-users.md](APIs/admin-users.md).

Because there is no sign-up page, the owner manages users by calling a small admin API directly. It is a NestJS controller in this repository that runs the operations **server-side, without any user session**:

| Operation | How it is done |
|---|---|
| Create user | `auth.api.createUser(...)` from the `admin` plugin. Called server-side with no request headers, the plugin skips its permission check, so it works while public sign-up is disabled. The plugin reports a duplicate email as `400`, so the service checks the email first and answers `409` (a lost race is also mapped to `409`). `externalUserId` is passed through the plugin's `data` field. |
| Set role | `(await auth.$context).internalAdapter.updateUser(id, { role })`. The plugin's `setRole` endpoint is **not** used: it requires headers and an admin session. |
| Set `name` / `externalUserId` | `internalAdapter.updateUser(id, { ... })`. |
| Reset password | `ctx.password.hash(newPassword)` then `internalAdapter.updatePassword(id, hash)` (creating the credential account if missing), then `internalAdapter.deleteUserSessions(id)` (`deleteSessions` takes session tokens, not a user id). The plugin's `setUserPassword` endpoint is **not** used, for the same reason. |

Because these run in-process behind `AdminApiKeyGuard`, no user session can authorize them, and the HTTP routes of the plugin stay blocked ([3.0](#30-sign-in-and-session-served-by-better-auth)).

**Authentication:** a static secret in the `x-admin-api-key` header, compared in constant time against the `ADMIN_API_KEY` env var. The routes are marked `@AllowAnonymous()` so the session guard does not apply, and use their own guard instead. A missing or wrong key returns `401`. The key is a server secret: it must never be put in the frontend, in `NEXT_PUBLIC_*` variables or in git. The `admin` **role** is unrelated to this key: the role only grants lookup editing, and no user session can call `/admin/*`.

**Calling it:** call the API host directly (curl, Postman), not through the Next.js proxy. The proxy rewrites `/api/backend/*` to the API root, so `/api/backend/admin/*` would also reach these routes and only the key would protect them.

| Method | Route | Purpose | Success | Failure |
|---|---|---|---|---|
| POST | `/admin/users` | Create a user. Body `{ name, email, password, role?, externalUserId? }`. `role` defaults to `"user"`. Creates a credential account. Does not create a session. | `201` user | `400` invalid body or weak password, `401`, `409` email already exists |
| GET | `/admin/users` | List users: `id`, `name`, `email`, `role`, `externalUserId`, `createdAt`. No pagination (few users). Never returns password hashes. | `200` `User[]` | `401` |
| PATCH | `/admin/users/:id` | Update `name`, `role` and/or `externalUserId` (at least one field). | `200` user | `400`, `401`, `404` |
| PATCH | `/admin/users/:id/password` | Set a new password and revoke all of that user's sessions. Used for manual password resets. Body `{ password }`. | `204` | `400`, `401`, `404` |

There is **no endpoint to delete or ban a user** in this version. A user who must lose access can have their password changed to a random value (which also revokes their sessions). Deletion and banning are future scope ([section 8](#8-roadmap)).

Example:

```bash
curl -X POST https://api.example.com/admin/users \
  -H "x-admin-api-key: $ADMIN_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{ "name": "Ana", "email": "ana@example.com", "password": "a-long-random-passphrase" }'
```

Rules:
- Passwords: minimum 8 characters (Better Auth default). Generate long random ones and hand them over out of band. Users can change their own password after signing in.
- Email is the unique login identifier and is stored lower-cased.
- The first admin is created with `"role": "admin"` in this same call. In development the seed script creates one ([section 4.5](#45-seed-data)).
- All routes follow the standard error contract in [APIs/api-reference.md](APIs/api-reference.md#error-responses) and use the same Zod validation as other controllers.
- Rate limiting is a per-caller in-memory limit inside `AdminApiKeyGuard` (20 requests per minute per TCP peer, `429` beyond that). Every call is logged (action and target user id, never the password or the key).

### Session cookie

| Property | Value |
|---|---|
| Name | `better-auth.session_token` (prefixed `__Secure-` automatically over HTTPS) |
| Flags | `HttpOnly`, `Secure` (HTTPS), `SameSite=Lax`, `Path=/` |
| Scope | The frontend's own domain, thanks to the proxy |

## 4. Authorization rules (backend)

Authentication answers "who is this"; authorization here means **"this user may only touch their own budget data, and only admins edit lookups."**

### 4.1 Every request is authenticated

No cookie, an invalid cookie or an expired session returns `401` before any controller code runs.

### 4.2 Tenancy: users only see their own data

1. **Controllers receive the user from the session** (`@Session()` decorator) and pass `userId` to the service. **The client never sends a `userId`**: a `userId` in a request body or query string is ignored or rejected.
2. **Every user-owned table gets a `user_id` column** (`NOT NULL`, FK to `users.id`) and every repository query filters on it together with `deletedAt: null`. A missed filter leaks data across users, so each domain needs a cross-tenant test (user B cannot read, update or delete user A's record).
3. **Another user's record is reported as `404`, never `403`**, so identifiers cannot be probed. Services already throw `NotFoundException` when `findById` returns nothing, so scoping the repository by `userId` gives this behaviour for free.
4. **Uniqueness is per user** where it exists today: one budget period per `(user_id, year, month)` (the partial unique index includes `user_id`). Child rows inherit ownership through their parent but also carry `user_id` so queries filter directly.
5. **Derived data stays per user.** The envelope spend call and its in-memory cache are keyed by user and month ([4.4](#44-external-spend-api-mapping)). Opening a period, generating recurring and installment rows, and auto-allocating envelopes all run for the requesting user only.

User-owned tables (get `user_id`): `budget_periods`, `budget_envelopes`, `expenses`, `installment_groups`, `recurring_expenses`, `incomes`.

An admin is subject to exactly the same rules: they see only their own budget data.

### 4.3 Roles

| Role | Budget data | Lookup tables (Category, PaymentType, Bank, Store) | Admin API |
|---|---|---|---|
| `user` (default) | Own data only | Read | No |
| `admin` | Own data only | Read **and** create / update / delete | No |

- The four lookup tables are **global**: one shared set, no `user_id`. Every signed-in user reads them (for example to fill dropdowns). See [ADR-008](architecture-decisions.md#adr-008-lookup-tables-are-global-with-admin-only-writes).
- `POST`, `PATCH` and `DELETE` on `/categories`, `/payment-types`, `/banks` and `/stores` require the `admin` role, enforced by the guard's roles check (`@Roles(["admin"])`). A signed-in non-admin gets **`403`**. `GET` routes stay open to any signed-in user.
- Role is stored in `users.role` (Better Auth `admin` plugin, default `"user"`) and changed only through the admin API. The role is read from the session user on every request.
- Existing lookup business rules are unchanged: names unique ignoring case (now globally), and deletion is rejected with `409` while the row has **active** references (see below).

**Lookup deletion and other users' data.** Today `DELETE` on a lookup is rejected with `409` while it is referenced by an active recurring expense, or by an expense or budget envelope in the current or a future budget period; past-period references do not block and keep their link (soft delete). This check is not scoped by user and **must stay that way**: because lookups are shared, it has to look at every user's rows, otherwise an admin could delete a category another user still uses. This was confirmed in `prisma-category.repository.ts` (and the bank, store and payment-type repositories use the same guard).

### 4.4 External spend API mapping

Each user has an optional `users.external_user_id` (nullable string, stored as a Better Auth `additionalFields` entry that is never accepted from the client). The owner sets it through the admin API.

- When calling the external expense server for a user, the server sends that user's `external_user_id`.
- A user with no `external_user_id` gets `spentAmount: null` and `spendUpdatedAt: null`, exactly like when the external API is unavailable ([OQ-007](open-questions.md)).
- The spend cache key becomes `userId + externalUserId + year-month`. Because the mapping is part of the key, changing a user's `external_user_id` makes old entries unreachable (they are never reused for the new mapping, even for past periods that are otherwise cached for the process lifetime), and a response still in flight for the old mapping can only be stored under the old key. Entries for old mappings are bounded by the existing cache and disappear on restart.
- The `EXPENSE_API_USER_ID` env var is removed. `EXPENSE_API_URL` and `EXPENSE_API_KEY` stay.

### 4.5 Seed data

- Lookup seed rows stay global and unchanged.
- The dev seed script creates **one dev-only admin user** (credentials from the seed environment, documented next to the seed script) and attaches all seeded budget data to it. When `SEED_REGULAR_USER_EMAIL` / `SEED_REGULAR_USER_PASSWORD` are set it also creates a **regular user** (role `user`) that owns its own identical copy of the data (row ids are derived per user). It keeps refusing to run when `NODE_ENV=production`.
- Existing dev data has no owner. Since the application is **not in production yet, there is no backfill**: development databases are reset and re-seeded when the `user_id` migration is applied (the migration adds `user_id NOT NULL` to empty tables).

### 4.6 Better Auth tables and soft delete

Better Auth's own tables (`users`, `sessions`, `accounts`, `verifications`) are an **exception to the soft-delete rule**: they are managed by the library and have no `deletedAt`. Their foreign keys cascade from `users`. Because users are never deleted in this version, no budget data is orphaned.

## 5. Frontend integration

A frontend-only brief (what to build, flows, error handling, acceptance checklist, without the backend internals or admin API) is in [frontend-authentication.md](frontend-authentication.md). This section stays as the contract it is based on.

### 5.1 Proxy through Next.js

Keep the browser on one origin by rewriting to the API. In `next.config.ts`:

```ts
const API_URL = process.env.API_URL! // e.g. https://api.example.com (server-side only, not NEXT_PUBLIC)

export default {
  async rewrites() {
    return [
      { source: "/api/auth/:path*", destination: `${API_URL}/api/auth/:path*` },
      { source: "/api/backend/:path*", destination: `${API_URL}/:path*` },
    ]
  },
}
```

- Auth calls go to `/api/auth/*`. Budget calls go to `/api/backend/<existing route>` (for example `GET /api/backend/budget-periods` reaches `GET /budget-periods`). The backend has no global prefix, so the `/api/backend` prefix exists only on the frontend side.
- Do not create Next.js route handlers under `/api/auth` or `/api/backend`; they would shadow the rewrites.
- `Set-Cookie` headers pass through the rewrite unchanged.
- The frontend never calls `/admin/*`.

### 5.2 Auth client

```ts
// lib/auth-client.ts
import { createAuthClient } from "better-auth/react"

// No baseURL: it defaults to the current origin, which is correct behind the proxy.
export const authClient = createAuthClient()
```

```ts
// No sign-up: accounts are created by the owner through the admin API.
await authClient.signIn.email({ email, password })
await authClient.signOut()
await authClient.changePassword({ currentPassword, newPassword, revokeOtherSessions: true })
const { data: session } = authClient.useSession() // React hook; session.user.role is "user" | "admin"
```

When MFA or passkeys are added later, the corresponding client plugins are added here; nothing else in the app changes.

### 5.3 Calling the API

- **From the browser (client components):** `fetch("/api/backend/expenses", { credentials: "include" })`. Same-origin requests send the cookie automatically.
- **From the server (server components, route handlers, server actions):** the cookie is not sent automatically. Forward it:

```ts
import { cookies } from "next/headers"

const res = await fetch(`${process.env.API_URL}/expenses`, {
  headers: { cookie: (await cookies()).toString() },
  cache: "no-store",
})
```

### 5.4 Route protection in Next.js

- **Middleware:** do an optimistic check only (is the session cookie present?) and redirect to `/login` if not. This is a UX shortcut, not a security boundary.
- **Real enforcement is the API.** Any `401` from the API means the session is missing or expired: clear client state and redirect to `/login`.
- **Lookup editing screens:** show them only when `session.user.role === "admin"`. This is a UX choice; the API still returns `403` to non-admins.
- For pages that need the user (name, email, role), read the session with `authClient.useSession()` on the client or `GET /api/auth/get-session` with the forwarded cookie on the server.

### 5.5 Error handling

| Status | Source | Frontend behaviour |
|---|---|---|
| `401` | Any API route | Session missing or expired. Redirect to login, then return to the original page. Body: `{ "message": "Unauthorized", "statusCode": 401 }` |
| `401` + `code: "INVALID_EMAIL_OR_PASSWORD"` | `sign-in/email` | Show a generic "invalid email or password". Do not say which one is wrong. For a forgotten password, tell the user to contact the owner (no self-service reset in phase 1). |
| `403` | Lookup `POST` / `PATCH` / `DELETE` by a non-admin | Show "you don't have permission to change this". Body: `{ "message": "Insufficient permissions", "error": "Forbidden", "statusCode": 403 }` |
| `404` | API | Also returned for records owned by another user. Treat as "not found". |
| `409` | Lookup `DELETE` | The lookup is still referenced and cannot be deleted (existing behaviour). |
| `429` | Auth routes | Rate limited. Ask the user to wait. |

Auth-route errors have the shape `{ "message": string, "code": string }`. API errors keep the existing contract in [APIs/api-reference.md](APIs/api-reference.md#error-responses).

### 5.6 Local development

The frontend runs on `http://localhost:3001` (the current CORS origin). Use the same `rewrites()` locally with `API_URL=http://localhost:3002` (the Docker Compose port) so the cookie is first-party to `localhost:3001` exactly as in production.

## 6. Configuration

New backend environment variables (validated in `src/infra/env.ts`):

| Variable | Description | Example |
|---|---|---|
| `BETTER_AUTH_SECRET` | Secret used to sign cookies and encrypt sensitive values. At least 32 random characters. **Rotating it invalidates sessions.** Generate with `openssl rand -base64 32`. | `…` |
| `BETTER_AUTH_URL` | Public base URL of the auth handler **as the browser sees it**, that is the frontend origin because of the proxy. | `https://app.example.com` |
| `FRONTEND_ORIGIN` | Origin allowed to call the auth routes (`trustedOrigins` and CORS). | `https://app.example.com` |
| `ADMIN_API_KEY` | Secret for the [admin API](#31-user-management-admin-api). At least 32 random characters, different from `BETTER_AUTH_SECRET`. Server-side only. | `openssl rand -base64 32` |

Removed: `EXPENSE_API_USER_ID` (replaced by the per-user `external_user_id`, [4.4](#44-external-spend-api-mapping)).

Frontend variable: `API_URL` (server-side only) pointing at the NestJS server.

Notes:
- Production URLs and Vercel preview deployments are not decided yet ([section 10](#10-open-points)). Do not use wildcard trusted origins in production.
- The hard-coded `enableCors({ origin: "http://localhost:3001" })` in `main.ts` is replaced by `FRONTEND_ORIGIN`.

### Backend wiring (summary)

- A global `OriginGuard` (or middleware) implementing the CSRF rule in [section 7](#7-security-requirements) for all state-changing routes, and a middleware returning `404` for `/api/auth/admin/*`.
- `NestFactory.create(AppModule, { bodyParser: false })`. The Better Auth module re-adds JSON and URL-encoded body parsers for non-auth routes, and existing `ZodValidationPipe` endpoints are unaffected.
- `AuthModule.forRootAsync` registers the global guard and the `/api/auth/*` handler, using the existing `DatabaseService` (`PrismaClient`) through the Prisma adapter.
- Ids are UUIDs (`advanced.database.generateId: "uuid"`), consistent with the rest of the schema.
- `emailAndPassword: { enabled: true, disableSignUp: true }`; the `admin` plugin enabled for server-side user creation, role changes and password changes. The plugin adds `role`, `banned`, `ban_reason` and `ban_expires` columns to `users` and `impersonated_by` to `sessions` (additive; the ban columns are unused in this version).
- `user.additionalFields.externalUserId` (string, optional, `input: false`, `returned: false`).
- A NestJS `AdminUsersController` (`/admin/users`) guarded by an `AdminApiKeyGuard` that reads `ADMIN_API_KEY`.
- New Prisma models `User`, `Session`, `Account`, `Verification`, mapped to `users`, `sessions`, `accounts`, `verifications` (snake_case columns, `Timestamptz(3)`), plus `user_id` on the user-owned tables.

## 7. Security requirements

| Area | Requirement |
|---|---|
| Passwords | Hashed by Better Auth (scrypt by default). Minimum 8 characters. Never log or return password fields. |
| Transport | HTTPS only in production (`Secure` cookie). |
| CSRF | `SameSite=Lax` cookie, plus an explicit check on **every state-changing request to the API** (`POST`, `PATCH`, `PUT`, `DELETE`), not only `/api/auth/*`: the `Origin` header, when present, must equal `FRONTEND_ORIGIN` (otherwise `403`), and bodies must be `application/json`. Browsers always send `Origin` on cross-origin and same-site form posts, so a request from another subdomain is rejected; requests with no `Origin` (the Next.js server calling the API, curl) are allowed. `Lax` alone does not stop same-site subdomains. `GET` never changes state. |
| XSS | Session cookie is `HttpOnly`; never place the response-body `token` in `localStorage`, the DOM or logs. Use a strict CSP and avoid unsafe HTML. |
| Brute force | Keep Better Auth's built-in rate limiting enabled for `/api/auth/*`. Add a stricter limit on sign-in and on `/admin/*`. |
| Admin API | Public sign-up disabled; admin routes need `x-admin-api-key` (constant-time compare); the key never reaches the browser; every call is logged without secrets. Rotate the key by changing the env var. |
| Enumeration | Same error for wrong email and wrong password. With sign-up disabled, the public surface cannot be used to discover which emails exist. |
| Headers / CORS | Add `helmet`. CORS allows only `FRONTEND_ORIGIN`. |
| Secrets | `BETTER_AUTH_SECRET` and `ADMIN_API_KEY` live in the host's secret store, never in git. |
| Sessions | 7-day lifetime, revocable. A password change revokes the user's other sessions (the admin password reset revokes all of them). |
| Tenancy | Rules in [section 4](#4-authorization-rules-backend), enforced by cross-tenant tests. |
| Roles | Lookup writes enforced server-side; the frontend check is only cosmetic. |
| Logging | Log auth failures at `warn` without credentials or tokens. |

## 8. Roadmap

Each step below is **future scope with no date**. All are opt-in additions: add a plugin to the server and client config, regenerate the Better Auth schema, apply an additive Prisma migration. The guard, session, roles and `userId` scoping do not change.

| Step | Scope | Notes |
|---|---|---|
| **Phase 1 (this spec)** | Email + password sign-in, owner-created users via the admin API, sessions, global guard, tenancy, `user` / `admin` roles | No email provider needed. |
| MFA | TOTP authenticator app plus backup codes (`twoFactor` plugin) | After password sign-in the client is redirected to a `/2fa` step. |
| Passkeys | `@better-auth/passkey` (WebAuthn) | Credentials are bound to a relying-party ID (the domain). **Decide the production domain before users register passkeys**, otherwise they must re-register. |
| Email-based features | Self-service password reset, email verification, magic link | Need an email provider (OQ-012). |
| User lifecycle | Ban / unban and deleting a user, with a rule for their data | Needs a decision on data retention (OQ-014). |
| Other | Social login, an admin UI | Optional. |

## 9. Out of scope

- Roles and permissions beyond `user` and `admin`.
- Sharing a budget between users (household or partner access), or an admin viewing other users' budget data.
- Public or self-service sign-up, and an admin UI for managing users (the owner uses the API).
- Public API keys or machine-to-machine access for end users.
- Single sign-on for enterprise identity providers.
- Per-user custom lookup values (categories, banks, stores); lookups are global and admin-managed. This can be revisited later by adding a nullable `user_id` to the lookups.
- Account deletion, ban and data export flows.

## 10. Open points

| Id | Topic | State |
|---|---|---|
| OQ-015 | Production URLs and Vercel preview deployments (sets `FRONTEND_ORIGIN`, `BETTER_AUTH_URL`, trusted origins) | Open, to be defined before the first deployment. |
| OQ-012 | Email provider | Future scope, only needed for the email-based features in [section 8](#8-roadmap). |
| OQ-014 | User deletion and ban | Deferred, not in this version. |

## Validation

Validated first in a spike branch against this repository's stack: Prisma 7.10 with `@prisma/adapter-pg`, NestJS 12, webpack build on Node 26, `better-auth` 1.7 and `@thallesp/nestjs-better-auth` 2.8.

- The Prisma adapter accepts the existing `DatabaseService` (a `PrismaClient` subclass); UUID ids work with `generateId: "uuid"`.
- Both packages are ESM-only and load correctly in the CommonJS webpack build.
- Without a cookie every existing route returns `401`; with a valid session they return their normal responses. `ZodValidationPipe` bodies still validate after disabling Nest's body parser.
- Sign-up, sign-in (including a wrong-password `401`) and `get-session` behave as documented above; the session cookie is `HttpOnly`. Sign-up was open in the spike.

Validated by the e2e suite of the admin users API (`test/admin-users.e2e-spec.ts`, `test/auth-session.e2e-spec.ts`, `test/auth-rate-limit.e2e-spec.ts`; real Nest app and PostgreSQL, plain HTTP):

- `disableSignUp` together with the `admin` plugin's server-side `createUser`; `auth.$context` (`internalAdapter`, `password.hash`) for role, name, `externalUserId` and password changes, including revoking sessions.
- Custom access control: `/api/auth/admin/*` returns `404` (middleware), and the `/admin/*` routes cannot be reached with any session, an `admin` one included.
- `returned: false` and `additionalFields` for `externalUserId`: absent from sign-in and `get-session` responses.
- `@Roles(["admin"])` against the plugin's `role` field (`test/lookup-roles.e2e-spec.ts`): a plain user gets `403` on lookup writes, an admin can write, and a change to `users.role` applies on the next request. The `403` body is `{ "message": "Insufficient permissions", "error": "Forbidden", "statusCode": 403 }`.
- Sign-in cookie is `HttpOnly`, `SameSite=Lax`, `Path=/`; `get-session`, authenticated `200`, sign-out, same-origin POST through the origin guard, `403` for a foreign origin, `415` for a non-JSON body, and the sign-in rate limit (`429`).

Not yet validated (taken from Better Auth's documentation and source, to be confirmed at first deployment): the `Secure` flag and `__Secure-` cookie prefix over HTTPS; the `twoFactor` and passkey plugin migrations; behaviour through the Vercel proxy; the Docker dev server.
