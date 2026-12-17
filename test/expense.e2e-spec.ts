import { afterAll, beforeAll, describe, expect, it } from "vitest"
import {
	api,
	as,
	body,
	boot,
	name,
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
type Page = {
	data: Row[]
	total: number
	totalAmount: number
	page: number
	limit: number
}

describe("expenses", () => {
	let server: Server
	let user: ReturnType<typeof as>
	let boss: ReturnType<typeof as>
	let lk: Lookups
	let periodId: string
	let pastPeriodId: string
	const now = new Date()
	const { year, month } = ym(now)

	const oneTime = (extra: object = {}) => ({
		type: "one-time",
		budgetPeriodId: periodId,
		categoryId: lk.plainCategory,
		paymentTypeId: lk.cash,
		description: "Groceries",
		amount: 54.9,
		...extra
	})
	const list = async (query: string) => {
		const res = await user("GET", `/expenses?${query}`)
		expect(res.status).toBe(200)
		return body<Page>(res)
	}

	beforeAll(async () => {
		server = await boot()
		const h = api(server)
		boss = as(h, await signedIn(h, "exp-boss", "admin"))
		user = as(h, await signedIn(h, "exp-user", "user"))
		lk = await createLookups(boss, "exp")
		periodId = await openPeriod(user, year, month)
		pastPeriodId = await openPeriod(user, 2023, 5)
	})
	afterAll(() => purge(server))

	describe("POST one-time", () => {
		it("creates an expense with nested lookups and no installment", async () => {
			const res = await user(
				"POST",
				"/expenses",
				oneTime({
					bankId: lk.bank,
					storeId: lk.store,
					purchasedAt: iso(now),
					dueAt: "2030-01-10",
					paidAt: iso(now)
				})
			)
			expect(res.status).toBe(201)
			const e = await body(res)
			expect(e).toMatchObject({
				budgetPeriodId: periodId,
				description: "Groceries",
				amount: 54.9,
				recurringExpenseId: null,
				installment: null,
				installmentNumber: null,
				monthsRunning: null,
				bank: { id: lk.bank },
				store: { id: lk.store },
				category: { id: lk.plainCategory },
				paymentType: { id: lk.cash },
				deletedAt: null
			})
			expect(e.purchasedAt.slice(0, 10)).toBe(iso(now))
			expect(e).not.toHaveProperty("bankId")

			const got = await body(await user("GET", `/expenses/${e.id}`))
			expect(got.id).toBe(e.id)
		})

		it("defaults optional fields to null", async () => {
			const e = await body(await user("POST", "/expenses", oneTime()))
			expect(e).toMatchObject({
				bank: null,
				store: null,
				purchasedAt: null,
				dueAt: null,
				paidAt: null
			})
		})

		it.each([
			["no type", { type: undefined }],
			["unknown type", { type: "weekly" }],
			["empty description", { description: "" }],
			["no amount", { amount: undefined }],
			["zero amount", { amount: 0 }],
			["more than 2 decimals", { amount: 1.999 }],
			["bad period id", { budgetPeriodId: "nope" }],
			["future purchase date", { purchasedAt: iso(addDays(now, 2)) }]
		])("rejects %s with 400", async (_label, extra) => {
			expect((await user("POST", "/expenses", oneTime(extra))).status).toBe(400)
		})

		it("names the future-date rule", async () => {
			const res = await user(
				"POST",
				"/expenses",
				oneTime({ purchasedAt: iso(addDays(now, 2)) })
			)
			expect(JSON.stringify(await body(res))).toContain(
				"Date cannot be in the future"
			)
		})

		it("answers 404 for unknown period, category, payment type, bank and store", async () => {
			for (const extra of [
				{ budgetPeriodId: UNKNOWN_ID },
				{ categoryId: UNKNOWN_ID },
				{ paymentTypeId: UNKNOWN_ID },
				{ bankId: UNKNOWN_ID },
				{ storeId: UNKNOWN_ID }
			]) {
				expect((await user("POST", "/expenses", oneTime(extra))).status).toBe(
					404
				)
			}
		})

		it("answers 404 for a soft-deleted bank or store", async () => {
			const bank = await body(
				await boss("POST", "/banks", { name: name("exp gone bank") })
			)
			const store = await body(
				await boss("POST", "/stores", { name: name("exp gone store") })
			)
			expect((await boss("DELETE", `/banks/${bank.id}`)).status).toBe(204)
			expect((await boss("DELETE", `/stores/${store.id}`)).status).toBe(204)
			expect(
				(await user("POST", "/expenses", oneTime({ bankId: bank.id }))).status
			).toBe(404)
			expect(
				(await user("POST", "/expenses", oneTime({ storeId: store.id }))).status
			).toBe(404)
		})

		it("requires a bank when the payment type has a statement", async () => {
			const missing = await user(
				"POST",
				"/expenses",
				oneTime({ paymentTypeId: lk.card })
			)
			expect(missing.status).toBe(400)
			expect(JSON.stringify(await body(missing))).toContain(
				"bankId is required for this payment type"
			)
			const nullBank = await user(
				"POST",
				"/expenses",
				oneTime({ paymentTypeId: lk.card, bankId: null })
			)
			expect(nullBank.status).toBe(400)
			const ok = await user(
				"POST",
				"/expenses",
				oneTime({ paymentTypeId: lk.card, bankId: lk.bank })
			)
			expect(ok.status).toBe(201)
		})
	})

	describe("POST recurring", () => {
		it("creates a template linked to the expense", async () => {
			const res = await user("POST", "/expenses", {
				...oneTime({ description: "Internet", amount: 80 }),
				type: "recurring",
				monthsAlreadyPaid: 10
			})
			expect(res.status).toBe(201)
			const e = await body(res)
			expect(e.recurringExpenseId).toEqual(expect.any(String))
			// 10 months paid before + this month
			expect(e.monthsRunning).toBe(11)

			const template = await body(
				await user("GET", `/recurring-expenses/${e.recurringExpenseId}`)
			)
			expect(template).toMatchObject({
				description: "Internet",
				amount: 80,
				monthsAlreadyPaid: 10,
				cancelledAt: null
			})
			expect(template.startedAt.slice(0, 10)).toBe(
				`${year}-${String(month).padStart(2, "0")}-01`
			)
		})

		it("rejects a negative monthsAlreadyPaid", async () => {
			const res = await user("POST", "/expenses", {
				...oneTime(),
				type: "recurring",
				monthsAlreadyPaid: -1
			})
			expect(res.status).toBe(400)
		})
	})

	describe("POST installment", () => {
		// Anchored to the start of the current UTC month so the schedule does not
		// depend on the run date: due months are M-2, M-1, M (all opened) and M+1
		// (never opened), whatever the month lengths are.
		const monthStart = new Date(Date.UTC(year, month - 1, 1))
		const first = addDays(monthStart, -40)
		const due = (i: number) => addDays(first, (i - 1) * 30)
		const key = (d: Date) => `${ym(d).year}-${ym(d).month}`

		const installment = (extra: object = {}) => ({
			type: "installment",
			budgetPeriodId: periodId,
			categoryId: lk.plainCategory,
			paymentTypeId: lk.cash,
			description: "Sofa",
			amountPerInstallment: 100,
			totalInstallments: 4,
			paymentIntervalDays: 30,
			firstPurchasedAt: iso(first),
			...extra
		})

		it("spreads installments by due date and skips months without a period", async () => {
			const opened = new Set<string>([key(now)])
			for (const i of [1, 2]) {
				if (opened.has(key(due(i)))) continue
				await openPeriod(user, ym(due(i)).year, ym(due(i)).month)
				opened.add(key(due(i)))
			}
			// the schedule guarantees one due month after the current one, unopened
			expect(key(due(3))).toBe(key(now))
			expect(opened.has(key(due(4)))).toBe(false)

			const res = await user("POST", "/expenses", installment())
			expect(res.status).toBe(201)
			const created = await body(res)
			expect(created.installmentNumber).toBe(1)
			expect(created.installment).toMatchObject({
				totalInstallments: 4,
				paymentIntervalDays: 30
			})

			const all = await list("limit=100")
			const mine = all.data
				.filter((e) => e.installment?.id === created.installment.id)
				.sort((a, b) => a.installmentNumber - b.installmentNumber)
			// the fourth installment has no period yet, so it is not created
			expect(mine.map((e) => e.installmentNumber)).toEqual([1, 2, 3])
			for (const e of mine) {
				expect(e.amount).toBe(100)
				expect(e.dueAt.slice(0, 10)).toBe(iso(due(e.installmentNumber)))
				expect(e.purchasedAt === null).toBe(e.installmentNumber !== 1)
			}
			// each installment sits in the period of its due month
			const periods = await body<Row[]>(await user("GET", "/budget-periods"))
			for (const e of mine) {
				const p = periods.find((x) => x.id === e.budgetPeriodId)
				expect(`${p?.year}-${p?.month}`).toBe(key(new Date(e.dueAt)))
			}
		})

		it("answers 400 when no installment falls in an existing period", async () => {
			const res = await user(
				"POST",
				"/expenses",
				installment({ firstPurchasedAt: "2001-01-01" })
			)
			expect(res.status).toBe(400)
			expect(JSON.stringify(await body(res))).toContain(
				"No matching budget periods found"
			)
		})

		it.each([
			["one installment", { totalInstallments: 1 }],
			["zero interval", { paymentIntervalDays: 0 }],
			["no amount", { amountPerInstallment: undefined }],
			["future first purchase", { firstPurchasedAt: iso(addDays(now, 1)) }]
		])("rejects %s with 400", async (_label, extra) => {
			expect((await user("POST", "/expenses", installment(extra))).status).toBe(
				400
			)
		})
	})

	describe("GET /expenses", () => {
		// own user: recurring templates from other tests are copied into every
		// period opened afterwards and would change the counts
		let pg: ReturnType<typeof as>
		let pageId: string
		const list = async (query: string) => {
			const res = await pg("GET", `/expenses?${query}`)
			expect(res.status).toBe(200)
			return body<Page>(res)
		}
		beforeAll(async () => {
			pg = as(api(server), await signedIn(api(server), "exp-pager", "user"))
			pageId = await openPeriod(pg, year + 1, 2)
			for (const [i, amount] of [10, 20, 30, 40, 50].entries()) {
				const res = await pg(
					"POST",
					"/expenses",
					oneTime({
						budgetPeriodId: pageId,
						description: `Paged ${i}`,
						amount
					})
				)
				expect(res.status).toBe(201)
			}
		})

		it("paginates with total and totalAmount", async () => {
			const first = await list(
				`budgetPeriodId=${pageId}&limit=2&page=1&sortBy=amount&sortOrder=asc`
			)
			expect(first).toMatchObject({
				total: 5,
				totalAmount: 150,
				page: 1,
				limit: 2
			})
			expect(first.data.map((e) => e.amount)).toEqual([10, 20])
			const last = await list(
				`budgetPeriodId=${pageId}&limit=2&page=3&sortBy=amount&sortOrder=asc`
			)
			expect(last.data.map((e) => e.amount)).toEqual([50])
			const beyond = await list(`budgetPeriodId=${pageId}&limit=2&page=9`)
			expect(beyond.data).toEqual([])
			expect(beyond.total).toBe(5)
		})

		it("defaults to page 1, limit 20, newest first", async () => {
			const res = await list(`budgetPeriodId=${pageId}`)
			expect(res).toMatchObject({ page: 1, limit: 20, total: 5 })
			expect(res.data[0].description).toBe("Paged 4")
		})

		it("returns an empty page for a period without expenses", async () => {
			const empty = await openPeriod(pg, year + 1, 3)
			expect(await list(`budgetPeriodId=${empty}`)).toMatchObject({
				data: [],
				total: 0,
				totalAmount: 0
			})
		})

		it.each([
			"page=0",
			"page=x",
			"limit=0",
			"limit=101",
			"sortBy=color",
			"sortOrder=sideways",
			"budgetPeriodId=nope"
		])("rejects %s with 400", async (query) => {
			expect((await pg("GET", `/expenses?${query}`)).status).toBe(400)
		})
	})

	describe("PATCH and DELETE", () => {
		it("updates fields, nulls and relations", async () => {
			const created = await body(
				await user("POST", "/expenses", oneTime({ bankId: lk.bank }))
			)
			const res = await user("PATCH", `/expenses/${created.id}`, {
				description: "Updated",
				amount: 12.34,
				bankId: null,
				storeId: lk.store,
				purchasedAt: iso(now),
				paidAt: iso(now)
			})
			expect(res.status).toBe(200)
			const e = await body(res)
			expect(e).toMatchObject({
				description: "Updated",
				amount: 12.34,
				bank: null,
				store: { id: lk.store }
			})
			const cleared = await body(
				await user("PATCH", `/expenses/${created.id}`, { paidAt: null })
			)
			expect(cleared.paidAt).toBeNull()
		})

		it("validates PATCH input", async () => {
			const e = await body(await user("POST", "/expenses", oneTime()))
			const patch = (payload: object) =>
				user("PATCH", `/expenses/${e.id}`, payload)
			expect((await patch({})).status).toBe(400)
			expect((await patch({ amount: 0 })).status).toBe(400)
			expect((await patch({ purchasedAt: iso(addDays(now, 3)) })).status).toBe(
				400
			)
			expect((await patch({ categoryId: UNKNOWN_ID })).status).toBe(404)
			expect((await patch({ paymentTypeId: UNKNOWN_ID })).status).toBe(404)
			expect((await patch({ bankId: UNKNOWN_ID })).status).toBe(404)
			expect((await patch({ storeId: UNKNOWN_ID })).status).toBe(404)
			expect(
				(await user("PATCH", `/expenses/${UNKNOWN_ID}`, { amount: 1 })).status
			).toBe(404)
			expect(
				(await user("PATCH", "/expenses/nope", { amount: 1 })).status
			).toBe(400)
		})

		it("keeps a bank on statement payment types", async () => {
			const e = await body(
				await user(
					"POST",
					"/expenses",
					oneTime({ paymentTypeId: lk.card, bankId: lk.bank })
				)
			)
			const clear = await user("PATCH", `/expenses/${e.id}`, { bankId: null })
			expect(clear.status).toBe(400)
			expect(JSON.stringify(await body(clear))).toContain("bankId is required")

			const noBank = await body(await user("POST", "/expenses", oneTime()))
			const switched = await user("PATCH", `/expenses/${noBank.id}`, {
				paymentTypeId: lk.card
			})
			expect(switched.status).toBe(400)
		})

		it("soft-deletes one expense", async () => {
			const e = await body(await user("POST", "/expenses", oneTime()))
			expect((await user("DELETE", `/expenses/${e.id}`)).status).toBe(204)
			expect((await user("GET", `/expenses/${e.id}`)).status).toBe(404)
			expect((await user("DELETE", `/expenses/${e.id}`)).status).toBe(404)
			expect((await user("DELETE", "/expenses/nope")).status).toBe(400)
			expect((await user("GET", "/expenses/nope")).status).toBe(400)
		})

		it("allows updating and deleting expenses of past periods", async () => {
			const e = await body(
				await user(
					"POST",
					"/expenses",
					oneTime({ budgetPeriodId: pastPeriodId, purchasedAt: "2023-05-10" })
				)
			)
			expect(e.budgetPeriodId).toBe(pastPeriodId)
			expect(
				(await user("PATCH", `/expenses/${e.id}`, { amount: 5 })).status
			).toBe(200)
			expect((await user("DELETE", `/expenses/${e.id}`)).status).toBe(204)
		})
	})
})
