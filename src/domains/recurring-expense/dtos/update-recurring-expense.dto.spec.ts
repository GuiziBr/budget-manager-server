import { describe, expect, it } from "vitest"
import { updateRecurringExpenseSchema } from "./update-recurring-expense.dto"

describe("updateRecurringExpenseSchema", () => {
	it("accepts cancelledAt null and keeps it null", () => {
		const result = updateRecurringExpenseSchema.safeParse({ cancelledAt: null })
		expect(result.success).toBe(true)
		expect(result.data?.cancelledAt).toBeNull()
	})

	it("coerces a date string for cancelledAt", () => {
		const result = updateRecurringExpenseSchema.safeParse({
			cancelledAt: "2026-12-01"
		})
		expect(result.data?.cancelledAt).toEqual(new Date("2026-12-01"))
	})

	it("still rejects an empty body", () => {
		expect(updateRecurringExpenseSchema.safeParse({}).success).toBe(false)
	})
})
