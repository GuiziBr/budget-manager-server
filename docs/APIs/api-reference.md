# API Reference

One document per API (controller). All routes are served from the app root with no global prefix; the port comes from the `PORT` env var (default `3000`).

> **Authentication:** every endpoint below, except the owner/sign-in documents [auth.md](auth.md) and [admin-users.md](admin-users.md) and the public [health.md](health.md), requires a signed-in user and only returns or changes that user's own data. The contract is in [../authentication.md](../authentication.md). Users are created by the owner through the admin API documented there (`/admin/users`, `x-admin-api-key`), not by a public sign-up. Budget data is private per user. The lookup resources (`/categories`, `/payment-types`, `/banks`, `/stores`) are shared: any signed-in user can read them, but `POST`, `PATCH` and `DELETE` require the `admin` role.

| Document | Base route | Operations |
|---|---|---|
| [auth.md](auth.md) | `/api/auth` | sign-in, session, sign-out, change password (Better Auth, no session needed to sign in) |
| [health.md](health.md) | `/health` | liveness/readiness probe (public, no session) |
| [admin-users.md](admin-users.md) | `/admin/users` | create, list, update, set password (owner only, `x-admin-api-key`, no session) |
| [budget-period.md](budget-period.md) | `/budget-periods` | list, get, open, delete |
| [budget-envelope.md](budget-envelope.md) | `/budget-envelopes` | list, get, create, update, delete |
| [expense.md](expense.md) | `/expenses` | paginated list, get, create (3 types), update, delete |
| [installment-group.md](installment-group.md) | `/installment-groups` | get, update |
| [recurring-expense.md](recurring-expense.md) | `/recurring-expenses` | list, get, update, delete |
| [income.md](income.md) | `/incomes` | list, get, create, update, delete |
| [category.md](category.md) | `/categories` | list, get, create, update, delete |
| [payment-type.md](payment-type.md) | `/payment-types` | list, get, create, update, delete |
| [bank.md](bank.md) | `/banks` | list, get, create, update, delete |
| [store.md](store.md) | `/stores` | list, get, create, update, delete |

External dependency (not an endpoint of this API): [expense-server-balance.md](expense-server-balance.md), the spend API used by budget envelopes.

## Conventions shared by every endpoint

### Data types

| Type | Wire format |
|---|---|
| `uuid` | UUID string. Every `:id` path param and `*Id` field is validated with `z.uuid()`. |
| `date` / `createdAt` etc. | ISO 8601 string in responses (e.g. `2026-03-01T00:00:00.000Z`). Request date fields use `z.coerce.date()`, so any string `new Date()` accepts (`2026-03-01`, full ISO) is allowed. |
| `amount` | JSON number. Must be `> 0`, `<= 99999999.99`, with at most 2 decimal places. |

### Soft delete

`DELETE` sets `deletedAt` and returns `204 No Content` with an empty body. Soft-deleted rows never appear in any response. `deletedAt` is always `null` in responses.

### Request validation

Bodies, path params and query params are validated with Zod. A failure returns `400` before the service layer runs. `PATCH` bodies must contain at least one field (an empty `{}` returns `400` with the message `At least one field must be provided`).

### Error responses

| Status | Body |
|---|---|
| `401` | `{ "message": "Unauthorized", "statusCode": 401 }`: no session cookie, or an invalid or expired session. Applies to every endpoint of the budget and lookup APIs. It does not apply to [auth.md](auth.md) (Better Auth routes: `get-session` answers `200` with `null` without a session, and a failed sign-in is `401` with a `code`) or to [admin-users.md](admin-users.md) (`401` there means a missing or wrong `x-admin-api-key`). |
| `403` | `{ "message": "Insufficient permissions", "error": "Forbidden", "statusCode": 403 }`: a signed-in user without the `admin` role called a lookup `POST`, `PATCH` or `DELETE`. |
| `403` origin | A state-changing request (`POST`, `PATCH`, `PUT`, `DELETE`) whose `Origin` header is present and is not `FRONTEND_ORIGIN`. Requests with no `Origin` (server-to-server, curl, Postman) pass. |
| `415` | A state-changing request whose body is not `application/json`. |
| `400` validation | `{ "message": [ <Zod issue>, ... ], "error": "Bad Request", "statusCode": 400 }` |
| `400` business rule | `{ "message": "<text>", "error": "Bad Request", "statusCode": 400 }` |
| `404` | `{ "message": "<Entity> with id <id> not found", "error": "Not Found", "statusCode": 404 }` |
| `409` | `{ "message": "<text>", "error": "Conflict", "statusCode": 409 }` |
| `422` | `{ "message": "<text>", "error": "Unprocessable Entity", "statusCode": 422 }` |
| `500` | `{ "message": "Internal Server Error", "statusCode": 500 }` |

A Zod issue looks like `{ "code": "invalid_type", "path": ["name"], "message": "Invalid input: expected string, received undefined" }`. The details are logged server-side, never returned on `500`.

A record that belongs to another user is reported as `404`, exactly like a missing one.

Each endpoint document lists only the status codes that endpoint can produce. `401` applies to all of the budget and lookup endpoints (not to [auth.md](auth.md) or [admin-users.md](admin-users.md), see above) and is not repeated in each document.
