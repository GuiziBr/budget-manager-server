# Admin Users API

Base route: `/admin/users`. The owner's API for managing users. There is no public sign-up, so this is the only way to create users, change their role or `externalUserId`, or reset a password.

> **Access (see [../authentication.md](../authentication.md#31-user-management-admin-api)):** this is the one API that does **not** use a session. Every request needs the header `x-admin-api-key` equal to the server's `ADMIN_API_KEY` (compared in constant time). A missing or wrong key returns **`401`**; a user session, an `admin` one included, cannot call these routes. At most 20 requests per minute per TCP peer (the connecting address, not `x-forwarded-for`), then **`429`**; callers that share a proxy or NAT share the bucket and can cause each other's `429`. Call the API host directly (curl, Postman), never through the Next.js proxy, and never from the frontend. Every call that passes the key check is logged with the route and outcome, plus the target user id when the route has one (`PATCH` routes; `POST` and `GET /admin/users` have none), never the password or the key. Rejected calls (wrong key, rate limit) are logged by the guard as warnings, without a route or target user id.

## Resource

| Field | Type | Notes |
|---|---|---|
| `id` | uuid | |
| `name` | string | |
| `email` | string | unique, stored lower-cased |
| `role` | `"user"` \| `"admin"` | `admin` can additionally write the lookup tables |
| `externalUserId` | string \| null | the user's id on the external expense server; `null` means envelope spend is `null` for that user |
| `createdAt` | date | |

Password hashes are never returned.

## POST /admin/users

Creates a user with a credential account. Does not create a session.

Body:

| Field | Type | Required | Rules |
|---|---|---|---|
| `name` | string | yes | trimmed, 1 to 255 characters |
| `email` | string | yes | valid email, up to 255 characters |
| `password` | string | yes | 8 to 128 characters |
| `role` | `"user"` \| `"admin"` | no | default `"user"` |
| `externalUserId` | string \| null | no | trimmed, 1 to 255 characters |

- **201** `AdminUser`
- **400** invalid body or weak password
- **401** missing or wrong key
- **409** email already exists (`"Email already exists"`)
- **429** rate limited

```bash
curl -X POST https://api.example.com/admin/users \
  -H "x-admin-api-key: $ADMIN_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{ "name": "Ana", "email": "ana@example.com", "password": "a-long-random-passphrase" }'
```

## GET /admin/users

- **200** `AdminUser[]` (no pagination)
- **401**, **429**

## PATCH /admin/users/:id

Body: any of `name`, `role`, `externalUserId` (same rules as above). At least one is required. Send `{ "externalUserId": null }` to clear the mapping. Changing `role` applies on the user's next request.

- **200** `AdminUser`
- **400** `id` is not a UUID, invalid body, or no field sent
- **401**, **429**
- **404** user not found (`"User not found"`)

## PATCH /admin/users/:id/password

Sets a new password and revokes **all** of the user's sessions. Used for manual password resets, and to lock a user out (set a random value).

Body: `{ "password": string }` (8 to 128 characters).

- **204** no body
- **400** `id` is not a UUID or the password is invalid
- **401**, **429**
- **404** user not found

## Not available

There is no endpoint to delete or ban a user in this version ([OQ-014](../open-questions.md)).
