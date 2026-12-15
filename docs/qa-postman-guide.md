# QA — Postman Testing Guide

## Authentication (sign in first)

Every budget and lookup endpoint needs a signed-in user: without a session cookie they answer `401`. The exceptions are `/api/auth/*` (sign-in and session routes) and `/admin/users`, which uses `x-admin-api-key` instead of a session. There is no sign-up. Use the Postman collections "Auth" and "Admin Users" (environment `localhost`).

1. **Server env:** `.env` needs `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `FRONTEND_ORIGIN` and `ADMIN_API_KEY` (see `.env.example`), plus `EXPENSE_API_URL` / `EXPENSE_API_KEY` for envelope spend.
2. **A user to sign in as:** either
   - run `npm run seed` (or `npm run docker:seed`) against a **disposable** database (for the host command set `DATABASE_URL` to the migrated database's host-reachable address first; the template value points at the Compose-internal host `budget-manager-db`): it creates the dev admin from `SEED_USER_EMAIL` / `SEED_USER_PASSWORD` and attaches all seeded data to it, but it **deletes every user's budget periods, expenses, incomes, recurring expenses, installment groups and envelopes** before reseeding; or
   - on a database that already has data, create one with *Admin Users → Create* (`POST /admin/users`, header `x-admin-api-key: {{adminApiKey}}`) with `"role": "admin"`, so the lookup writes in Step 2 work (the default role is `user`, which gets `403` there).
3. **Sign in:** `POST {{base_url}}/api/auth/sign-in/email` with `{ "email": "...", "password": "..." }`. Expected `200`; Postman's cookie jar stores `better-auth.session_token` and sends it on later requests. Postman sends no `Origin` header, which the server accepts. If you add one, it must equal `FRONTEND_ORIGIN`.
4. `GET {{base_url}}/api/auth/get-session` returns the session and user (`role`, never `externalUserId`). `POST {{base_url}}/api/auth/sign-out` ends it.

The seeded user has role `admin`, so the lookup writes in Step 2 work. To test as a plain user, sign in as the seeded regular user (`SEED_REGULAR_USER_EMAIL`, role `user`, same data as the admin) or create another user (role defaults to `user`) (Postman keeps one session per cookie jar, so clear cookies between users).

### Auth scenarios

| Request | Expected |
|---|---|
| Any budget or lookup endpoint (for example `GET /banks`) with no cookie, or after sign-out | `401` `{ "message": "Unauthorized", "statusCode": 401 }` |
| `POST /api/auth/sign-in/email` with a wrong password or unknown email | `401` `code: "INVALID_EMAIL_OR_PASSWORD"` (same body for both) |
| `POST /api/auth/sign-up/email` | `400` `EMAIL_PASSWORD_SIGN_UP_DISABLED` |
| Any `/api/auth/admin/*` route, even as an admin | `404` |
| `/admin/users` without `x-admin-api-key`, with a wrong key, or with only a session cookie | `401` |
| `POST /banks` (or any lookup `POST` / `PATCH` / `DELETE`) as a plain `user` | `403` `Insufficient permissions`; the `GET` routes still return `200` |
| `POST /banks` as an `admin` | `201` |
| Any `POST` with a header `Origin: https://evil.example` | `403` |
| Any `POST` to a budget or lookup route with a non-JSON body (for example `Content-Type: text/plain`) | `415` (Better Auth's own routes follow its rules, see [APIs/auth.md](APIs/auth.md)) |
| Repeated wrong-password sign-ins from the same machine | `429` after the limit |

### Cross-user scenarios (tenancy)

Needs two users, A and B, each with their own session (clear cookies when switching).

| Step | Expected |
|---|---|
| As A, create a budget period, envelope, income and expense; note their ids | `201` |
| As B, `GET` each of A's records by id | `404` (never `403`) |
| As B, `DELETE` each of A's records, and `PATCH` those that have a `PATCH` route (not budget periods, which are immutable: check their ownership with `GET` and `DELETE`) | `404`; A's data is unchanged |
| As B, list the same resources | `200` and none of A's records appear |
| As B, create a period for the same year and month as A's | `201` (uniqueness is per user) |
| As B, create an expense or income whose `budgetPeriodId` is A's period | `404` |
| As B, send `userId` in a request body | ignored or rejected (`400`); the record is created for B |
| As A, `DELETE` a lookup that only B's current or future data uses (as admin) | `409`; the delete guard looks at every user's data |

## Environment Setup

Create a Postman Environment with these variables:

| Variable | Value |
|---|---|
| `base_url` | `http://localhost:3000` (Docker Compose publishes the API on `http://localhost:3002`) |
| `adminApiKey` | the server's `ADMIN_API_KEY` (only for `/admin/users` requests; keep it a secret variable) |
| `bank_id` | *(fill after GET /banks)* |
| `category_id` | *(fill after GET /categories)* |
| `payment_type_id` | *(fill after GET /payment-types)* |
| `store_id` | *(fill after GET /stores)* |
| `budget_period_id` | *(fill after POST /budget-periods)* |
| `budget_envelope_id` | *(fill after POST /budget-envelopes)* |
| `income_id` | *(fill after POST /incomes)* |
| `recurring_expense_id` | *(fill after GET /recurring-expenses — a `/recurring-expenses` record ID, not an expense ID)* |
| `one_time_expense_id` | *(fill after POST /expenses, type `one-time`)* |
| `recurring_linked_expense_id` | *(fill after POST /expenses, type `recurring` — the Expense `id`)* |
| `installment_expense_id` | *(fill after POST /expenses, type `installment` — the Expense `id`)* |
| `installment_group_id` | *(fill after POST installment expense)* |
| `temp_lookup_id` | *(throwaway ID from the Step 2 POST — never reuse `bank_id`, `category_id`, etc.)* |

All requests use header `Content-Type: application/json`.

---

## Recommended Test Order (dependency chain)

```
0. POST /api/auth/sign-in/email                         ← session cookie, needed for everything below
1. GET  /banks, /categories, /payment-types, /stores   ← capture IDs
2. POST /budget-periods                                 ← capture budget_period_id
3. POST /budget-envelopes                               ← requires budget_period_id + category_id
4. POST /incomes                                        ← requires budget_period_id
5. POST /expenses (one-time)                            ← requires all lookup IDs
6. POST /expenses (recurring)                           ← creates recurring-expense record
7. GET  /recurring-expenses                             ← capture recurring_expense_id
8. POST /expenses (installment)                         ← creates installment-group record
9. GET  /installment-groups/:id                         ← use installment.id from step 8
```

---

## Step 1 — Seed Lookup Table IDs

These tables already have data. Fetch them to capture IDs for use in later requests.

### Banks

```
GET {{base_url}}/banks
```
Expected: `200` array of banks. Copy an `id` → `bank_id`.

```
GET {{base_url}}/banks/{{bank_id}}
```
Expected: `200` single bank object.

### Categories

```
GET {{base_url}}/categories
```
Expected: `200` array. Copy an `id` where `hasBudgetEnvelope: true` → `category_id`.

```
GET {{base_url}}/categories/{{category_id}}
```

### Payment Types

```
GET {{base_url}}/payment-types
```
Expected: `200` array. Copy an `id` → `payment_type_id`.

```
GET {{base_url}}/payment-types/{{payment_type_id}}
```

### Stores

```
GET {{base_url}}/stores
```
Expected: `200` array. Copy an `id` → `store_id`.

```
GET {{base_url}}/stores/{{store_id}}
```

---

## Step 2 — CRUD on Lookup Tables (verify full cycles)

These domains share the same shape. Verify the full cycle for each.

### Create a Bank

```
POST {{base_url}}/banks
Body:
{
  "name": "Test Bank"
}
```
Expected: `201` with the new bank object. Copy its `id` → `temp_lookup_id`.

### Update a Bank

```
PATCH {{base_url}}/banks/{{temp_lookup_id}}
Body:
{
  "name": "Updated Bank Name"
}
```
Expected: `200` updated object.

### Delete a Bank

```
DELETE {{base_url}}/banks/{{temp_lookup_id}}
```
Expected: `204` no body. Always use the throwaway ID from the POST above, never the `bank_id` captured in Step 1 (later expense requests need it).

Repeat the same CRUD pattern for `/categories`, `/payment-types`, and `/stores` — in each case POST a new record, capture its `id` into `temp_lookup_id`, and use that for the PATCH and DELETE.

- **Categories** have an extra required boolean field `hasBudgetEnvelope`.
- **Payment types** have an extra required boolean field `hasStatement`.

**Error cases to verify:**

| Request | Expected |
|---|---|
| `GET /banks/not-a-uuid` | `400` |
| `GET /banks/00000000-0000-0000-0000-000000000000` | `404` |
| `POST /banks` with `{}` | `400` (validation error; issues under `message` array) |

---

## Step 3 — Budget Period

Budget periods have no update endpoint.

### Create

```
POST {{base_url}}/budget-periods
Body:
{
  "year": 2026,
  "month": 4
}
```
Expected: `201`. Copy the returned `id` → `budget_period_id`.

### List all

```
GET {{base_url}}/budget-periods
```
Expected: `200` array.

### Get by ID

```
GET {{base_url}}/budget-periods/{{budget_period_id}}
```
Expected: `200`.

### Delete

```
DELETE {{base_url}}/budget-periods/{{budget_period_id}}
```
Expected: `204`. Create a second period just for this — delete only one not needed downstream.

**Error cases:**

| Request | Expected |
|---|---|
| `POST` with `month: 13` | `400` |
| `POST` with `year: 1999` | `400` |

---

## Step 4 — Budget Envelope

Requires `budget_period_id` and a `category_id` where `hasBudgetEnvelope: true`.

### Create

```
POST {{base_url}}/budget-envelopes
Body:
{
  "budgetPeriodId": "{{budget_period_id}}",
  "categoryId": "{{category_id}}",
  "allocatedAmount": 1500.00
}
```
Expected: `201`. Copy `id` → `budget_envelope_id`. The body includes the read-only `spentAmount` and `spendUpdatedAt` (see "Envelope spend" below).

### List (unfiltered)

```
GET {{base_url}}/budget-envelopes
```

### List filtered by period

```
GET {{base_url}}/budget-envelopes?budgetPeriodId={{budget_period_id}}
```
Expected: `200` array containing only envelopes for that period. Each envelope has `spentAmount` and `spendUpdatedAt`.

### Get by ID

```
GET {{base_url}}/budget-envelopes/{{budget_envelope_id}}
```

### Update

```
PATCH {{base_url}}/budget-envelopes/{{budget_envelope_id}}
Body:
{
  "allocatedAmount": 2000.00
}
```
Expected: `200`.

### Delete

```
DELETE {{base_url}}/budget-envelopes/{{budget_envelope_id}}
```
Expected: `204`.

**Error cases:**

| Request | Expected |
|---|---|
| `PATCH` with `{}` | `400` (at least one field required) |
| `POST` with `allocatedAmount: 0` | `400` (must be positive) |
| `POST` with `allocatedAmount: 100000000` | `400` (exceeds max) |
| `POST` or `PATCH` with `spentAmount` or `spendUpdatedAt` in the body | `400` (read-only, unknown field) |

### Envelope spend

`spentAmount` comes from the expense server (`GET /balance/envelopes/:year/:month`, Postman: *Expenses Server → Balance → Get Envelope Balance*). It needs `EXPENSE_API_URL` and `EXPENSE_API_KEY` in this server's `.env`, and the signed-in user needs an `external_user_id`. Set it in Postman with *Admin Users → Update* (`PATCH /admin/users/:id`, header `x-admin-api-key: {{adminApiKey}}`, body `{ "externalUserId": "<id known to the expense server>" }`); send `{ "externalUserId": null }` to clear it. The external `id` must equal our category `id`, and the external amounts are in cents (this API returns currency units).

| Scenario | Expected |
|---|---|
| As a user with no `external_user_id` and at least one envelope in the period (create one first, otherwise the list is `[]` and nothing is checked), `GET /budget-envelopes?budgetPeriodId=...` | `200`, `spentAmount: null` and `spendUpdatedAt: null` on every envelope; the expense server is not called |
| `GET /budget-envelopes?budgetPeriodId=...` with the expense server up | every envelope has `spentAmount` (number, never negative) and `spendUpdatedAt`; a category missing from the external response gives `0` |
| Repeat the same request within 60 s (current or future period) | same `spendUpdatedAt`, no new external call. Past periods are cached for good |
| Stop the expense server, then list | still `200`; `spentAmount: null` and `spendUpdatedAt: null`; `allocatedAmount` unchanged |
| `PATCH` / `DELETE` an envelope | no external call; `PATCH` response has no spend fields |

---

## Step 5 — Income

### Create (all fields)

```
POST {{base_url}}/incomes
Body:
{
  "budgetPeriodId": "{{budget_period_id}}",
  "description": "Monthly salary",
  "amount": 5000.00,
  "isSalary": true,
  "receivedAt": "2026-04-01"
}
```
Expected: `201`. Copy `id` → `income_id`.

### Create (optional fields omitted)

```
POST {{base_url}}/incomes
Body:
{
  "budgetPeriodId": "{{budget_period_id}}",
  "description": "Freelance payment",
  "amount": 800.00
}
```
Expected: `201` with `isSalary: false` and `receivedAt: null`.

### List (unfiltered)

```
GET {{base_url}}/incomes
```

### List filtered by period

```
GET {{base_url}}/incomes?budgetPeriodId={{budget_period_id}}
```

### Get by ID

```
GET {{base_url}}/incomes/{{income_id}}
```

### Update

```
PATCH {{base_url}}/incomes/{{income_id}}
Body:
{
  "amount": 5200.00,
  "receivedAt": "2026-04-05"
}
```
Expected: `200`.

### Delete

```
DELETE {{base_url}}/incomes/{{income_id}}
```
Expected: `204`.

---

## Step 6 — Expense (three types)

`POST /expenses` is a discriminated union on the `type` field.

### 6a — One-time expense

```
POST {{base_url}}/expenses
Body:
{
  "type": "one-time",
  "budgetPeriodId": "{{budget_period_id}}",
  "categoryId": "{{category_id}}",
  "paymentTypeId": "{{payment_type_id}}",
  "bankId": "{{bank_id}}",
  "storeId": "{{store_id}}",
  "description": "Grocery run",
  "amount": 120.50,
  "purchasedAt": "2026-04-10",
  "dueAt": "2026-05-01",
  "paidAt": "2026-04-10"
}
```
Expected: `201`. Copy `id` → `one_time_expense_id`.

### 6b — Recurring expense

Creates the expense record and a separate recurring-expense record at the same time.

```
POST {{base_url}}/expenses
Body:
{
  "type": "recurring",
  "budgetPeriodId": "{{budget_period_id}}",
  "categoryId": "{{category_id}}",
  "paymentTypeId": "{{payment_type_id}}",
  "bankId": "{{bank_id}}",
  "description": "Netflix",
  "amount": 19.99,
  "purchasedAt": "2026-04-01",
  "monthsAlreadyPaid": 10
}
```
Expected: `201`. Copy `id` → `recurring_linked_expense_id`. `monthsAlreadyPaid` is optional (integer ≥ 0, default `0`, recurring only). The response has `monthsRunning` = `monthsAlreadyPaid` + calendar months from the period's start through this expense's month, so `11` for a first-month expense here. Negative or fractional values return `400`. (`bankId` is required when the selected payment type has `hasStatement: true`; it may be omitted for a payment type with `hasStatement: false`.) After this, proceed to Step 7 to manage the recurring-expense record.

### 6c — Installment expense

Creates the expense record and a separate installment-group record at the same time.

```
POST {{base_url}}/expenses
Body:
{
  "type": "installment",
  "budgetPeriodId": "{{budget_period_id}}",
  "categoryId": "{{category_id}}",
  "paymentTypeId": "{{payment_type_id}}",
  "bankId": "{{bank_id}}",
  "description": "New laptop",
  "amountPerInstallment": 250.00,
  "totalInstallments": 12,
  "paymentIntervalDays": 30,
  "firstPurchasedAt": "2026-04-01"
}
```
Expected: `201`. The response is the first installment Expense: copy its `id` → `installment_expense_id` and its `installment.id` → `installment_group_id`.

> **Budget periods:** installments are spread by due date, and any due month without a budget period is silently skipped (the request still returns `201`). To get all 12 expenses for Step 8, first create a budget period (`POST /budget-periods`) for every month the due dates fall in. With only April 2026 present, only the April installment exists.

### Expense response shape

Every expense response (`GET`, `POST`, `PATCH`) has nested read-only objects instead of flat lookup ids: `category`, `paymentType`, `bank`, `store` (`{ id, name }`, or `null` for bank/store when none), `installment` (`{ id, totalInstallments, paymentIntervalDays, firstPurchasedAt }` for installment expenses, else `null`) and `monthsRunning` (recurring only, else `null`). There are no flat `categoryId`, `paymentTypeId`, `bankId`, `storeId` or `installmentGroupId` fields in responses; request bodies still use the flat ids. After deleting a bank/category used by an old expense, its `bank`/`category` object must still show the old name.

### List (unfiltered, paginated)

```
GET {{base_url}}/expenses
```
Response shape: `{ data, total, page, limit }`.

### List filtered and paginated

```
GET {{base_url}}/expenses?budgetPeriodId={{budget_period_id}}&page=1&limit=10
```

### Get by ID

```
GET {{base_url}}/expenses/{{one_time_expense_id}}
```

### Update

```
PATCH {{base_url}}/expenses/{{one_time_expense_id}}
Body:
{
  "description": "Grocery run (updated)",
  "paidAt": "2026-04-11",
  "amount": 135.00
}
```
Expected: `200`.

### Update — clear an optional date field

```
PATCH {{base_url}}/expenses/{{one_time_expense_id}}
Body:
{
  "paidAt": null
}
```
Expected: `200` with `paidAt: null`.

### Delete

```
DELETE {{base_url}}/expenses/{{one_time_expense_id}}
```
Expected: `204`.

**Error cases:**

| Request | Expected |
|---|---|
| `POST` with `type: "installment"` missing `totalInstallments` | `400` |
| `POST` with `type: "installment"` and `totalInstallments: 1` | `400` (min: 2) |
| `POST` with `type: "one-time"` using installment-only fields | `400` |
| `PATCH` with `{}` | `400` |

---

## Step 7 — Recurring Expense

> There is no `POST /recurring-expenses` endpoint. Recurring expenses are created implicitly when posting an expense with `"type": "recurring"` (Step 6b). Use these endpoints to manage them afterward.

### List all

```
GET {{base_url}}/recurring-expenses
```
Expected: `200` array. Copy an `id` → `recurring_expense_id`.

### Get by ID

```
GET {{base_url}}/recurring-expenses/{{recurring_expense_id}}
```

### Update

```
PATCH {{base_url}}/recurring-expenses/{{recurring_expense_id}}
Body:
{
  "description": "Updated Netflix subscription",
  "amount": 22.99
}
```
Expected: `200`.

### Update months already paid

```
PATCH {{base_url}}/recurring-expenses/{{recurring_expense_id}}
Body:
{
  "monthsAlreadyPaid": 3
}
```
Expected: `200`. `monthsRunning` on the template's expenses changes accordingly.

### Cancel (set cancelledAt)

```
PATCH {{base_url}}/recurring-expenses/{{recurring_expense_id}}
Body:
{
  "cancelledAt": "2026-05-01"
}
```
Expected: `200`.

### Delete

```
DELETE {{base_url}}/recurring-expenses/{{recurring_expense_id}}
```
Expected: `204`. Use a throwaway record, not the one used above.

---

## Step 8 — Installment Group

The installment group is created automatically in Step 6c. There is no list or delete endpoint — only `GET` and `PATCH`.

### Get by ID

```
GET {{base_url}}/installment-groups/{{installment_group_id}}
```
Expected: `200` with group details and all associated installment expenses.

### Update (multiple fields)

```
PATCH {{base_url}}/installment-groups/{{installment_group_id}}
Body:
{
  "amountPerInstallment": 275.00,
  "totalInstallments": 10
}
```
Expected: `200`.

### Update (single field)

```
PATCH {{base_url}}/installment-groups/{{installment_group_id}}
Body:
{
  "amountPerInstallment": 300.00
}
```
Expected: `200`.

**Error cases:**

| Request | Expected |
|---|---|
| `PATCH` with `{}` | `400` |
| `PATCH` with `totalInstallments: 0` | `400` |

---

---

---

# Part 2 — Business Scenario Tests

> Run these after all Part 1 steps pass. These scenarios verify business rules, edge cases, and contracts that a frontend application depends on. Many of them have **unknown** expected outcomes — record what the server actually returns so the frontend team can code against it.

---

## S1 — Referential Integrity on Delete

Tests what happens when you delete a record that other records depend on. The frontend needs this to decide whether to show a warning dialog or handle a cascade.

### S1a — Delete a bank that has expenses

First create a bank, create an expense using that bank, then delete the bank.

```
DELETE {{base_url}}/banks/{{bank_with_expenses_id}}
```
**Record result:** Does it return `204`, `409`, or `400`? Does the expense still return the bank's data afterward?

### S1b — Delete a category that has expenses and budget envelopes

```
DELETE {{base_url}}/categories/{{category_with_expenses_id}}
```
**Record result:** `204`, `409`, or `400`?

### S1c — Delete a budget period that has envelopes, incomes, and expenses

```
DELETE {{base_url}}/budget-periods/{{budget_period_id}}
```
**Record result:** Does it cascade-delete all child records, block with an error, or succeed silently? Immediately follow with:

```
GET {{base_url}}/incomes?budgetPeriodId={{budget_period_id}}
GET {{base_url}}/expenses?budgetPeriodId={{budget_period_id}}
GET {{base_url}}/budget-envelopes?budgetPeriodId={{budget_period_id}}
```
**Record result:** Are child records gone, still there, or does the endpoint return an error?

---

## S2 — Duplicate and Conflict Detection

Tests whether the backend enforces uniqueness rules the frontend would need to know about.

### S2a — Duplicate budget period

Create a period that already exists.

```
POST {{base_url}}/budget-periods
Body:
{
  "year": 2026,
  "month": 4
}
```
(Use a year/month you already created in Part 1.)

**Record result:** `201` (allowed), `409 Conflict`, or `400`?

### S2b — Duplicate budget envelope (same category, same period)

```
POST {{base_url}}/budget-envelopes
Body:
{
  "budgetPeriodId": "{{budget_period_id}}",
  "categoryId": "{{category_id}}",
  "allocatedAmount": 500.00
}
```
(Use the same `budgetPeriodId` and `categoryId` from a previously created envelope.)

**Record result:** `201` (duplicates allowed), `409`, or `400`?

---

## S3 — Soft Delete Consumer Behaviour

Verifies that deleted records behave correctly from a consumer's perspective (cache invalidation, list refresh).

### S3a — GET a deleted record by ID

Delete any record, then immediately fetch it:

```
DELETE {{base_url}}/banks/{{throwaway_bank_id}}

GET {{base_url}}/banks/{{throwaway_bank_id}}
```
**Expected:** `404`. **Record result if different.**

### S3b — Deleted record excluded from list

After the delete above:

```
GET {{base_url}}/banks
```
**Expected:** The deleted bank does not appear in the array. **Record result if different.**

### S3c — DELETE is idempotent

Call delete twice on the same ID:

```
DELETE {{base_url}}/banks/{{throwaway_bank_id}}
DELETE {{base_url}}/banks/{{throwaway_bank_id}}
```
**Record result:** `204` both times, or `404` on the second call?

---

## S4 — Envelope Spend Tracking

The most critical gap for a budget UI. Tests whether envelope responses include any computed spend/balance data.

### S4a — Envelope response after expenses are added

Create a budget envelope, then create one or more expenses in the same period and category. Then fetch the envelope:

```
GET {{base_url}}/budget-envelopes/{{budget_envelope_id}}
```
**Record result:** Does the response include any of these fields?
- `spentAmount`
- `remainingAmount`
- `utilizationPercentage`
- Any other computed field

### S4b — Envelope list with spend data

```
GET {{base_url}}/budget-envelopes?budgetPeriodId={{budget_period_id}}
```
**Record result:** Same question — does each envelope in the list include spend data?

> **If the API returns no spend data on envelopes:** The frontend must aggregate totals client-side from `GET /expenses?budgetPeriodId=...`. Document this explicitly as the expected integration pattern.

---

## S5 — Type-Specific Expense Response Shapes

Verifies which fields are present on each expense type's response, so the frontend knows what to render.

### S5a — GET a one-time expense

```
GET {{base_url}}/expenses/{{one_time_expense_id}}
```
**Record all fields returned.**

### S5b — GET a recurring expense

```
GET {{base_url}}/expenses/{{recurring_linked_expense_id}}
```
**Record all fields returned.** Specifically note:
- Is `recurringExpenseId` present?
- Is `startedAt` present?
- Are installment fields (`amountPerInstallment`, `totalInstallments`) absent?

### S5c — GET an installment expense

```
GET {{base_url}}/expenses/{{installment_expense_id}}
```
**Record all fields returned.** Specifically note:
- Is the nested `installment` object (with `id`) present, and the flat `installmentGroupId` absent?
- Is `amountPerInstallment` present?
- Is `totalInstallments` or `installmentNumber` present?

---

## S6 — Recurring Expense Lifecycle

Tests the business impact of updating and cancelling a recurring expense — specifically whether changes affect past records.

### S6a — Update recurring expense, then check linked expense record

```
PATCH {{base_url}}/recurring-expenses/{{recurring_expense_id}}
Body:
{
  "amount": 99.99,
  "description": "New description"
}
```

Then fetch the original expense that was created alongside this recurring record:

```
GET {{base_url}}/expenses/{{recurring_linked_expense_id}}
```
**Record result:** Did `amount` and `description` change on the expense, or only on the recurring-expense record?

### S6b — Cancel a recurring expense, then attempt a new expense of same type

Set `cancelledAt` on the recurring expense, then try creating a new expense entry for the next month that references the same recurring expense (if the API supports linking them):

```
PATCH {{base_url}}/recurring-expenses/{{recurring_expense_id}}
Body:
{
  "cancelledAt": "2026-05-01"
}
```

**Record result:** Does the response still allow future expense entries to reference this recurring record, or is it locked?

---

## S7 — Installment Group Mutation Effects

Tests what actually changes downstream when an installment group is patched — the frontend's installment schedule display depends on this.

### S7a — Reduce totalInstallments

Create a 6-installment group, then reduce it to 4:

```
PATCH {{base_url}}/installment-groups/{{installment_group_id}}
Body:
{
  "totalInstallments": 4
}
```

Then fetch the group:

```
GET {{base_url}}/installment-groups/{{installment_group_id}}
```
**Record result:** Are installments 5 and 6 deleted? Is `totalInstallments` now 4?

### S7b — Increase totalInstallments

```
PATCH {{base_url}}/installment-groups/{{installment_group_id}}
Body:
{
  "totalInstallments": 8
}
```

```
GET {{base_url}}/installment-groups/{{installment_group_id}}
```
**Record result:** Are new installment expense records created for installments 5–8?

### S7c — Change amountPerInstallment, verify existing records

```
PATCH {{base_url}}/installment-groups/{{installment_group_id}}
Body:
{
  "amountPerInstallment": 999.00
}
```

Fetch one of the individual installment expense records:

```
GET {{base_url}}/expenses/{{installment_expense_id}}
```
**Record result:** Did `amount` update on the individual expense, or only on the group-level record?

---

## S8 — Explicit Null vs Omitted Fields

Tests that a frontend form can explicitly clear optional foreign keys and dates, not just omit them.

### S8a — Create expense with explicit null bank and store

```
POST {{base_url}}/expenses
Body:
{
  "type": "one-time",
  "budgetPeriodId": "{{budget_period_id}}",
  "categoryId": "{{category_id}}",
  "paymentTypeId": "{{payment_type_id}}",
  "bankId": null,
  "storeId": null,
  "description": "Cash purchase",
  "amount": 50.00
}
```
**Expected:** `201`. **Record result if `400`.**

### S8b — Clear a bank from an existing expense

```
PATCH {{base_url}}/expenses/{{one_time_expense_id}}
Body:
{
  "bankId": null
}
```
**Expected:** `200` with `bankId: null`. **Record result if different.**

### S8c — Clear `receivedAt` from an income

```
PATCH {{base_url}}/incomes/{{income_id}}
Body:
{
  "receivedAt": null
}
```
**Expected:** `200` with `receivedAt: null`. **Record result if different.**

---

## S9 — Empty State List Responses

Tests what a list endpoint returns when there is no data — the frontend distinguishes empty state from an error.

### S9a — Expenses for a brand-new period

Create a fresh budget period, then query expenses for it without adding any:

```
POST {{base_url}}/budget-periods
Body: { "year": 2025, "month": 1 }

GET {{base_url}}/expenses?budgetPeriodId={{new_empty_period_id}}
```
**Expected:** `200` with `{ data: [], total: 0, page: 1, limit: <default> }`. **Record actual shape.**

### S9b — Envelopes for a brand-new period

```
GET {{base_url}}/budget-envelopes?budgetPeriodId={{new_empty_period_id}}
```
**Expected:** `200` with `[]`. **Record actual shape.**

### S9c — Incomes for a brand-new period

```
GET {{base_url}}/incomes?budgetPeriodId={{new_empty_period_id}}
```
**Expected:** `200` with `[]`. **Record actual shape.**

---

## S10 — Pagination Defaults and Edge Cases

### S10a — Default pagination values

```
GET {{base_url}}/expenses
```
**Record result:** What are the default `page` and `limit` values in the response?

### S10b — Page beyond total

With fewer than 100 expenses total, request a page that doesn't exist:

```
GET {{base_url}}/expenses?page=9999&limit=10
```
**Record result:** `{ data: [], total: N, page: 9999, limit: 10 }` or `404`?

### S10c — Limit at maximum boundary

```
GET {{base_url}}/expenses?page=1&limit=100
```
**Expected:** `200`.

### S10d — Limit exceeds maximum

```
GET {{base_url}}/expenses?page=1&limit=101
```
**Expected:** `400`. **Record result if different.**

---

## S11 — List Sort Order

Tests the default ordering of each list so the frontend knows whether client-side sorting is needed.

### S11a — Budget periods

```
GET {{base_url}}/budget-periods
```
**Record result:** Are they sorted by `year`/`month` ascending, descending, or by `createdAt`?

### S11b — Expenses

```
GET {{base_url}}/expenses
```
**Record result:** What field determines order? `purchasedAt`? `createdAt`? Newest first or oldest first?

### S11c — Lookup tables (banks, categories, stores, payment types)

```
GET {{base_url}}/banks
GET {{base_url}}/categories
```
**Record result:** Alphabetical by `name`, or by insertion order?

---

## S12 — Category hasBudgetEnvelope Enforcement

### S12a — Create envelope for a non-envelope category

Find or create a category where `hasBudgetEnvelope: false`, then try:

```
POST {{base_url}}/budget-envelopes
Body:
{
  "budgetPeriodId": "{{budget_period_id}}",
  "categoryId": "{{non_envelope_category_id}}",
  "allocatedAmount": 100.00
}
```
**Record result:** `400`, `422`, or `201` (allowed)?

---

## Validation Error Reference

All validation failures return `400` with this shape (Zod v4 format). The Zod
issues are returned under `message` (an **array**), alongside `error` and
`statusCode`:

```json
{
  "message": [
    {
      "origin": "string",
      "code": "too_small",
      "minimum": 1,
      "inclusive": true,
      "path": ["name"],
      "message": "Too small: expected string to have >=1 characters"
    }
  ],
  "error": "Bad Request",
  "statusCode": 400
}
```

A missing required field produces an `invalid_type` issue instead:

```json
{
  "message": [
    {
      "expected": "boolean",
      "code": "invalid_type",
      "path": ["hasBudgetEnvelope"],
      "message": "Invalid input: expected boolean, received undefined"
    }
  ],
  "error": "Bad Request",
  "statusCode": 400
}
```

Not-found errors return `404`:

```json
{
  "statusCode": 404,
  "message": "Bank not found"
}
```

### Monetary Amount Rules

Applies to all `amount`, `allocatedAmount`, and `amountPerInstallment` fields:

- Must be a positive number
- Maximum value: `99,999,999.99`
- At most 2 decimal places
