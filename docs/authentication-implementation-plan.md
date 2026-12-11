# Authentication implementation plan (todo list)

Working checklist for implementing [authentication.md](authentication.md) ([ADR-007](architecture-decisions.md#adr-007-authentication-with-better-auth-hosted-in-the-nestjs-server), [ADR-008](architecture-decisions.md#adr-008-lookup-tables-are-global-with-admin-only-writes)). The spec is the contract. This file is the order of work and the state of each step. Tick boxes as work lands and keep the status line of each PR current.

## How to work (applies to every PR)

- Branch off `development` (the base branch; CI runs on PRs to it). Name: `feat/<topic>` in kebab-case. One PR per section below, merged in order. If the previous PR is not merged yet, branch off it and say so in the PR description.
- Commits: use the `/conventional-commit` skill. One atomic commit per logical change, specific files staged (never `git add .`), imperative lowercase subject up to 72 characters, no AI attribution, no `--no-verify`. Scopes in use: `auth`, `prisma`, `category`, `expense`, `seed`, `docs`.
- PR body: use the `/pr-description` skill (Description, What I did, Notes, Usage, Checklist). Open with `gh pr create --base development`. State plainly what was and was not verified.
- Before every push: `npm run check`, `npm run typecheck` (CI does not run it), `npm run test`, `npm run build`. Run `npm run test:e2e` when e2e files or the schema change.
- If the PR introduces new APIs (new routes, or a new request/response contract), add them to the Postman collection "Budget Manager" (with the auth setup they need: session cookie, or `x-admin-api-key` for `/admin/*`) and tick the Postman item of that PR. A PR with no new APIs says so in its Postman item.
- Follow [CLAUDE.md](../CLAUDE.md): DDD layers, `@/` imports across folders, Zod DTOs, soft delete, `vi.fn()` unit tests without `@nestjs/testing`.
- Local database for manual checks: start a throwaway container (`docker run -d --rm --name <name> -e POSTGRES_USER=admin -e POSTGRES_PASSWORD=admin -e POSTGRES_DB=spike -p 5439:5432 postgres:16.2-alpine3.19`), point `DATABASE_URL` at it, run `npx prisma migrate deploy`, and stop it afterwards. Do not touch the `./db` volume of the compose setup.
- Generate migration SQL without a database with `npx prisma migrate diff --from-schema <old.prisma> --to-schema prisma/schema.prisma --script` (strip the "Loaded Prisma config" line from the output). Migration folders are `YYYYMMDDHHMMSS_snake_case` and must sort after the latest one.

## Stack facts that matter

- Nest 12.6, Prisma 7.10 (`prisma-client-js`), Vitest 5, Zod 4, Biome (ultracite), Node 26 locally and 24 in CI. The app is **CommonJS**, built with webpack (`nest-cli.json`), seeded with `ts-node`.
- `better-auth` and `@thallesp/nestjs-better-auth` are ESM-only. `require()` of both works on Node 26 and `nest build` succeeds. The ts-node seed and Vitest paths for code that imports them are **not yet verified** (check in PR 6 and wherever a spec imports `auth.factory.ts`).
- Partial unique indexes exist only as raw SQL in migrations, not in `schema.prisma`. Changing one needs a hand-written migration.
- Hidden global scans that must become per-user: the installment scan in `PrismaBudgetPeriodRepository.openPeriod`, the spend cache key in `BudgetEnvelopeService`, the `userId` taken from env in `ExpenseServerEnvelopeSpendRepository`, and the seed wipe.
- The lookup delete guard (`prisma-{category,bank,store,payment-type}.repository.ts`, `lockLookupForDelete`, `active-reference.filters.ts`) must stay **unscoped by user** so an admin cannot delete a lookup another user still uses.

## Status

| PR | Branch | State |
|---|---|---|
| 1 Foundation | `feat/auth-foundation` | Merged, [#144](https://github.com/GuiziBr/budget-manager-server/pull/144) |
| 2 Admin users API | `feat/admin-users-api` | Merged, [#145](https://github.com/GuiziBr/budget-manager-server/pull/145) |
| 3 Lookup admin roles | `feat/lookup-admin-roles` | Merged, [#146](https://github.com/GuiziBr/budget-manager-server/pull/146) |
| 4 Tenancy (`user_id`) | `feat/tenancy-user-id` | Merged, [#147](https://github.com/GuiziBr/budget-manager-server/pull/147) |
| 5 Per-user envelope spend | `feat/per-user-envelope-spend` | Done, in review |
| 6 Seed | `feat/auth-seed` | Done inside PR 4 |
| 7 Docs | `docs/auth-implementation` | Done, in review |

---

## PR 1: foundation (`feat/auth-foundation`), done, merged

- [x] Add `better-auth`, `@thallesp/nestjs-better-auth`, `helmet`
- [x] Prisma models and migration `20261210120000_add_better_auth_tables` for `users`, `sessions`, `accounts`, `verifications` (incl. admin plugin columns, nullable `external_user_id`)
- [x] Env schema: `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `FRONTEND_ORIGIN`, `ADMIN_API_KEY` (32+ characters, key differs from secret); `.env.example`, `docker-compose.yml`, CI updated
- [x] `src/infra/auth/auth.factory.ts`: UUID ids, `disableSignUp`, `externalUserId` with `input:false, returned:false`, sign-in rate limit, `admin` plugin with access control that gives `admin` and `user` no `user`/`session` permissions
- [x] `src/infra/auth/auth.module.ts` (`AuthModule.forRootAsync`, global `AuthGuard`), `origin.guard.ts` (global `APP_GUARD`), `block-admin-routes.middleware.ts` (404 on `/api/auth/admin/*`)
- [x] `main.ts`: `bodyParser: false`, `helmet`, CORS from `FRONTEND_ORIGIN` with credentials
- [x] Unit tests for guard, middleware and env rules
- [x] Verified with curl: 401 without cookie, sign-up 400, admin route 404, bad-origin POST 403, wrong sign-in 401
- [x] **Covered by the PR 2 e2e (except the HTTPS cookie prefix):** successful sign-in and cookie flags (`HttpOnly`, `SameSite=Lax`, `__Secure-` prefix over HTTPS), `get-session`, authenticated request returns 200, same-origin POST passes the origin guard, non-JSON body gives 415, sign-out, sign-in rate limit, and that a real `admin` session cannot reach Better Auth admin routes
- [ ] Follow-up for deployment: the sign-in rate limit keys on the TCP peer address (`client-ip.middleware.ts`, so a spoofed `x-forwarded-for` has no effect). Behind the Next.js proxy every client shares the proxy's bucket; add a trusted-proxy setup (resolve the real client IP from the proxy's header, listing only that proxy) once the proxy exists
- [x] Postman "Budget Manager": add the new APIs: `POST /api/auth/sign-in/email`, `GET /api/auth/get-session`, `POST /api/auth/sign-out` (added later in the "Auth" collection, which also has change-password and the disabled sign-up check)

## PR 2: owner user management API (`feat/admin-users-api`), done, merged

Goal: the owner creates and manages users with `x-admin-api-key`; no user session can reach these routes. Spec: [section 3.1](authentication.md#31-user-management-admin-api).

- [x] `AdminApiKeyGuard`: constant-time compare (`crypto.timingSafeEqual`, equal-length buffers) of `x-admin-api-key` against `ADMIN_API_KEY`; `401` on missing or wrong key
- [x] `AdminUsersController` at `/admin/users`, marked `@AllowAnonymous()` and guarded by `AdminApiKeyGuard`
  - [x] `POST /admin/users` body `{ name, email, password, role?, externalUserId? }` gives `201` user, `400`, `401`, `409` (email exists). Uses `auth.api.createUser` with no headers (skips the permission check). Creates a credential account, no session. Email stored lower-cased
  - [x] `GET /admin/users` gives `User[]` with `id, name, email, role, externalUserId, createdAt`; no password hashes
  - [x] `PATCH /admin/users/:id` updates `name`, `role` and/or `externalUserId` (at least one) through `(await auth.$context).internalAdapter.updateUser`; `404` when missing
  - [x] `PATCH /admin/users/:id/password` body `{ password }` gives `204`: `ctx.password.hash`, `internalAdapter.updatePassword` (create the credential account if missing), then `internalAdapter.deleteUserSessions(id)`
  - [x] No delete or ban endpoint (out of scope, OQ-014)
- [x] Do **not** use the plugin's `setRole` / `setUserPassword` (they need an admin session)
- [x] Zod DTOs with `ZodValidationPipe`; password minimum 8 characters; errors follow [APIs/api-reference.md](APIs/api-reference.md#error-responses)
- [x] Log every call (action and target user id, never the password or the key); stricter rate limit on `/admin/*` (in-memory, 20 per minute per peer, in the guard)
- [x] Unit specs for service, controller and guard (`vi.fn()` style)
- [x] E2E (real Nest app and database), covering the PR 1 "not verified" list: create user then sign in, cookie flags, `get-session`, authenticated 200, same-origin POST, 415 on non-JSON, sign-out, `externalUserId` absent from sign-in and session responses, sign-up still 400, `/api/auth/admin/*` 404 and unreachable with an `admin` session, `/admin/*` 401 without key and with a user session
- [x] Confirm the spec's "not yet validated" items (`disableSignUp` with `createUser`, `auth.$context`, custom access control, `returned: false`) and update the Validation section of [authentication.md](authentication.md)
- [ ] Not covered: `Secure` flag and `__Secure-` prefix (needs HTTPS). The `@Roles` check is covered in PR 3
- [x] Postman "Budget Manager": add the `/admin/users` routes (create, list, update, set password) with the `x-admin-api-key` header (added later in the "Admin Users" collection)

## PR 3: admin-only lookup writes (`feat/lookup-admin-roles`), done, in review

Spec: [section 4.3](authentication.md#43-roles). PR 2 is merged, so the e2e helpers it needs are available.

- [x] `@Roles(["admin"])` on `POST`, `PATCH`, `DELETE` of `/categories`, `/payment-types`, `/banks`, `/stores`; `GET` stays open to any signed-in user; non-admin gets `403`
- [x] Confirm `@Roles` reads `users.role` from the session user (plugin `role` field). Verified with a real e2e run on top of #145, including a role change in the database taking effect on the next request
- [x] The `403` body is `{ "message": "Insufficient permissions", "error": "Forbidden", "statusCode": 403 }` (the library's message), not `"Forbidden resource"` as first specified; the spec and docs were corrected
- [x] Keep the delete guard unscoped by user (nothing was scoped; a comment in `lock-lookup.ts` records the rule)
- [x] Update the four controller specs (they assert the `ROLES` metadata) and the lookup docs (`bank.md`, `category.md`, `payment-type.md`, `store.md`, `api-reference.md`): `403` is implemented
- [x] Test that documents the unscoped delete guard: added in PR 4 (`test/tenancy.e2e-spec.ts`)
- [x] E2E (`test/lookup-roles.e2e-spec.ts`): user gets 403 on lookup write and 200 on read; admin can create, update and delete; foreign origin still `403`; role read from `users.role` on every request. The `409` while another user's data references the lookup follows in PR 4
- [x] Postman "Budget Manager": no new APIs (existing lookup writes now return `403` for non-admins)

## PR 4: tenancy, `user_id` on user-owned tables (`feat/tenancy-user-id`), done, merged

Spec: [section 4.2](authentication.md#42-tenancy-users-only-see-their-own-data). Consider splitting per domain if the diff is too large, keeping the migration in the first commit.

- [x] Migration: `user_id UUID NOT NULL` with FK to `users.id` on `budget_periods`, `budget_envelopes`, `expenses`, `installment_groups`, `recurring_expenses`, `incomes`; recreate `budget_periods_year_month_active_key` as partial unique `(user_id, year, month) WHERE deleted_at IS NULL`; update `schema.prisma` relations and the comment about raw-SQL indexes. No backfill: dev databases are reset
- [x] Controllers take the user from `@Session()` and pass `userId` down; a client-sent `userId` is ignored or rejected
- [x] For each domain, add `userId` to abstract and Prisma repositories and filter every query on `userId` plus `deletedAt: null`; update service, controller and all spec mocks. Order: budget-period, recurring-expense, installment-group and expense, income, budget-envelope
- [x] Another user's record gives `404`, never `403`
- [x] Ids in create/update payloads that point at user-owned rows (budget period, recurring template, installment group) are checked for ownership and reported as `404`; lookup ids stay global
- [x] `PrismaBudgetPeriodRepository.openPeriod`: scope the installment-group scan, recurring generation and envelope generation to the requesting user
- [x] `lockLookupsForShare` raw SQL stays global
- [x] Cross-tenant test per domain: user B cannot read, update or delete user A's record (`test/tenancy.e2e-spec.ts`, plus the `409` unscoped lookup delete guard test that PR 3 deferred)
- [x] Update `test/lookup-race.e2e-spec.ts`. The seed wipe needed no change; the seed scripts now set `user_id`, and `seed.ts` upserts the dev admin (pulled forward from PR 6)
- [x] Update `database_schema.md` (remove "planned" on `user_id`)
- [x] Postman "Budget Manager": no new APIs (existing routes are now scoped to the signed-in user)

## PR 5: per-user envelope spend (`feat/per-user-envelope-spend`), done, in review

Spec: [section 4.4](authentication.md#44-external-spend-api-mapping).

Design: the service stays free of Prisma, so a new abstract `EnvelopeSpendUserRepository` (Prisma implementation reads `users.external_user_id` by `userId`) gives the service the mapping. The service resolves it once per request, skips the external call when it is null, and passes it to `EnvelopeSpendRepository.findByMonth(externalUserId, year, month)`.

- [x] `ExpenseServerEnvelopeSpendRepository.findByMonth` takes the user's `external_user_id` (read from `users` by `userId`, not from the session object) instead of env
- [x] No `external_user_id` gives `spentAmount: null` and `spendUpdatedAt: null`, same as when the external API is unavailable
- [x] Spend cache key in `BudgetEnvelopeService` becomes `userId + externalUserId + year-month`
- [x] Remove `EXPENSE_API_USER_ID` from `env.ts`, `env.spec.ts`, `.env.example`, `docker-compose.yml`, `.github/workflows/ci.yml`
- [x] Update the spend repository spec, service spec and [APIs/budget-envelope.md](APIs/budget-envelope.md) / [APIs/expense-server-balance.md](APIs/expense-server-balance.md)
- [x] Postman "Budget Manager": no new APIs (no route changed). Updated the descriptions of the Budget Envelope Find All and Find By ID requests (per-user spend, `null` without `externalUserId`); the Admin Users collection already sets `externalUserId`

## PR 6: seed (`feat/auth-seed`), pulled into PR 4

Done in PR 4 (#147). Nothing left here unless review finds issues.

Spec: [section 4.5](authentication.md#45-seed-data).

- [x] `prisma/seed.ts` creates one dev-only admin user (credentials from seed env vars, documented beside the script) and attaches all seeded budget data to it; keep refusing `NODE_ENV=production`
- [x] Lookups stay global and unchanged; transactional tables are still wiped and reseeded each run
- [x] Verify `ts-node` (CommonJS) can import Better Auth for password hashing; if not, hash with the library's hasher through a dynamic `import()` or insert the credential account another way
- [x] Update the "Database Seed Scripts" section of [TODO.md](TODO.md)
- [x] Postman "Budget Manager": no new APIs (seed script only)

## PR 7: documentation and project rules (`docs/auth-implementation`)

Can land alongside earlier PRs as each ships. Keep it last so the docs describe shipped behaviour.

- [x] `CLAUDE.md`: Nest v12, TypeScript 6, auth layer rules (global guard, `@Session()`, `userId` in every repository method, Better Auth tables exempt from soft delete)
- [x] `README.md`: configuration table (auth variables, plus the missing `EXPENSE_API_*`) and how users are provisioned
- [x] [TODO.md](TODO.md): mark Authentication & Authorization done and drop the checklist; update the External API Contract note that mentions `EXPENSE_API_USER_ID`
- [x] `open-questions.md`: OQ-010, OQ-011, OQ-013 change "Implementation (planned)" to implemented; OQ-015 stays open
- [x] `database_schema.md`: remove "planned" markings
- [x] `qa-postman-guide.md`: sign-in and cookie step, new environment variables, 401 / 403 / cross-user 404 scenarios, `external_user_id` in the envelope-spend section
- [x] `docs/APIs/*`: lookup docs say `403` is implemented; optional per-endpoint note on `404` for another user's record
- [x] [authentication.md](authentication.md): change the status line from "not yet implemented" to implemented and update the Validation section
- [x] `e2e-test-report.md`: marked as predating authentication (not re-run)
- [ ] Not checked in this PR (needs the Postman workspace, not the repository): Postman "Budget Manager": the "Auth" and "Admin Users" collections and the `localhost` environment variables exist; re-check they match what shipped, and that the other collections work with a signed-in session; this overlaps the `qa-postman-guide.md` item above

## Out of scope for this repository

- Frontend work: `rewrites()`, `authClient`, login page, route protection ([section 5](authentication.md#5-frontend-integration)).
- Open point OQ-015 (production URLs, Vercel previews): needed before the first deployment, not before development.
- Roadmap items in [section 8](authentication.md#8-roadmap): MFA, passkeys, email-based features, user deletion and ban.
