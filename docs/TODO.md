# Documentation TODO

Items remaining to complete the software specification.

---

## Functional Gaps

### API Reference (done)

One document per controller in [APIs/](APIs/api-reference.md), covering every route of Budget Period, Budget Envelope, Expense, Installment Group, Recurring Expense, Income, Category, PaymentType, Bank and Store: method and route, request and response shapes, and the status codes each endpoint can produce.

### Error Handling Contract (done)

The standard error body for 400 (Zod issues and business rules), 404, 409, 422 and 500 is defined in [APIs/api-reference.md](APIs/api-reference.md#error-responses).

### External API Contract (done)

The external expense server used for budget envelope actual-spend data is documented in [APIs/expense-server-balance.md](APIs/expense-server-balance.md): endpoint, `x-api-key` auth, request, response shape and errors. How this server calls it (env vars `EXPENSE_API_URL` and `EXPENSE_API_KEY`, the per-user `external_user_id`, 3 s timeout, caching) and what happens when it is unavailable (a failed lookup gives `spentAmount: null`, never an error; a fresh cache hit is still served) are in [APIs/budget-envelope.md](APIs/budget-envelope.md#envelope-spend) and OQ-007 in [open-questions.md](open-questions.md).

---

## Non-Functional Gaps

### Authentication & Authorization (done)

Implemented and documented in [authentication.md](authentication.md) ([ADR-007](architecture-decisions.md#adr-007-authentication-with-better-auth-hosted-in-the-nestjs-server), [ADR-008](architecture-decisions.md#adr-008-lookup-tables-are-global-with-admin-only-writes)): multi-user, all endpoints protected, Better Auth with cookie sessions hosted in this server, per-user data scoping, admin-only lookup writes, owner-managed users through `/admin/users`, per-user envelope spend. The step-by-step history is in [authentication-implementation-plan.md](authentication-implementation-plan.md).

Resolved in [open-questions.md](open-questions.md): OQ-010, OQ-011, OQ-013, OQ-014. Still open: OQ-015 (production URLs, needed before the first deployment). OQ-012 (email provider) is future scope. Remaining deployment follow-up: a trusted-proxy setup for the sign-in rate limit once the Next.js proxy exists. The frontend work (`rewrites()`, `authClient`, login page) lives outside this repository.

---

### Environment & Deployment

Document:
- Required environment variables (names, descriptions, example values)
- Docker Compose setup and how to run locally
- How to run database migrations
- Any external service dependencies beyond the database

---

## Operational Gaps

### Out of Scope

Explicitly state what this system does **not** do to prevent scope creep. Candidates:
- Sharing a budget between users, or an admin viewing other users' budget data (multi-user support itself is implemented)
- Currency conversion
- Reporting or aggregation endpoints
- Push notifications or scheduled jobs exposed via API
- Frontend or mobile clients

---

## Development

### % of Salary on Expense

Add `percentOfSalary: number | null` to the `Expense` entity as a computed field derived at query time:

```
expense.amount / SUM(income.amount WHERE is_salary = true AND budget_period_id = expense.budget_period_id) * 100
```

Implementation notes:
- `IncomeModule` already exports `IncomeService` — inject it into `ExpenseService`
- Compute in `findById` and in `findAll` when `budgetPeriodId` filter is provided (skip for cross-period queries to avoid N+1)
- Return `null` when no salary incomes exist for the period

---

### Standardise date column naming to `*At` convention

All date/timestamp columns should follow the `*At` suffix pattern already used by `createdAt`, `updatedAt`, `deletedAt`, `startedAt`, `cancelledAt`. The following columns currently deviate:

| Model | Current name | Target name |
|---|---|---|
| `Expense` | `purchaseDate` | `purchasedAt` |
| `Expense` | `dueDate` | `dueAt` |
| `Expense` | `paidDate` | `paidAt` |
| `InstallmentGroup` | `firstPurchaseDate` | `firstPurchasedAt` |
| `Income` | `receivedDate` | `receivedAt` |

Scope of change per column:
- `prisma/schema.prisma` — rename field and update `@map` to match
- New Prisma migration — `ALTER TABLE ... RENAME COLUMN`
- Entity class
- DTO schemas (Zod field names)
- Abstract repository type definitions
- Prisma repository `mapTo*` function
- Service and spec references

---

### Configure production log levels

The app currently calls `NestFactory.create(AppModule)` in `src/main.ts` with no `logger` option, so NestJS uses its default `ConsoleLogger` with **all levels enabled** — including `debug` and `verbose`. This means every `logger.debug(...)` call across the services is printed in all environments.

When setting up production, configure level filtering so `debug`/`verbose` are dropped in prod while `log`/`warn`/`error` are retained:
- Add a `LOG_LEVEL` (or `NODE_ENV`-driven) entry to the `Env` Zod schema in `src/infra/env.ts`
- Pass an explicit `logger` array to `NestFactory.create` in `src/main.ts`, e.g. `["error", "warn", "log"]` in production vs. all levels in development

---

### Database Seed Scripts (done)

`npm run seed` (host, needs `DATABASE_URL` on port 5433) or `npm run docker:seed`.

**Layout**
- `prisma/seed.ts` is the orchestrator only: connects, refuses to run when `NODE_ENV=production`, upserts lookups, then wipes and reseeds the transactional tables in a single transaction (parents first, wipe children first).
- `prisma/seeds/` has one file per domain (`lookups`, `budget-period`, `installment-group`, `recurring-expense`, `expense`, `income`, `budget-envelope`), each exporting `seedX(db, ctx)`, plus `helpers.ts` (JSON loading, date resolution, name lookup, shared types).
- `prisma/seed-data/*.json` holds the data, one file per table.

**Behaviour**
- Lookups (`categories`, `payment-types`, `banks`, `stores`) are upserted by id; nothing in them is deleted, and soft-deleted rows are left alone.
- Transactional tables (periods, installment groups, recurring expenses, expenses, incomes, envelopes) are wiped and reseeded on every run.
- Rows reference lookups by name (e.g. `"category": "Grocery"`) and have stable ids. Installment and recurring expenses are written out explicitly in `expenses.json` and linked by id.
- Dates are relative to the run month as `"<monthOffset>/<day>"` (e.g. `"-1/28"` = day 28 of last month, clamped to the month length). Rows in the current month assume a run around the 6th, so some "overdue" rows may not be overdue yet when seeded earlier in the month.

**Owner:** every seeded row needs a `user_id`, so the seed upserts one dev-only admin user from `SEED_USER_EMAIL` and `SEED_USER_PASSWORD` (optional `SEED_USER_NAME`, default `Dev Admin`; see `.env.example`) and attaches all seeded budget data to it. Re-running resets that user's password. The password is hashed with Better Auth's own hasher (`better-auth/crypto`), which `ts-node` loads through `require()` on Node 26.

**Adding a domain:** add `prisma/seed-data/<table>.json` and `prisma/seeds/<domain>.seed.ts`, then call it from `seed.ts` in foreign-key order (and add its table to the wipe).
