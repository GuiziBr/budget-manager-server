# Open Questions

Undecided business rules, functional constraints, and implementation choices that need a resolution before or during the implementation of the affected domain. Items are not necessarily blockers — they can be decided at implementation time — but they should be resolved before that domain ships.

---

## OQ-001 — Can past income records be soft-deleted? ✅ Resolved

**Decision:** Yes. The earlier rule that blocked deletion for past-period incomes was removed; incomes can be updated and soft-deleted regardless of their budget period.

**Implementation:** `IncomeService.delete` only checks that the income exists (404 otherwise).

---

## OQ-002 — Can records in a past budget period be mutated (update/delete)? ✅ Resolved

**Decision:** Only budget envelopes are locked. Incomes and expenses are actuals and stay editable regardless of how old their budget period is.

**Implementation:** `BudgetEnvelopeService` throws `UnprocessableEntityException` (422) on create, update and delete when the period's `year/month` is before the current UTC month. The `expense` guard was removed in #30 (it misfired the moment a month rolled over) and the `income` guard was removed afterwards, so past-period expenses and incomes can be created, updated and deleted.

---

## OQ-003 — Soft-delete vs cancellation on RecurringExpense — are both allowed? ✅ Resolved

**Decision:** Soft-delete is equivalent to immediate cancellation — `cancelledAt` is set automatically on delete. Already-generated expense rows are untouched.

**Implementation:** `PrismaRecurringExpenseRepository.delete` sets both `deletedAt` and `cancelledAt` to `now()` atomically. Cancellation via `PATCH /recurring-expenses/:id` (setting `cancelledAt`) remains the "pause" mechanism — it stops future generation without removing the template, and can be reversed by clearing `cancelledAt`.

---

## OQ-004 — What happens to generated expense rows when an InstallmentGroup is soft-deleted? ✅ Resolved

**Decision:** No standalone `DELETE /installment-groups/:id` endpoint will be built. `InstallmentGroup` is a persistence detail created automatically during installment expense creation — it has no independent API surface. Expense rows linked to a group are managed exclusively through `DELETE /expenses/:id`.

**Implementation:** No code changes required. The question of cascade behaviour is moot because the group record cannot be directly deleted via the API.

---

## OQ-005 — Can system-generated expense rows be manually edited or deleted? ✅ Resolved

**Decision:** Allow full edit and delete on all expense rows regardless of origin. Individual installment and recurring rows can be soft-deleted or updated via `DELETE /expenses/:id` and `PATCH /expenses/:id` with no cascade and no special guards based on `installmentGroupId` or `recurringExpenseId`.

- `installmentNumber` is excluded from `UpdateExpenseDTO` and is immutable (resolved in OQ-009)
- Bulk amount changes across an installment group go through `PATCH /installment-groups/:id` (resolved in OQ-009)
- No code changes required; the existing `ExpenseService.update` and `ExpenseService.delete` are already correct

---

## OQ-006 — Should list endpoints support pagination? ✅ Resolved

**Decision:** Lookup tables (Bank, Store, Category, PaymentType) remain unbounded. Transactional records (Expense, Income) use offset-based pagination via `page` + `limit` query params.

**Rationale:** The expense dashboard is not designed for long lists — at most dozens of records per period. Offset-based pagination is sufficient and simpler to implement.

**Affects:** `ExpenseController`, `IncomeController`, and their repositories when built.

---

## OQ-007 — What is the behaviour when the external spend API is unavailable? ✅ Resolved

**Context:** `BudgetEnvelope` actual-spend depends on an external REST API. The spec did not define a fallback strategy if that API is unreachable or returns an error.

**Decision:** Degrade gracefully — return `spentAmount: null` and `spendUpdatedAt: null` and let the client handle the missing value. The envelope endpoints never fail because of the external API. `null` (never `0`) is used so "unavailable" is distinguishable from "nothing spent". Only a failed lookup returns `null`: while a cache entry is still fresh the API is not called, so an outage during that window is not visible and the cached amount (possibly `0`) is returned.

**Implementation:** Already in place:
- `ExpenseServerEnvelopeSpendRepository` calls the external API with a 3 s timeout and validates the response with Zod; it throws on non-2xx, timeout, or invalid payload.
- `BudgetEnvelopeService.getPeriodSpend()` catches any error, logs it, and returns `null`. The API is called once per distinct period.
- An in-memory per-`year-month` cache avoids repeated calls: past periods are cached for the process lifetime (their spend is considered final); current and future periods for 60 s. Known limitation: a snapshot fetched while its period was still open is not refreshed once the period closes, so an expense recorded after that fetch is missing from `spentAmount` until the process restarts. The cache is a performance optimisation only — an expired entry is **not** served when the API is down (no stale-on-error), so the client sees `null` until the API recovers.
- Auto-allocation is not affected: opening a period pre-fills envelopes from the static `BUDGET_ENVELOPE_AMOUNTS` constant and never calls the external API.

**Affects:** `BudgetEnvelopeService`, `ExpenseServerEnvelopeSpendRepository`; no `CacheModule` needed.

---

## OQ-009 — How should updates to installment expenses and their group be handled? ✅ Resolved

**Context:** An installment purchase creates one `InstallmentGroup` record and multiple `Expense` rows spread across budget periods. The current `PATCH /expenses/:id` allows updating individual expense rows (description, amount, dates, etc.), but several questions are unresolved:

**Sub-questions:**

1. **Should `installmentNumber` be updatable?** ✅ Resolved

   **Decision:** `installmentNumber` is immutable — block any attempt to update it. Gaps in the sequence (e.g., #1, #3, #4 after deleting #2) are acceptable and honest: they indicate a payment was cancelled for that slot. The desire to postpone rather than cancel a payment is addressed by a separate planned feature (Installment Deferral in the software spec), which will soft-delete the row and append a new one at the end of the sequence instead.

   **Implementation:** `UpdateExpenseDTO` must not expose `installmentNumber`. No repository changes required.

2. **Should updating a single installment row's `amount` also update the `InstallmentGroup.amountPerInstallment`?** ✅ Resolved

   **Decision:** Amount changes go through the group endpoint (sub-question 3), not through `PATCH /expenses/:id`. `PATCH /expenses/:id` does not cascade — it only updates the individual row for local corrections (e.g., `paidDate`, `description`).

3. **Should there be a `PATCH /installment-groups/:id` endpoint?** ✅ Resolved

   **Decision:** Yes. `PATCH /installment-groups/:id` is the only way to change `amountPerInstallment`. *(Update: `totalInstallments` was originally also patchable, but it is now read-only — updating it never added or removed expense rows and left the group inconsistent; see issue #56.)* On update, the new `amountPerInstallment` is propagated to all non-deleted linked expense rows whose `budgetPeriod.year/month` is **≥ the current calendar month** — past rows are left untouched. `paymentIntervalDays` and `firstPurchaseDate` are immutable (changing them would require recomputing `dueDate` on all linked rows and potentially moving rows between budget periods).

   **Implementation:** Requires a full `InstallmentGroup` domain stack: `InstallmentGroupRepository` (abstract), `PrismaInstallmentGroupRepository`, `InstallmentGroupService`, `InstallmentGroupController`, `InstallmentGroupModule`. The Prisma repository update method bulk-updates linked expense rows filtered by their budget period's `year/month >= current month` in a single transaction.

4. **How should changing `paymentIntervalDays` or `firstPurchaseDate` affect already-generated rows?** ✅ Resolved

   **Decision:** These fields are immutable after group creation — they are not exposed in `UpdateInstallmentGroupDTO`. Recomputing `dueDate` across linked rows and potentially moving them between budget periods is out of scope.

**Affects:** `InstallmentGroupService`, `InstallmentGroupController`, `InstallmentGroupRepository`, `PrismaInstallmentGroupRepository` (new domain stack); `ExpenseService.update` (no changes needed — individual row updates do not cascade)

---

## OQ-008 — Should `RecurringExpense` support being updated after creation? ✅ Resolved

**Decision:** Allow full updates — any field except FK references (`categoryId`, `paymentTypeId`, `bankId`, `storeId`) can be patched; future-generated rows use the new values.

**Implementation:** Already in place — `UpdateRecurringExpenseDTO` exposes `description`, `amount`, and `cancelledAt`. No code changes required.

---

## OQ-010 — Are lookup tables (Category, PaymentType, Bank, Store) shared or per user? ✅ Resolved

**Decision:** Global and shared. There is one set of lookup rows with no `user_id`. Every signed-in user reads them; only users with the `admin` role can create, update or delete them (`403` for everyone else). An admin is otherwise a normal user and sees only their own budget data. Per-user custom lookups are out of scope and can be added later with a nullable `user_id`.

**Implementation (planned):** `@Roles(["admin"])` on the write routes of the four lookup controllers. Uniqueness (names, ignoring case) and the delete guard stay global and unscoped by user: deletion returns `409` only while there are **active** references (active recurring expenses, or expenses and envelopes in the current or a future period; past-period references do not block), and the check covers every user's data. See [authentication.md](authentication.md#43-roles) and [ADR-008](architecture-decisions.md#adr-008-lookup-tables-are-global-with-admin-only-writes).

---

## OQ-011 — How does the external spend API map to individual users? ✅ Resolved

**Decision:** A nullable `external_user_id` column on `users`, set by the owner through the admin API. A user without one gets `spentAmount: null` and `spendUpdatedAt: null`, the same degradation as OQ-007. The spend cache key includes the user and the mapping (`userId + externalUserId + year-month`). `EXPENSE_API_USER_ID` is removed from the environment.

**Implementation (done):** `BudgetEnvelopeService` reads the user's `external_user_id` through `EnvelopeSpendUserRepository` and passes it to `ExpenseServerEnvelopeSpendRepository`; the env schema no longer has `EXPENSE_API_USER_ID`. See [authentication.md](authentication.md#44-external-spend-api-mapping).

---

## OQ-012 — Which transactional email provider is used? ⏳ Future scope

**Context:** Self-service password reset, email verification and magic links need outgoing email. Phase 1 of [authentication.md](authentication.md#8-roadmap) does **not** need it, because users are created by the owner and passwords are reset through the admin API.

**State:** Deferred. To be decided when one of those features is scheduled: provider (for example Resend or SES), sender domain with SPF/DKIM, and whether email verification is required.

---

## OQ-013 — Is sign-up open to anyone or restricted? ✅ Resolved

**Decision:** Restricted. There is no public sign-up and no sign-up page. The owner creates users manually through an admin API protected by an API key. See [authentication.md](authentication.md#31-user-management-admin-api).

**Implementation (planned):** `emailAndPassword.disableSignUp: true`; `admin` plugin used server-side; `AdminUsersController` guarded by `ADMIN_API_KEY`.

---

## OQ-014 — What happens to a user's data when the user is deleted? ✅ Resolved (deferred)

**Decision:** There is no user deletion and no ban in this version, so the question does not arise. The admin API has no delete or ban endpoint; a user who must lose access has their password reset to a random value, which also revokes their sessions. If deletion is ever added it needs its own decision on data retention (block while data exists, cascade, or ban instead).

---

## OQ-015 — What are the production URLs, and do Vercel preview deployments need to sign in?

**Context:** `FRONTEND_ORIGIN`, `BETTER_AUTH_URL` and the Better Auth trusted origins depend on the real frontend and API domains. Passkeys (future scope) are also bound to the production domain.

**State:** Open. Not needed to implement or test locally (`http://localhost:3001` for the frontend); needed before the first deployment. Default if not decided: no preview-deployment sign-in, no wildcard origins.

**Related: client IP behind the proxy.** The sign-in rate limit is keyed on the client IP. The server uses the TCP peer address (`src/infra/auth/client-ip.middleware.ts`), never `x-forwarded-for`, because a caller can forge that header. Behind the Next.js proxy the peer is the proxy, so all users share one bucket of 5 sign-in attempts per minute. That is safe but coarse. Options, to be chosen with the hosting decision:

1. **Trusted proxy (preferred if the hosting allows it).** Put the API behind infrastructure with a known address, such as a load balancer or ingress, and trust only it. The server reads `x-forwarded-for` from the right and skips trusted proxies until it reaches the first untrusted address, which is the client (Better Auth: `advanced.ipAddress.trustedProxies`). Vercel's outbound addresses are not a fixed range without a static-IP option, so Vercel itself cannot be listed. **If Vercel stays in the chain, this option does not identify visitors:** the chain holds the visitor and a Vercel address, trusting only the ingress makes the Vercel address the first untrusted hop, and the server selects it, so all users share one bucket again. This option only works when the API receives traffic directly from the visitors' side of the chain (the ingress sees the browser's address). It is also unverified what the Next.js rewrite forwards in `x-forwarded-for`.
2. **Next.js passes the client IP explicitly.** Next.js sends the visitor's IP in a custom header together with a shared secret that the API checks. This is the authenticated way to identify visitors while Vercel stays in the chain: the API trusts the header only when the secret matches, so a caller cannot forge it. It works without fixed addresses but adds a secret to manage and rotate.
3. **Keep the shared bucket.** Acceptable for a handful of users. Five users signing in within the same minute could lock each other out.

Default if not decided: option 3.
