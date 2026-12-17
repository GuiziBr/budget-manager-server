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
type Page = { data: Row[] }

describe("installment groups and recurring expenses", () => {
	let server: Server
	let user: ReturnType<typeof as>
	let lk: Lookups
	let currentPeriod: string
	const now = new Date()
	const { year, month } = ym(now)
	// Read at request time: the API validates against the clock when it handles
	// the request, so a value captured when the suite started could be stale
	// after a UTC month rollover.
	const firstOfMonth = () => {
		const d = new Date()
		return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1))
	}
	const monthStart = (offset: number) =>
		new Date(Date.UTC(year, month - 1 + offset, 1))

	const expensesOf = async (periodId: string) =>
		(
			await body<Page>(
				await user("GET", `/expenses?budgetPeriodId=${periodId}&limit=100`)
			)
		).data
	const base = () => ({
		budgetPeriodId: currentPeriod,
		categoryId: lk.plainCategory,
		paymentTypeId: lk.cash
	})

	beforeAll(async () => {
		server = await boot()
		const h = api(server)
		const boss = as(h, await signedIn(h, "tpl-boss", "admin"))
		user = as(h, await signedIn(h, "tpl-user", "user"))
		lk = await createLookups(boss, "tpl")
		currentPeriod = await openPeriod(user, year, month)
	})
	afterAll(() => purge(server))

	describe("installment groups", () => {
		let groupId: string
		const first = addDays(now, -70)
		const due = (i: number) => addDays(first, (i - 1) * 30)
		const monthKey = (d: Date) => ym(d).year * 12 + ym(d).month

		beforeAll(async () => {
			const opened = new Set([monthKey(now)])
			for (const i of [1, 2, 3, 4]) {
				if (opened.has(monthKey(due(i)))) continue
				await openPeriod(user, ym(due(i)).year, ym(due(i)).month)
				opened.add(monthKey(due(i)))
			}
			const res = await user("POST", "/expenses", {
				...base(),
				type: "installment",
				description: "Fridge",
				amountPerInstallment: 100,
				totalInstallments: 4,
				paymentIntervalDays: 30,
				firstPurchasedAt: iso(first)
			})
			expect(res.status).toBe(201)
			groupId = (await body(res)).installment.id
		})

		it("reads a group", async () => {
			const res = await user("GET", `/installment-groups/${groupId}`)
			expect(res.status).toBe(200)
			expect(await body(res)).toMatchObject({
				id: groupId,
				description: "Fridge",
				amountPerInstallment: 100,
				totalInstallments: 4,
				paymentIntervalDays: 30,
				deletedAt: null
			})
		})

		it("updates the amount of current and future installments only", async () => {
			const res = await user("PATCH", `/installment-groups/${groupId}`, {
				amountPerInstallment: 120.5
			})
			expect(res.status).toBe(200)
			expect((await body(res)).amountPerInstallment).toBe(120.5)

			const periods = await body<Row[]>(await user("GET", "/budget-periods"))
			const all = (
				await body<Page>(await user("GET", "/expenses?limit=100"))
			).data.filter((e) => e.installment?.id === groupId)
			expect(all.length).toBeGreaterThanOrEqual(3)
			let past = 0
			let current = 0
			for (const e of all) {
				const p = periods.find((x) => x.id === e.budgetPeriodId)
				const isPast =
					monthKey(new Date(Date.UTC(p.year, p.month - 1, 1))) < monthKey(now)
				if (isPast) {
					past++
					expect(e.amount).toBe(100)
				} else {
					current++
					expect(e.amount).toBe(120.5)
				}
			}
			// 70 days back is always at least two calendar months before now
			expect(past).toBeGreaterThan(0)
			expect(current).toBeGreaterThan(0)
		})

		it("rejects invalid updates with 400", async () => {
			const patch = (payload: object) =>
				user("PATCH", `/installment-groups/${groupId}`, payload)
			expect((await patch({})).status).toBe(400)
			expect((await patch({ amountPerInstallment: 0 })).status).toBe(400)
			expect((await patch({ amountPerInstallment: 1.234 })).status).toBe(400)
			expect((await patch({ totalInstallments: 6 })).status).toBe(400)
			expect(
				(
					await user("PATCH", "/installment-groups/nope", {
						amountPerInstallment: 1
					})
				).status
			).toBe(400)
			expect((await user("GET", "/installment-groups/nope")).status).toBe(400)
		})

		it("answers 404 for an unknown group", async () => {
			const get = await user("GET", `/installment-groups/${UNKNOWN_ID}`)
			expect(get.status).toBe(404)
			expect((await body(get)).message).toContain("InstallmentGroup with id")
			expect(
				(
					await user("PATCH", `/installment-groups/${UNKNOWN_ID}`, {
						amountPerInstallment: 1
					})
				).status
			).toBe(404)
		})

		it("has no list or delete route", async () => {
			expect((await user("GET", "/installment-groups")).status).toBe(404)
			expect(
				(await user("DELETE", `/installment-groups/${groupId}`)).status
			).toBe(404)
		})
	})

	describe("recurring expenses", () => {
		let templateId: string
		let expenseId: string

		beforeAll(async () => {
			const res = await user("POST", "/expenses", {
				...base(),
				type: "recurring",
				description: "Gym",
				amount: 60
			})
			expect(res.status).toBe(201)
			const e = await body(res)
			templateId = e.recurringExpenseId
			expenseId = e.id
		})

		it("lists and reads templates", async () => {
			const all = await body<Row[]>(await user("GET", "/recurring-expenses"))
			expect(all.map((t) => t.id)).toContain(templateId)
			const one = await body(
				await user("GET", `/recurring-expenses/${templateId}`)
			)
			expect(one).toMatchObject({
				id: templateId,
				description: "Gym",
				amount: 60,
				categoryId: lk.plainCategory,
				paymentTypeId: lk.cash,
				bankId: null,
				storeId: null,
				cancelledAt: null,
				monthsAlreadyPaid: 0
			})
		})

		it("answers 400 and 404 for bad and unknown ids", async () => {
			expect((await user("GET", "/recurring-expenses/nope")).status).toBe(400)
			expect(
				(await user("GET", `/recurring-expenses/${UNKNOWN_ID}`)).status
			).toBe(404)
			expect(
				(
					await user("PATCH", `/recurring-expenses/${UNKNOWN_ID}`, {
						amount: 1
					})
				).status
			).toBe(404)
			expect(
				(await user("DELETE", `/recurring-expenses/${UNKNOWN_ID}`)).status
			).toBe(404)
		})

		it("updates a template without touching generated expenses", async () => {
			const res = await user("PATCH", `/recurring-expenses/${templateId}`, {
				description: "Gym plus",
				amount: 75
			})
			expect(res.status).toBe(200)
			expect(await body(res)).toMatchObject({
				description: "Gym plus",
				amount: 75
			})
			const existing = await body(await user("GET", `/expenses/${expenseId}`))
			expect(existing).toMatchObject({ description: "Gym", amount: 60 })
		})

		it("changes monthsRunning of existing expenses through monthsAlreadyPaid", async () => {
			const before = await body(await user("GET", `/expenses/${expenseId}`))
			expect(before.monthsRunning).toBe(1)
			expect(
				(
					await user("PATCH", `/recurring-expenses/${templateId}`, {
						monthsAlreadyPaid: 4
					})
				).status
			).toBe(200)
			const after = await body(await user("GET", `/expenses/${expenseId}`))
			expect(after.monthsRunning).toBe(5)
		})

		it("validates PATCH bodies", async () => {
			const patch = (payload: object) =>
				user("PATCH", `/recurring-expenses/${templateId}`, payload)
			expect((await patch({})).status).toBe(400)
			expect((await patch({ amount: 0 })).status).toBe(400)
			expect((await patch({ monthsAlreadyPaid: -1 })).status).toBe(400)
			const early = await patch({
				cancelledAt: iso(addDays(firstOfMonth(), -1))
			})
			expect(early.status).toBe(400)
			expect(JSON.stringify(await body(early))).toContain(
				"cancelledAt must be on or after the first day of the current month"
			)
		})

		it("stops copying after cancellation and resumes after reactivation", async () => {
			const cancelDate = iso(firstOfMonth())
			const cancelled = await user(
				"PATCH",
				`/recurring-expenses/${templateId}`,
				{
					cancelledAt: cancelDate
				}
			)
			expect(cancelled.status).toBe(200)
			expect((await body(cancelled)).cancelledAt.slice(0, 10)).toBe(cancelDate)

			// months far enough ahead that the installment setup has not opened them
			const next = ym(monthStart(3))
			const nextId = await openPeriod(user, next.year, next.month)
			expect(
				(await expensesOf(nextId)).some(
					(e) => e.recurringExpenseId === templateId
				)
			).toBe(false)

			const reactivated = await user(
				"PATCH",
				`/recurring-expenses/${templateId}`,
				{
					cancelledAt: null
				}
			)
			expect((await body(reactivated)).cancelledAt).toBeNull()
			// periods already opened are not modified
			expect(
				(await expensesOf(nextId)).some(
					(e) => e.recurringExpenseId === templateId
				)
			).toBe(false)
			const later = ym(monthStart(4))
			const laterId = await openPeriod(user, later.year, later.month)
			expect(
				(await expensesOf(laterId)).some(
					(e) => e.recurringExpenseId === templateId
				)
			).toBe(true)
		})

		it("soft-deletes a template, keeps its expenses and blocks reactivation", async () => {
			expect(
				(await user("DELETE", `/recurring-expenses/${templateId}`)).status
			).toBe(204)
			expect(
				(await user("GET", `/recurring-expenses/${templateId}`)).status
			).toBe(404)
			expect(
				(
					await user("PATCH", `/recurring-expenses/${templateId}`, {
						cancelledAt: null
					})
				).status
			).toBe(404)
			expect((await user("GET", `/expenses/${expenseId}`)).status).toBe(200)
		})
	})
})
