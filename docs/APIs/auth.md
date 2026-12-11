# Auth API (sign-in and session)

Base route: `/api/auth`. Served by [Better Auth](https://github.com/better-auth/better-auth) inside this server, not by a Nest controller. The frontend should use the typed `authClient` rather than calling these by hand ([../authentication.md](../authentication.md#52-auth-client)). The contract, cookie flags and security rules are in [../authentication.md](../authentication.md#30-sign-in-and-session-served-by-better-auth).

> **Access:** these routes are the only ones reachable without a session, apart from [admin-users.md](admin-users.md). These routes are handled by Better Auth before the Nest `OriginGuard`, so Better Auth's own rules apply, not the Nest API rules: it checks `Origin` against its trusted origins (`FRONTEND_ORIGIN`, `403` otherwise), and sign-in accepts `application/json` and `application/x-www-form-urlencoded`. The frontend should send JSON (the `authClient` does). The `415` for non-JSON bodies applies only to the Nest API routes.

Auth-route errors have the shape `{ "message": string, "code": string }`, not the Nest error contract of the other APIs.

## POST /api/auth/sign-in/email

Body: `{ "email": string, "password": string }`. Sets the `HttpOnly` session cookie (`better-auth.session_token`, `SameSite=Lax`, 7-day session).

- **200** `{ redirect: false, token, user }`. The frontend must ignore `token` (never store or log it).
- **401** `{ message, code: "INVALID_EMAIL_OR_PASSWORD" }`, the same for an unknown email and a wrong password
- **429** rate limited (5 attempts per 60 s per client)

## GET /api/auth/get-session

- **200** `{ session, user }` for a valid cookie (`null` otherwise)

`user` has `id`, `name`, `email`, `emailVerified` (always `false`), `image`, `role` (`"user"` or `"admin"`), `createdAt`, `updatedAt`. `externalUserId` is never returned.

## POST /api/auth/sign-out

Invalidates the current session and clears the cookie.

- **200**

## POST /api/auth/change-password

Body: `{ currentPassword, newPassword, revokeOtherSessions }`. The frontend sends `revokeOtherSessions: true`.

- **200**
- **400** invalid or weak new password
- **400** `INVALID_PASSWORD`: the current password is wrong
- **401** no session

## Session management

`GET /api/auth/list-sessions`, `POST /api/auth/revoke-session`, `POST /api/auth/revoke-other-sessions`: provided by Better Auth for a sessions screen. Exact shapes follow Better Auth's reference.

## GET /api/auth/ok

- **200** liveness of the auth handler

## Disabled or blocked

| Route | Behaviour |
|---|---|
| `POST /api/auth/sign-up/email` | **400** `{ code: "EMAIL_PASSWORD_SIGN_UP_DISABLED" }`. Users are created through [admin-users.md](admin-users.md). |
| `/api/auth/admin/*` (Better Auth's plugin routes) | **404** for everyone, admins included |
| Password reset and email verification routes | Not available in this version (need an email provider, [OQ-012](../open-questions.md)) |
