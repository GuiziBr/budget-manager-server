import { afterAll, beforeAll, describe, expect, it } from "vitest"
import {
	api,
	as,
	body,
	boot,
	purge,
	type Server,
	signedIn
} from "./helpers/e2e-app"
import {
	addDays,
	createLookups,
	iso,
	type Lookups,
	openPeriod,
	UNKNOWN_ID,
	ym
} from "./helpers/fixtures"

// biome-ignore lint/suspicious/noExplicitAny: tests read ad-hoc response fields
type Row = Record<string, any>

describe("budget periods", () => {
	let server: Server
	let h: ReturnType<typeof api>
	// validation, unknown ids and the scenarios that each use their own month
	let user: ReturnType<typeof as>
	let lk: Lookups
	const now = new Date()
	const { year, month } = ym(now)

	beforeAll(async () => {
		server = await boot()
		h = api(server)
		const boss = as(h, await signedIn(h, "period-boss", "admin"))
		user = as(h, await signedIn(h, "period-user", "user"))
		lk = await createLookups(boss, "period")
	})
	afterAll(() => purge(server))

	// Scenarios whose data would collide get their own user (opening and
	// deleting). The rest share `user` but each uses a month of its own, so all
	// of them pass alone and in any order. Sign-ins are capped at 5 per app
	// (see auth-rate-limit), so users are not created per scenario.
	const newUser = async (label: string) =>
		as(h, await signedIn(h, `period-${label}`, "user"))

	it("creates, reads and lists a period", async () => {
		const res = await user("POST", "/budget-periods", { year: 2022, month: 1 })
		expect(res.status).toBe(201)
		const period = await body(res)
		expect(period).toMatchObject({ year: 2022, month: 1, deletedAt: null })

		const got = await user("GET", `/budget-periods/${period.id}`)
		expect(got.status).toBe(200)
		expect((await body(got)).id).toBe(period.id)

		const list = await body<Row[]>(await user("GET", "/budget-periods"))
		expect(list.map((p) => p.id)).toContain(period.id)
	})

	it("rejects a second period for the same month with 409", async () => {
		expect(
			(await user("POST", "/budget-periods", { year: 2022, month: 2 })).status
		).toBe(201)
		const res = await user("POST", "/budget-periods", { year: 2022, month: 2 })
		expect(res.status).toBe(409)
		expect((await body(res)).message).toContain("already exists")
	})

	it.each([
		["missing fields", {}],
		["year before 2000", { year: 1999, month: 1 }],
		["year after next year", { year: year + 2, month: 1 }],
		["month 0", { year, month: 0 }],
		["month 13", { year, month: 13 }],
		["non-integer month", { year, month: 1.5 }]
	])("answers 400 for %s", async (_label, payload) => {
		expect((await user("POST", "/budget-periods", payload)).status).toBe(400)
	})

	it("answers 400 for a bad id and 404 for an unknown one", async () => {
		expect((await user("GET", "/budget-periods/nope")).status).toBe(400)
		expect((await user("DELETE", "/budget-periods/nope")).status).toBe(400)
		expect((await user("GET", `/budget-periods/${UNKNOWN_ID}`)).status).toBe(
			404
		)
		expect((await user("DELETE", `/budget-periods/${UNKNOWN_ID}`)).status).toBe(
			404
		)
	})

	it("has no PATCH route", async () => {
		const periodId = await openPeriod(user, 2022, 3)
		expect(
			(await user("PATCH", `/budget-periods/${periodId}`, { month: 1 })).status
		).toBe(404)
	})

	it("opens a period with envelopes, recurring copies and due installments", async () => {
		const own = await newUser("open")
		const current = await openPeriod(own, year, month)
		const base = {
			budgetPeriodId: current,
			categoryId: lk.plainCategory,
			paymentTypeId: lk.cash
		}
		const recurring = await body(
			await own("POST", "/expenses", {
				...base,
				type: "recurring",
				description: "Rent",
				amount: 700
			})
		)
		expect(recurring.recurringExpenseId).toEqual(expect.any(String))
		const group = await body(
			await own("POST", "/expenses", {
				...base,
				type: "installment",
				description: "Laptop",
				amountPerInstallment: 90,
				totalInstallments: 3,
				paymentIntervalDays: 31,
				firstPurchasedAt: iso(now)
			})
		)

		// Installment 2 is due 31 days from now, in a month that is not open yet
		const next = ym(addDays(now, 31))
		const nextId = await openPeriod(own, next.year, next.month)

		const expenses = await body<{ data: Row[] }>(
			await own("GET", `/expenses?budgetPeriodId=${nextId}&limit=100`)
		)
		const rent = expenses.data.find(
			(e) => e.recurringExpenseId === recurring.recurringExpenseId
		)
		expect(rent).toMatchObject({ description: "Rent", amount: 700 })
		const second = expenses.data.find(
			(e) => e.installment?.id === group.installment.id
		)
		expect(second).toMatchObject({
			installmentNumber: 2,
			amount: 90,
			purchasedAt: null
		})
		expect(second?.dueAt?.slice(0, 10)).toBe(iso(addDays(now, 31)))

		const envelopes = await body<Row[]>(
			await own("GET", `/budget-envelopes?budgetPeriodId=${nextId}`)
		)
		const mine = envelopes.filter((e) => e.categoryId === lk.envelopeCategory)
		expect(mine).toHaveLength(1)
		expect(mine[0].allocatedAmount).toBe(0)
		expect(envelopes.some((e) => e.categoryId === lk.plainCategory)).toBe(false)
	})

	it("refuses to delete a period with linked records, then deletes it", async () => {
		const own = await newUser("delete")
		// a recurring template, so every period opened afterwards gets an expense copy
		const current = await openPeriod(own, year, month)
		const template = await own("POST", "/expenses", {
			type: "recurring",
			budgetPeriodId: current,
			categoryId: lk.plainCategory,
			paymentTypeId: lk.cash,
			description: "Copied rent",
			amount: 1
		})
		expect(template.status).toBe(201)
		// A future month, so its generated envelopes can be removed (past ones cannot)
		const id = await openPeriod(own, year + 1, 6)
		const blocked = await own("DELETE", `/budget-periods/${id}`)
		expect(blocked.status).toBe(409)
		expect((await body(blocked)).message).toContain("linked")

		const envelopes = await body<Row[]>(
			await own("GET", `/budget-envelopes?budgetPeriodId=${id}`)
		)
		for (const e of envelopes) {
			expect((await own("DELETE", `/budget-envelopes/${e.id}`)).status).toBe(
				204
			)
		}
		// the template above is copied into every period opened after it, so
		// expenses block the delete as well
		const copies = await body<{ data: Row[] }>(
			await own("GET", `/expenses?budgetPeriodId=${id}&limit=100`)
		)
		expect(copies.data.length).toBeGreaterThan(0)
		expect((await own("DELETE", `/budget-periods/${id}`)).status).toBe(409)
		for (const e of copies.data) {
			expect((await own("DELETE", `/expenses/${e.id}`)).status).toBe(204)
		}
		const income = await body(
			await own("POST", "/incomes", {
				budgetPeriodId: id,
				description: "Bonus",
				amount: 10
			})
		)
		expect((await own("DELETE", `/budget-periods/${id}`)).status).toBe(409)
		expect((await own("DELETE", `/incomes/${income.id}`)).status).toBe(204)

		expect((await own("DELETE", `/budget-periods/${id}`)).status).toBe(204)
		expect((await own("GET", `/budget-periods/${id}`)).status).toBe(404)
		// the month can be opened again after the soft delete
		expect(
			(await own("POST", "/budget-periods", { year: year + 1, month: 6 }))
				.status
		).toBe(201)
	})
})
