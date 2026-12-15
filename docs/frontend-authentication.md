# Frontend authentication guide

How to build sign-in, session handling and route protection in the Next.js app (Vercel) against this API. This is the frontend's brief: it only covers what the frontend does. The full server contract is [authentication.md](authentication.md), and per-route details are in [APIs/auth.md](APIs/auth.md).

## 1. What you are building

| Feature | In scope |
|---|---|
| Login page (email + password) | Yes |
| Sign out | Yes |
| Change password (signed-in user) | Yes |
| Active sessions screen (list, revoke) | Optional |
| Route protection and session expiry handling | Yes |
| Role-based UI (show lookup editing only to admins) | Yes |
| **Sign-up page** | **No.** There is no public sign-up. The server rejects it. |
| **Forgot / reset password, email verification** | **No** (future). Tell the user to contact the owner. |
| **User management** | **No.** The frontend never calls `/admin/*` and never holds the admin key. |

## 2. How it fits together

```
Browser ──► Next.js (app.example.com) ── rewrites ──► NestJS API
              /api/auth/*      ──►  /api/auth/*   (sign-in, session, ...)
              /api/backend/*   ──►  /*            (budget and lookup APIs)
```

- The browser talks **only to the Next.js origin**. Next.js rewrites to the API, so the session cookie is **first-party** to your domain. Never call the API host directly from the browser (that would need cross-site cookies, which this design avoids).
- The session is an `HttpOnly` cookie set by the API (`better-auth.session_token`, `__Secure-` prefixed over HTTPS, `SameSite=Lax`, 7 days). JavaScript cannot read it, and you store nothing in `localStorage`.
- The server holds sessions in its database, so sign-out and password changes take effect immediately.

## 3. Setup

### 3.1 Environment

| Variable | Where | Value |
|---|---|---|
| `API_URL` | Server-side only (not `NEXT_PUBLIC_*`) | The NestJS server, e.g. `https://api.example.com`; locally `http://localhost:3002` |

The API must be configured with `FRONTEND_ORIGIN` and `BETTER_AUTH_URL` equal to your public origin (locally `http://localhost:3001`). Production URLs and Vercel preview deployments are not decided yet (OQ-015): until they are, sign-in only works from the one configured origin.

### 3.2 Rewrites

```ts
// next.config.ts
const API_URL = process.env.API_URL!

export default {
  async rewrites() {
    return [
      { source: "/api/auth/:path*", destination: `${API_URL}/api/auth/:path*` },
      { source: "/api/backend/:path*", destination: `${API_URL}/:path*` },
    ]
  },
}
```

- `GET /api/backend/budget-periods` reaches `GET /budget-periods`. The API has no prefix of its own.
- Do **not** create Next.js route handlers under `/api/auth` or `/api/backend`; they would shadow the rewrites.
- `Set-Cookie` passes through the rewrite unchanged.

### 3.3 Auth client

```ts
// lib/auth-client.ts
import { createAuthClient } from "better-auth/react"

// No baseURL: it defaults to the current origin, which is correct behind the rewrites.
export const authClient = createAuthClient()
```

Use `authClient` for all auth calls instead of hand-written `fetch`.

## 4. Flows

### 4.1 Sign in

```ts
const { data, error } = await authClient.signIn.email({ email, password })
```

- Success: the cookie is set. Redirect to the originally requested page (or the home page).
- `error.code === "INVALID_EMAIL_OR_PASSWORD"` (`401`): show one generic message, "Invalid email or password". Never say which one is wrong.
- `429`: too many attempts (the sign-in limit is 5 per minute). Ask the user to wait and try again. Until the backend adds trusted-proxy handling, all users behind your Next.js rewrite share that limit, so expect it to trip sooner than you would think in production.
- Add a note under the form for forgotten passwords: "Contact the administrator to reset your password."
- **Ignore the `token` in the response body.** The cookie is the session. Never store, log or forward the token.

### 4.2 Read the session

- **Client components:** `const { data: session, isPending } = authClient.useSession()`.
- **Server components, route handlers, server actions:** call the API with the user's cookie forwarded (see 5.2) and read `GET /api/auth/get-session`. Without a session it answers `200` with `null` (not `401`).

Session user: `id`, `name`, `email`, `emailVerified` (always `false`, ignore it), `image`, `role` (`"user"` or `"admin"`), `createdAt`, `updatedAt`. There is no `externalUserId`; it never reaches the client.

### 4.3 Sign out

```ts
await authClient.signOut()
// then clear any client-side caches (React Query, SWR, stores) and go to /login
```

Clear cached data on sign out so the next user on the same browser never sees the previous user's data.

### 4.4 Change password

```ts
await authClient.changePassword({ currentPassword, newPassword, revokeOtherSessions: true })
```

Always send `revokeOtherSessions: true`. Minimum 8 characters, maximum 128. A wrong current password is `400` with `code: "INVALID_PASSWORD"` (show "current password is incorrect", do **not** treat it as an expired session). `401` means the session is gone.

### 4.5 Sessions screen (optional)

`authClient.listSessions()`, `authClient.revokeSession({ token })` and `authClient.revokeOtherSessions()`. Mark the current session. The session `token` returned in the list is for these calls only; never display or log it.

## 5. Calling the API

### 5.1 From the browser

```ts
fetch("/api/backend/expenses", { credentials: "include" })
```

For `POST`, `PATCH` and `DELETE` with a body, send `Content-Type: application/json`. The API rejects other body types with `415`. Do not set an `Origin` header yourself; the browser sends the right one, and a different origin gets `403`.

### 5.2 From the Next.js server

Cookies are not forwarded automatically, so forward them:

```ts
import { cookies } from "next/headers"

const res = await fetch(`${process.env.API_URL}/expenses`, {
  headers: { cookie: (await cookies()).toString() },
  cache: "no-store",
})
```

Server-side calls go to `API_URL` directly (no `/api/backend` prefix). Use `cache: "no-store"` so one user's data is never cached for another.

## 6. Route protection

1. **Optimistic check in middleware:** if the session cookie (`better-auth.session_token`, or `__Secure-better-auth.session_token` over HTTPS) is missing, redirect to `/login?next=<original path>`. This only saves a round trip; it is **not** a security boundary, because the cookie may be expired or revoked.
2. **Real enforcement is the API.** Any `401` from `/api/backend/*` means the session is missing or expired: clear client state, redirect to `/login`, and return the user to where they were after signing in. Implement this once, in your shared fetch wrapper or query client, not per screen.
3. **Login page:** if there is already a valid session, redirect away from `/login`.

## 7. Roles

- `session.user.role === "admin"` → show the screens that create, edit and delete the shared lookups: categories, payment types, banks and stores. Everyone else (`"user"`) can read them (for dropdowns) but must not see editing controls.
- This is cosmetic. The API enforces it and answers `403` to a non-admin write: show "You don't have permission to change this".
- An admin otherwise sees only their own budget data, like any user.
- A role change by the owner applies on the next request, so re-read the session (`useSession` refetch) if the UI looks stale.

## 8. Error handling

| Status | Meaning | UI behaviour |
|---|---|---|
| `401` on `/api/backend/*` | Session missing or expired | Redirect to login, then back to the page |
| `401` + `INVALID_EMAIL_OR_PASSWORD` on sign-in | Bad credentials | Generic "Invalid email or password" |
| `400` + `INVALID_PASSWORD` on change password | Wrong current password | Field error on "current password" |
| `403` on `/api/backend/*` | Non-admin tried a lookup write (or a rejected origin) | "You don't have permission to change this" |
| `404` on `/api/backend/*` | Not found, **or owned by another user** | Treat as "not found" |
| `409` on a lookup `DELETE` | Still referenced by active data | "This item is in use and cannot be deleted" |
| `415` | Body was not JSON | A bug in the client; fix the request |
| `429` | Rate limited | Ask the user to wait |

Auth routes return `{ message, code }`. Other routes return `{ message, error, statusCode }`; validation errors have `message` as an array of Zod issues (see [APIs/api-reference.md](APIs/api-reference.md#error-responses)).

## 9. Security rules for the frontend

- Never put the session `token` (from response bodies) in `localStorage`, `sessionStorage`, the DOM, logs or analytics.
- Never send or store a `userId`: the server derives the user from the cookie and ignores or rejects a client-sent one.
- Never expose `API_URL`'s secrets, and never reference `ADMIN_API_KEY`. The frontend has no use for them.
- Use a strict Content Security Policy and avoid unsafe HTML: an XSS bug could still make same-origin requests as the signed-in user, even though it cannot read the cookie.
- Do not build a sign-up form or a "forgot password" flow.

## 10. Local development

- Run the frontend on `http://localhost:3001` and the API (Docker Compose) on `http://localhost:3002`, with `API_URL=http://localhost:3002`.
- The API's `FRONTEND_ORIGIN` and `BETTER_AUTH_URL` must be `http://localhost:3001` (the `.env.example` default).
- Sign in with the dev admin the API seed creates (`SEED_USER_EMAIL` / `SEED_USER_PASSWORD`, see the API README). It has the `admin` role, so create a second user with the owner's admin API to test the non-admin experience.

## 11. Acceptance checklist

- [ ] `/login` signs in, redirects back to the original page, and shows a generic error for bad credentials
- [ ] No sign-up page and no password-reset flow; forgotten-password hint shown
- [ ] Every protected route redirects to `/login` without a session cookie
- [ ] A `401` from the API anywhere sends the user to `/login` and back afterwards
- [ ] Sign out clears the cookie session and all cached client data
- [ ] Change password sends `revokeOtherSessions: true` and distinguishes a wrong current password (`400`) from an expired session (`401`)
- [ ] Lookup editing screens appear only for `role === "admin"`; a `403` is handled gracefully
- [ ] Server-side fetches forward the cookie and use `cache: "no-store"`
- [ ] No auth token in storage, logs or the DOM
- [ ] The frontend never calls `/admin/*`
