# Architecture Decisions

Implementation-level decisions made during development. Complements the domain-level decisions in `software_specification.md`.

Each entry captures **what** was decided, **why**, and **what was rejected** — the rejected alternative is the most important part, since the code only shows what was chosen.

---

## ADR-001: Expense creation type uses a `type` discriminator field

**Decision:** `POST /expenses` accepts a `type` field with values `"one-time"`, `"recurring"`, or `"installment"`, validated via a Zod `discriminatedUnion`.

**Why:** A discriminated union lets Zod pick the correct schema in O(1) by reading a single field, and TypeScript narrows the inferred type inside each branch of the service. Fields that only exist on one type (e.g. `amountPerInstallment`, `totalInstallments`) are not present on other variants, so the compiler enforces correctness at the call site.

**Rejected:** Using an `isRecurring: boolean` flag (as described in the soft spec) and inferring installment type from the presence of optional fields. This approach requires cross-field `superRefine` validation, produces worse error messages, and loses TypeScript's narrowing — the service would have to cast or do runtime checks with no type safety guarantee.

---

## ADR-002: Expense type values centralised in an `ExpenseType` const object

**Decision:** The string literals `"one-time"`, `"recurring"`, and `"installment"` are defined once in `src/domains/expense/dtos/create-expense.dto.ts` as a `const` object and referenced everywhere via `ExpenseType.ONE_TIME`, `ExpenseType.RECURRING`, `ExpenseType.INSTALLMENT`.

**Why:** Avoids magic strings scattered across the service, specs, and DTO. A single source of truth means a rename is a one-line change with full compiler assistance.

**Rejected:** Using `z.enum(["one-time", ...])` and accessing values via `schema.enum["one-time"]`. The bracket notation required for hyphenated keys negates the ergonomic benefit of the approach.

---

## ADR-003: Recurring expense template, first row, and future-period backfill created in a single DB transaction

**Decision:** `PrismaExpenseRepository.createWithRecurringTemplate` uses `this.db.$transaction(async tx => { ... })` to atomically:
1. Insert the `RecurringExpense` template
2. Insert the first `Expense` row for the current period
3. Query all existing `BudgetPeriod` records strictly after `startedAt` (with `deletedAt: null`) and bulk-insert one `Expense` row per period, linked to the new template

**Why:** Both records must succeed or both must fail — see original atomicity rationale above. The backfill is necessary because `BudgetPeriodService.create` is a one-shot event: any recurring template created after a period is already open would never get a row for that period without this step. Including the backfill inside the same transaction keeps the guarantee — either the template, the first row, and all backfill rows are written together, or none are.

A partial unique index on `(budget_period_id, recurring_expense_id) WHERE deleted_at IS NULL AND recurring_expense_id IS NOT NULL` enforces that no period can ever have two rows for the same recurring template, regardless of how rows were created.

**Rejected:**
- *Two-step in the service layer* — `recurringExpenseService.create()` then `expenseRepository.create()`: loses atomicity; a crash between the two writes leaves a permanent orphaned template.
- *Two-step with compensating delete* — same as above with a best-effort `delete` in a catch block: the cleanup can also fail, leaving the same orphan. Two writes and two potential deletes for what should be one operation.
- *Unit of Work / shared transaction context* — passing a Prisma `tx` client through the abstract repository interface would solve the problem cleanly but adds complexity (threading `tx` everywhere) that the rest of the codebase does not have and would not justify for a single use case.
- *Dedicated sync endpoint (`POST /budget-periods/:id/sync-recurring`)* — pushes the responsibility of knowing when to sync onto the frontend, which should not be aware of this internal consistency concern.

The chosen approach is a deliberate pragmatic trade-off: `PrismaExpenseRepository` reads from the `budget_periods` table (to find periods to backfill) and `PrismaBudgetPeriodRepository.openPeriod` writes to the `recurring_expenses` table (to generate expense rows per active template) — both are DDD boundary violations, but the atomicity guarantee and simplicity outweigh the purity concern for this system.

---

## ADR-004: InstallmentGroup has no standalone service or controller

**Decision:** `InstallmentGroup` lives as an entity-only domain (`src/domains/installment-group/entities/`). It has no repository, service, or controller of its own. It is always created atomically inside `PrismaExpenseRepository.createInstallmentExpenses` as part of expense creation.

**Why:** `InstallmentGroup` has no standalone lifecycle — it is created once when an installment purchase is registered and never updated or deleted independently. Giving it a full domain stack would add files and indirection with no benefit.

**Rejected:** Full domain with abstract repository and service. Would require the same transaction coordination problem as ADR-003 (two service calls, atomicity lost) or the same pragmatic violation of threading a `tx` client.

---

## ADR-005: Installment expense rows only generated for budget periods that already exist

**Decision:** When creating an installment purchase, the service computes the due date for each installment and calls `budgetPeriodService.findByYearAndMonth` for each one. Only installments whose due-date month has an existing `BudgetPeriod` row get an `Expense` row created immediately. Installments for future periods that do not yet exist are skipped — they will be generated by the period-open flow when those periods are created.

**Why:** The period-open flow already handles generating installment rows for new periods (`INSTALLMENT_GROUP` records with due dates in the new month). Generating all rows upfront would require creating budget periods that don't exist yet, which has its own business logic and constraints.

**Rejected:** Creating all expense rows upfront by also creating the missing budget periods. This would bypass the business rules enforced by `BudgetPeriodService.create()` (uniqueness check, year/month validation) and couple installment creation to period creation in an unexpected way.

---

## ADR-006: `% of salary` deferred — not computed on expense responses

**Decision:** `percentOfSalary` is not included in the `Expense` entity or any response at this time. It is tracked as a TODO in `docs/TODO.md`.

**Why:** The field requires querying `Income` records for the same budget period at expense query time. Implementing it correctly (avoiding N+1 for cross-period list queries, handling periods with no salary income) adds meaningful complexity. Deferring it keeps the expense domain self-contained and unblocks the rest of the implementation.

**Rejected:** Implementing it immediately. The spec describes it as a derived metric with a clear formula — it is straightforward to add later by injecting `IncomeService` into `ExpenseService`. `IncomeModule` already exports `IncomeService` in anticipation of this.

---

## ADR-007: Authentication with Better Auth hosted in the NestJS server

**Decision:** Users authenticate with cookie-based, database-backed sessions issued by [Better Auth](https://github.com/better-auth/better-auth), mounted inside this NestJS server (`@thallesp/nestjs-better-auth`) and using the existing Prisma/PostgreSQL database. A global `AuthGuard` protects every route; public access is opt-in. The Next.js frontend on Vercel proxies `/api/auth/*` and the API through `rewrites()` so the session cookie is first-party. Each user-owned table gets a `user_id` and every query is scoped by it. Full contract in [authentication.md](authentication.md).

**Why:**
- The product is multi-user, so users must be real rows that budget data can reference with foreign keys. Hosting auth next to the data gives one database, one migration history and no user sync.
- Server-side sessions are revocable immediately (sign-out, password change, "sign out everywhere"). The `HttpOnly` cookie keeps tokens away from JavaScript.
- Proxying through Next.js removes the cross-site cookie problems of a separate API domain and keeps WebAuthn on a single origin.
- MFA (TOTP, backup codes) and passkeys are opt-in plugins with additive migrations, so the later roadmap needs no redesign.
- The global guard fails closed: a forgotten `@UseGuards` cannot expose a new controller.
- Validated in a spike on the real stack (Prisma 7 adapter, NestJS 12, webpack, UUID ids).

**User provisioning:** there is no public sign-up. The owner creates and manages users by calling an admin API (`/admin/users`: create, list, update name/role/external id, set password), protected by an `ADMIN_API_KEY` header, which uses Better Auth's `admin` plugin server-side with `disableSignUp: true`. This removes the sign-up page, the abuse surface and the need for an email provider in phase 1. There is no user deletion or ban in this version.

**Rejected:**
- *Open self-service sign-up* — exposes a personal finance app to abuse and support load for no benefit with a handful of known users.
- *Hand-rolled Passport + JWT* — we would own refresh rotation, reuse detection, password hashing, rate limiting and MFA. Worst security and maintenance trade for a small team.
- *Managed identity provider (Clerk, Auth0, WorkOS)* — less to operate, but adds cost and lock-in, and still needs a local `users` table keyed by the provider's `sub`. Reasonable fallback if password recovery, email deliverability or compliance becomes a burden.
- *Better Auth inside Next.js with the JWT plugin, API verifying via JWKS* — keeps auth next to the frontend, but short-lived stateless tokens weaken revocation and Vercel serverless would own writes to the auth tables.
- *Calling the API cross-origin with cookies or `Authorization` headers* — needs `SameSite=None` or tokens in browser storage; the proxy avoids both.
- *Returning `403` for another user's record* — leaks that the id exists. `404` is used instead.
- *Using the `admin` role (and a signed-in admin session) to manage users instead of an API key* — would need a bootstrapped admin account and cookie handling from curl/Postman. The API key is simpler for one owner; the role is kept only for lookup editing (ADR-008). Can be revisited if an admin UI is built.

---

## ADR-008: Lookup tables are global with admin-only writes

**Decision:** `categories`, `payment_types`, `banks` and `stores` stay global tables with no `user_id`. Every signed-in user can read them. Creating, updating and deleting them requires the `admin` role (`403` otherwise), enforced server-side with the guard's roles check. The `admin` role has no other power: an admin sees only their own budget data. The plugin's own HTTP admin routes (impersonation, set-role, set-password) are blocked for every session, so the role cannot be used to reach other users' data or accounts. Roles are `user` (default) and `admin`, stored in `users.role` by Better Auth's `admin` plugin and changed through the owner's admin API.

**Why:**
- Lookups are reference data that all users pick from. One shared set avoids seeding defaults per user, avoids per-user uniqueness rework, and keeps the period-open flow (one envelope per category with `has_budget_envelope`) simple.
- The `role` column and the guard's roles check come with the already planned Better Auth setup, so the cost is a decorator on the write routes of four controllers.
- Existing lookup rules stay valid and intentionally global: names unique ignoring case, and the delete guard rejecting with `409` while the row is referenced by active recurring expenses or by current or future expenses and envelopes. That guard is not scoped by user and must remain so, because another user's data may reference the row (confirmed in the current repositories).

**Rejected:**
- *Per-user lookups, each user seeded with defaults* — more data and migration work, and every default change must be copied to every user.
- *Hybrid (nullable `user_id`, `NULL` = system default)* — flexible, but adds ownership and uniqueness rules nobody asked for yet. Can be added later without breaking this design.
- *Global and editable by every user* — one user renaming or deleting "Grocery" would change everyone's data.
- *Global and read-only, edited only by SQL or seed* — no way to maintain the lists in production without database access.

