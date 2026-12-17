import { afterAll, beforeAll, describe, expect, it } from "vitest"
import {
	api,
	boot,
	cleanup,
	cookieOf,
	email,
	run,
	type Server
} from "./helpers/e2e-app"

// Cross-tenant checks for every user-owned domain: user B must never read,
// update or delete user A's records, and another user's record is reported as
// 404, never 403 (authentication.md, section 4.2).
describe("tenancy: users only see their own budget data", () => {
	let server: Server
	let h: ReturnType<typeof api>
	let a: string
	let b: string
	let boss: string
	let categoryId: string
	let paymentTypeId: string

	const now = new Date()
	const year = now.getUTCFullYear()
	const month = now.getUTCMonth() + 1

	const as = (cookie: string, method: string, path: string, body?: unknown) =>
		h.call(method, path, { key: null, cookie, body })
	// Only the response fields these tests read
	type ApiRow = {
		id: string
		description: string
		recurringExpenseId: string
		installment: { id: string }
		total: number
		data: unknown[]
	}
	const json = async (res: Response) => (await res.json()) as ApiRow
	const jsonList = async (res: Response) => (await res.json()) as ApiRow[]

	async function signedIn(name: string, role: "user" | "admin") {
		const mail = email(name)
		const created = await h.admin("POST", "", {
			name,
			email: mail,
			password: "correct-horse-1",
			role
		})
		expect(created.status).toBe(201)
		const res = await h.signIn(mail, "correct-horse-1")
		expect(res.status).toBe(200)
		return cookieOf(res)
	}

	// ids of user A's records
	const ids = {} as Record<
		| "period"
		| "income"
		| "expense"
		| "recurringExpense"
		| "installmentGroup"
		| "envelope",
		string
	>

	beforeAll(async () => {
		server = await boot()
		h = api(server)
		a = await signedIn("tenant-a", "user")
		b = await signedIn("tenant-b", "user")
		boss = await signedIn("tenant-boss", "admin")

		categoryId = (
			await json(
				await as(boss, "POST", "/categories", {
					name: `Cat ${run}`,
					hasBudgetEnvelope: true
				})
			)
		).id
		paymentTypeId = (
			await json(
				await as(boss, "POST", "/payment-types", {
					name: `Pay ${run}`,
					hasStatement: false
				})
			)
		).id

		// User A builds one record of every kind.
		const period = await as(a, "POST", "/budget-periods", { year, month })
		expect(period.status).toBe(201)
		ids.period = (await json(period)).id

		const income = await as(a, "POST", "/incomes", {
			budgetPeriodId: ids.period,
			description: "A salary",
			amount: 1000,
			isSalary: true
		})
		expect(income.status).toBe(201)
		ids.income = (await json(income)).id

		const base = {
			budgetPeriodId: ids.period,
			categoryId,
			paymentTypeId
		}
		const expense = await as(a, "POST", "/expenses", {
			...base,
			type: "one-time",
			description: "A one-time",
			amount: 10
		})
		expect(expense.status).toBe(201)
		ids.expense = (await json(expense)).id

		const recurring = await as(a, "POST", "/expenses", {
			...base,
			type: "recurring",
			description: "A recurring",
			amount: 20
		})
		expect(recurring.status).toBe(201)
		ids.recurringExpense = (await json(recurring)).recurringExpenseId

		const installment = await as(a, "POST", "/expenses", {
			...base,
			type: "installment",
			description: "A installment",
			amountPerInstallment: 30,
			totalInstallments: 2,
			// 31 days always lands the second installment outside the current month,
			// so the expected expense count does not depend on the run date
			paymentIntervalDays: 31,
			firstPurchasedAt: now.toISOString().slice(0, 10)
		})
		expect(installment.status).toBe(201)
		ids.installmentGroup = (await json(installment)).installment.id

		// The period opened with an envelope for the envelope category.
		const envelopes = await jsonList(
			await as(a, "GET", `/budget-envelopes?budgetPeriodId=${ids.period}`)
		)
		expect(envelopes.length).toBeGreaterThan(0)
		ids.envelope = envelopes[0].id
	})

	afterAll(async () => {
		const { DatabaseService } = await import(
			"@/infra/database/database.service"
		)
		const db = server.app.get(DatabaseService)
		const where = { user: { email: { endsWith: `-${run}@e2e.test` } } }
		await db.expense.deleteMany({ where })
		await db.budgetEnvelope.deleteMany({ where })
		await db.income.deleteMany({ where })
		await db.recurringExpense.deleteMany({ where })
		await db.installmentGroup.deleteMany({ where })
		await db.budgetPeriod.deleteMany({ where })
		await db.category.deleteMany({ where: { name: { endsWith: run } } })
		await db.paymentType.deleteMany({ where: { name: { endsWith: run } } })
		await cleanup(server)
		await server.app.close()
	})

	it("owner can read their own records", async () => {
		for (const path of [
			`/budget-periods/${ids.period}`,
			`/incomes/${ids.income}`,
			`/expenses/${ids.expense}`,
			`/recurring-expenses/${ids.recurringExpense}`,
			`/installment-groups/${ids.installmentGroup}`,
			`/budget-envelopes/${ids.envelope}`
		]) {
			expect((await as(a, "GET", path)).status, path).toBe(200)
		}
	})

	it("does not expose the owner id in responses", async () => {
		const res = await json(await as(a, "GET", `/expenses/${ids.expense}`))
		expect(res).not.toHaveProperty("userId")
		const period = await json(
			await as(a, "GET", `/budget-periods/${ids.period}`)
		)
		expect(period).not.toHaveProperty("userId")
	})

	it("reports another user's record as 404 on read, update and delete", async () => {
		const cases: [string, string, unknown?][] = [
			["GET", `/budget-periods/${ids.period}`],
			["DELETE", `/budget-periods/${ids.period}`],
			["GET", `/incomes/${ids.income}`],
			["PATCH", `/incomes/${ids.income}`, { description: "hijack" }],
			["DELETE", `/incomes/${ids.income}`],
			["GET", `/expenses/${ids.expense}`],
			["PATCH", `/expenses/${ids.expense}`, { description: "hijack" }],
			["DELETE", `/expenses/${ids.expense}`],
			["GET", `/recurring-expenses/${ids.recurringExpense}`],
			[
				"PATCH",
				`/recurring-expenses/${ids.recurringExpense}`,
				{ description: "hijack" }
			],
			["DELETE", `/recurring-expenses/${ids.recurringExpense}`],
			["GET", `/installment-groups/${ids.installmentGroup}`],
			[
				"PATCH",
				`/installment-groups/${ids.installmentGroup}`,
				{ amountPerInstallment: 1 }
			],
			["GET", `/budget-envelopes/${ids.envelope}`],
			["PATCH", `/budget-envelopes/${ids.envelope}`, { allocatedAmount: 1 }],
			["DELETE", `/budget-envelopes/${ids.envelope}`]
		]
		for (const [method, path, body] of cases) {
			const res = await as(b, method, path, body)
			expect(res.status, `${method} ${path}`).toBe(404)
		}
		// nothing changed for the owner
		const expense = await json(await as(a, "GET", `/expenses/${ids.expense}`))
		expect(expense.description).toBe("A one-time")
		expect((await as(a, "GET", `/budget-periods/${ids.period}`)).status).toBe(
			200
		)
	})

	it("keeps lists free of other users' rows", async () => {
		for (const path of [
			"/budget-periods",
			"/incomes",
			"/recurring-expenses",
			"/budget-envelopes"
		]) {
			expect(await jsonList(await as(b, "GET", path)), path).toEqual([])
		}
		const expenses = await json(await as(b, "GET", "/expenses"))
		expect(expenses.total).toBe(0)
		expect(expenses.data).toEqual([])
		// also through the raw-SQL sort path
		const sorted = await json(
			await as(b, "GET", "/expenses?sortBy=description")
		)
		expect(sorted.total).toBe(0)
		const sortedByBank = await json(
			await as(b, "GET", "/expenses?sortBy=bankName")
		)
		expect(sortedByBank.total).toBe(0)
		expect((await json(await as(a, "GET", "/expenses"))).total).toBe(3)
		expect(
			(await json(await as(a, "GET", "/expenses?sortBy=description"))).total
		).toBe(3)
		// LEFT JOIN on banks must not drop bank-less expenses
		expect(
			(await json(await as(a, "GET", "/expenses?sortBy=bankName"))).total
		).toBe(3)
	})

	it("rejects payloads that point at another user's period (404)", async () => {
		const income = await as(b, "POST", "/incomes", {
			budgetPeriodId: ids.period,
			description: "x",
			amount: 1
		})
		expect(income.status).toBe(404)
		const expense = await as(b, "POST", "/expenses", {
			budgetPeriodId: ids.period,
			categoryId,
			paymentTypeId,
			type: "one-time",
			description: "x",
			amount: 1
		})
		expect(expense.status).toBe(404)
		const envelope = await as(b, "POST", "/budget-envelopes", {
			budgetPeriodId: ids.period,
			categoryId,
			allocatedAmount: 1
		})
		expect(envelope.status).toBe(404)
	})

	it("ignores or rejects a client-sent userId", async () => {
		const own = await json(
			await as(b, "POST", "/budget-periods", { year, month })
		)
		const income = await as(b, "POST", "/incomes", {
			budgetPeriodId: own.id,
			description: "B income",
			amount: 5,
			userId: "00000000-0000-4000-8000-000000000000"
		})
		expect(income.status).toBe(201)
		// B sees its own row, so it was not attached to the forged owner
		expect((await jsonList(await as(b, "GET", "/incomes"))).length).toBe(1)
		const envelope = await as(b, "POST", "/budget-envelopes", {
			budgetPeriodId: own.id,
			categoryId,
			allocatedAmount: 1,
			userId: "00000000-0000-4000-8000-000000000000"
		})
		expect(envelope.status).toBe(400)
	})

	it("allows the same year and month for different users", async () => {
		// user B opened the current month in the previous test
		const periods = await jsonList(await as(b, "GET", "/budget-periods"))
		expect(periods).toHaveLength(1)
		expect(periods[0].id).not.toBe(ids.period)
		const again = await as(b, "POST", "/budget-periods", { year, month })
		expect(again.status).toBe(409)
	})

	it("opens a period for a user without copying another user's installments or recurring rows", async () => {
		// user B opens next month: A's installment/recurring rows must not appear
		const next = new Date(Date.UTC(year, month, 1))
		const nextYear = next.getUTCFullYear()
		const nextMonth = next.getUTCMonth() + 1
		if (nextYear > year + 1) return
		const opened = await as(b, "POST", "/budget-periods", {
			year: nextYear,
			month: nextMonth
		})
		expect(opened.status).toBe(201)
		const periodId = (await json(opened)).id
		const expenses = await json(
			await as(b, "GET", `/expenses?budgetPeriodId=${periodId}`)
		)
		expect(expenses.total).toBe(0)
	})

	it("keeps the lookup delete guard unscoped by user", async () => {
		// A's expense references the category, so an admin who is a different
		// user must still get 409 when deleting it.
		const res = await as(boss, "DELETE", `/categories/${categoryId}`)
		expect(res.status).toBe(409)
		expect(
			(await as(boss, "DELETE", `/payment-types/${paymentTypeId}`)).status
		).toBe(409)
	})
})
