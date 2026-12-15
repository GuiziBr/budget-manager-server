# Recurring Expense API

Base route: `/recurring-expenses`. A recurring expense is a template that is copied as an expense into every budget period opened while it is active. Templates are created indirectly via `POST /expenses` with `type: "recurring"` ([expense.md](expense.md)); there is no create endpoint here.

## Resource

| Field | Type | Notes |
|---|---|---|
| `id` | uuid | |
| `categoryId` | uuid | |
| `paymentTypeId` | uuid | |
| `bankId` | uuid \| null | |
| `storeId` | uuid \| null | |
| `description` | string | |
| `amount` | number | |
| `startedAt` | date | first day (UTC) of the month of the `budgetPeriodId` selected in the `POST /expenses` request that created it |
| `cancelledAt` | date \| null | `null` while active |
| `monthsAlreadyPaid` | integer | ≥ 0, default `0`. Months already paid before the template was registered. Added to the count in the expenses' `monthsRunning` ([expense.md](expense.md)) |
| `createdAt` | date | |
| `updatedAt` | date | |
| `deletedAt` | date \| null | always `null` |

A template is copied into a new period when `startedAt` ≤ first day of that month and `cancelledAt` is `null` or ≥ first day of that month.

## GET /recurring-expenses

List all templates (active, cancelled and future). No filtering or pagination.

- **200** `RecurringExpense[]`
- **500**

## GET /recurring-expenses/:id

- **200** `RecurringExpense`
- **400** `id` is not a UUID
- **404** template not found
- **500**

## PATCH /recurring-expenses/:id

| Field | Type | Rules |
|---|---|---|
| `description` | string | non-empty |
| `amount` | number | monetary amount |
| `cancelledAt` | date \| null | a date must be ≥ first day of the current UTC month; `null` clears the cancellation (reactivates the template) |
| `monthsAlreadyPaid` | integer | ≥ 0 |

At least one field is required. Changes to `description`, `amount` and `cancelledAt` affect only periods opened afterwards; expenses already generated are not modified. The exception is `monthsAlreadyPaid`: `monthsRunning` is calculated from the template on every read, so changing it also changes `monthsRunning` on the template's existing expenses, past ones included. Sending `cancelledAt: null` reactivates a cancelled or ending template: it is included again in periods opened afterwards (any period opened later whose month is on or after `startedAt`, including past months not yet opened), and periods already opened are not modified. A soft-deleted template cannot be reactivated, and neither can one whose category, payment type, bank or store has been soft-deleted (both **404**).

Example (the date is a placeholder: it must be on or after the first day of the current UTC month, so update it to a current or future date, otherwise the request returns `400`):

```json
{ "cancelledAt": "2026-12-01" }
```

Reactivate a template:

```json
{ "cancelledAt": null }
```

- **200** updated `RecurringExpense`
- **400** `id` not a UUID, invalid body, empty body, or `cancelledAt must be on or after the first day of the current month`
- **404** template not found
- **500**

## DELETE /recurring-expenses/:id

Soft-deletes the template and sets `cancelledAt` to now. Previously generated expenses are kept.

- **204** no body
- **400** `id` is not a UUID
- **404** template not found
- **500**
