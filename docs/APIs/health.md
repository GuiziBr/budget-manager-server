# Health API

Base route: `/health`. A probe for load balancers, deploy checks and CI: it answers `200` once the app is serving requests **and** the database accepts a query.

> **Access:** public. It needs no session, cookie or `x-admin-api-key`, and no `Origin` header. It is the only budget-side route marked `@AllowAnonymous()`, so it returns no data about users, budgets, the version or the database.

## GET /health

Runs `SELECT 1` against the database.

- **200** `{ "status": "ok" }`
- **503** `{ "message": "Service unavailable", "error": "Service Unavailable", "statusCode": 503 }`: the database check failed. The cause is logged server-side and never returned.

## Notes

- It checks reachability, not correctness: use the authenticated flows (the smoke suite in `test/smoke/`) to check that sign-in and the main endpoints work.
- There is no rate limit of its own.
