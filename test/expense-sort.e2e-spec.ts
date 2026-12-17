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

// Sorting by bank goes through the raw-SQL path: bank is optional, so rows
// without one must stay in the result and come last in both directions.
describe("GET /expenses sortBy=bankName", () => {
	let server: Server
	let h: ReturnType<typeof api>
	let user: string
	let periodId: string

	const as = (cookie: string, method: string, path: string, body?: unknown) =>
		h.call(method, path, { key: null, cookie, body })
	type Row = { id: string; description: string }
	type Page = { data: Row[]; total: number }
	const page = async (res: Response) => (await res.json()) as Page
	const descriptions = async (query: string) => {
		const res = await as(
			user,
			"GET",
			`/expenses?budgetPeriodId=${periodId}&${query}`
		)
		expect(res.status).toBe(200)
		return (await page(res)).data.map((r) => r.description)
	}

	beforeAll(async () => {
		server = await boot()
		h = api(server)

		const mail = email("sorter")
		const created = await h.admin("POST", "", {
			name: "sorter",
			email: mail,
			password: "correct-horse-1",
			role: "user"
		})
		expect(created.status).toBe(201)
		user = cookieOf(await h.signIn(mail, "correct-horse-1"))

		const bossMail = email("sort-boss")
		expect(
			(
				await h.admin("POST", "", {
					name: "boss",
					email: bossMail,
					password: "correct-horse-1",
					role: "admin"
				})
			).status
		).toBe(201)
		const boss = cookieOf(await h.signIn(bossMail, "correct-horse-1"))

		const lookup = async (path: string, body: object) => {
			const res = await as(boss, "POST", path, body)
			expect(res.status).toBe(201)
			return ((await res.json()) as { id: string }).id
		}
		const categoryId = await lookup("/categories", {
			name: `Cat ${run}`,
			hasBudgetEnvelope: false
		})
		const paymentTypeId = await lookup("/payment-types", {
			name: `Pay ${run}`,
			hasStatement: false
		})
		// mixed case on purpose: ordering must ignore it
		const bankB = await lookup("/banks", { name: `bravo ${run}` })
		const bankA = await lookup("/banks", { name: `Alpha ${run}` })
		const bankC = await lookup("/banks", { name: `Charlie ${run}` })

		const now = new Date()
		const period = await as(user, "POST", "/budget-periods", {
			year: now.getUTCFullYear(),
			month: now.getUTCMonth() + 1
		})
		expect(period.status).toBe(201)
		periodId = ((await period.json()) as { id: string }).id

		const expenses: [string, string | null][] = [
			["no-bank-1", null],
			["bank-bravo", bankB],
			["bank-charlie", bankC],
			["no-bank-2", null],
			["bank-alpha", bankA]
		]
		for (const [description, bankId] of expenses) {
			const res = await as(user, "POST", "/expenses", {
				budgetPeriodId: periodId,
				categoryId,
				paymentTypeId,
				bankId,
				type: "one-time",
				description,
				amount: 10
			})
			expect(res.status).toBe(201)
		}
	})

	afterAll(async () => {
		const { DatabaseService } = await import(
			"@/infra/database/database.service"
		)
		const db = server.app.get(DatabaseService)
		const where = { user: { email: { endsWith: `-${run}@e2e.test` } } }
		await db.expense.deleteMany({ where })
		await db.budgetEnvelope.deleteMany({ where })
		await db.budgetPeriod.deleteMany({ where })
		await db.bank.deleteMany({ where: { name: { endsWith: run } } })
		await db.category.deleteMany({ where: { name: { endsWith: run } } })
		await db.paymentType.deleteMany({ where: { name: { endsWith: run } } })
		await cleanup(server)
		await server.app.close()
	})

	it("sorts ascending, case-insensitively, with bank-less rows last", async () => {
		const names = await descriptions("sortBy=bankName&sortOrder=asc")
		expect(names.slice(0, 3)).toEqual([
			"bank-alpha",
			"bank-bravo",
			"bank-charlie"
		])
		expect(names.slice(3).sort()).toEqual(["no-bank-1", "no-bank-2"])
	})

	it("sorts descending with bank-less rows still last", async () => {
		const names = await descriptions("sortBy=bankName&sortOrder=desc")
		expect(names.slice(0, 3)).toEqual([
			"bank-charlie",
			"bank-bravo",
			"bank-alpha"
		])
		expect(names.slice(3).sort()).toEqual(["no-bank-1", "no-bank-2"])
	})

	it("keeps bank-less rows in total and pages them consistently", async () => {
		const first = await page(
			await as(
				user,
				"GET",
				`/expenses?budgetPeriodId=${periodId}&sortBy=bankName&sortOrder=asc&limit=3&page=1`
			)
		)
		const second = await page(
			await as(
				user,
				"GET",
				`/expenses?budgetPeriodId=${periodId}&sortBy=bankName&sortOrder=asc&limit=3&page=2`
			)
		)
		expect(first.total).toBe(5)
		expect(second.total).toBe(5)
		const all = [...first.data, ...second.data].map((r) => r.description)
		expect(new Set(all).size).toBe(5)
		expect(all.slice(0, 3)).toEqual([
			"bank-alpha",
			"bank-bravo",
			"bank-charlie"
		])
	})
})
