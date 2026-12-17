import { randomUUID } from "node:crypto"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { cookieOf, createClient } from "../helpers/http"

// A shallow, non-destructive check that a running instance is alive and its
// main flows work. It targets SMOKE_BASE_URL and signs in as a throwaway admin it
// creates through the owner API (ADMIN_API_KEY), then removes the budget data
// it created. There is no delete-user endpoint, so afterAll locks the user
// out by resetting its password instead.
// Not BASE_URL: Vitest overwrites that one with the Vite base path ("/")
const BASE_URL = (
	process.env.SMOKE_BASE_URL ?? "http://localhost:3000"
).replace(/\/$/, "")
const ADMIN_API_KEY = process.env.ADMIN_API_KEY
if (!ADMIN_API_KEY) {
	throw new Error("ADMIN_API_KEY is required to create the smoke user")
}

const stamp = `smoke-${Date.now()}`
// Better Auth only accepts sign-in from its trusted origin, so this must equal
// the target server's FRONTEND_ORIGIN
const client = createClient({
	base: BASE_URL,
	adminKey: ADMIN_API_KEY,
	origin: process.env.SMOKE_ORIGIN
})
const UNKNOWN_ID = "00000000-0000-4000-8000-000000000000"

// biome-ignore lint/suspicious/noExplicitAny: tests read ad-hoc response fields
type Row = Record<string, any>

describe(`smoke: ${BASE_URL}`, () => {
	let cookie = ""
	let userId = ""
	const call = (method: string, path: string, body?: unknown) =>
		client.call(method, path, { key: null, cookie, body })
	const json = async <T = Row>(res: Response) => (await res.json()) as T

	// ids to remove in afterAll if a test fails halfway
	const leftovers: { path: string; id: string }[] = []
	const track = (path: string, id: string) => leftovers.push({ path, id })
	const untrack = (id: string) => {
		const i = leftovers.findIndex((l) => l.id === id)
		if (i >= 0) leftovers.splice(i, 1)
	}

	beforeAll(async () => {
		const mail = `${stamp}@smoke.test`
		const password = `pw-${randomUUID()}`
		const created = await client.admin("POST", "", {
			name: stamp,
			email: mail,
			password,
			role: "admin"
		})
		expect(created.status, "creating the smoke user").toBe(201)
		userId = (await json(created)).id
		const signedIn = await client.signIn(mail, password)
		expect(
			signedIn.status,
			"signing in (SMOKE_ORIGIN must equal the server's FRONTEND_ORIGIN)"
		).toBe(200)
		cookie = cookieOf(signedIn)
	})

	// A period can only be deleted once its expenses and envelopes are gone
	const emptyPeriod = async (periodId: string) => {
		const expenses = await json<{ data: Row[] }>(
			await call("GET", `/expenses?budgetPeriodId=${periodId}&limit=100`)
		)
		for (const e of expenses.data) await call("DELETE", `/expenses/${e.id}`)
		const envelopes = await json<Row[]>(
			await call("GET", `/budget-envelopes?budgetPeriodId=${periodId}`)
		)
		for (const e of envelopes) await call("DELETE", `/budget-envelopes/${e.id}`)
	}

	afterAll(async () => {
		const failures: string[] = []
		// newest first, so children go before parents
		for (const { path, id } of [...leftovers].reverse()) {
			if (path === "/budget-periods") await emptyPeriod(id).catch(() => {})
			const res = await call("DELETE", `${path}/${id}`).catch(() => null)
			if (!res || (res.status !== 204 && res.status !== 404)) {
				failures.push(`${path}/${id} (${res?.status ?? "no response"})`)
			}
		}
		if (userId) {
			// There is no delete-user endpoint: lock the account instead
			const locked = await client.admin("PATCH", `/${userId}/password`, {
				password: `locked-${randomUUID()}`
			})
			if (locked.status !== 204) {
				failures.push(`locking user ${userId} (${locked.status})`)
			}
		}
		if (failures.length > 0) {
			throw new Error(`smoke cleanup incomplete: ${failures.join(", ")}`)
		}
	})

	it("is alive: GET /health", async () => {
		const res = await client.call("GET", "/health", { key: null })
		expect(res.status).toBe(200)
		expect(await json(res)).toEqual({ status: "ok" })
	})

	it("rejects requests without a session", async () => {
		const res = await client.call("GET", "/banks", { key: null })
		expect(res.status).toBe(401)
	})

	it.each([
		"/banks",
		"/categories",
		"/payment-types",
		"/stores",
		"/budget-periods",
		"/budget-envelopes",
		"/incomes",
		"/recurring-expenses"
	])("lists %s", async (path) => {
		const res = await call("GET", path)
		expect(res.status).toBe(200)
		expect(Array.isArray(await res.json())).toBe(true)
	})

	it("lists /expenses as a page", async () => {
		const res = await call("GET", "/expenses?limit=1")
		expect(res.status).toBe(200)
		expect(await json(res)).toMatchObject({
			data: expect.any(Array),
			total: expect.any(Number),
			limit: 1
		})
	})

	it("round-trips a bank: create, read, update, delete", async () => {
		const created = await call("POST", "/banks", { name: `${stamp} bank` })
		expect(created.status).toBe(201)
		const bank = await json(created)
		track("/banks", bank.id)

		const got = await call("GET", `/banks/${bank.id}`)
		expect(got.status).toBe(200)
		expect((await json(got)).name).toBe(`${stamp} bank`)

		const patched = await call("PATCH", `/banks/${bank.id}`, {
			name: `${stamp} bank renamed`
		})
		expect(patched.status).toBe(200)
		expect((await json(patched)).name).toBe(`${stamp} bank renamed`)

		expect((await call("DELETE", `/banks/${bank.id}`)).status).toBe(204)
		untrack(bank.id)
		expect((await call("GET", `/banks/${bank.id}`)).status).toBe(404)
	})

	it("runs the budget flow: open period, add and remove an expense", async () => {
		const category = await json(
			await call("POST", "/categories", {
				name: `${stamp} category`,
				hasBudgetEnvelope: false
			})
		)
		track("/categories", category.id)
		const paymentType = await json(
			await call("POST", "/payment-types", {
				name: `${stamp} payment`,
				hasStatement: false
			})
		)
		track("/payment-types", paymentType.id)

		// Next year, so the period's generated envelopes can still be deleted
		const year = new Date().getUTCFullYear() + 1
		const periodRes = await call("POST", "/budget-periods", { year, month: 1 })
		expect(periodRes.status).toBe(201)
		const period = await json(periodRes)
		track("/budget-periods", period.id)

		const expenseRes = await call("POST", "/expenses", {
			type: "one-time",
			budgetPeriodId: period.id,
			categoryId: category.id,
			paymentTypeId: paymentType.id,
			description: `${stamp} expense`,
			amount: 12.34
		})
		expect(expenseRes.status).toBe(201)
		const expense = await json(expenseRes)
		track("/expenses", expense.id)

		const page = await json<{ data: Row[]; total: number }>(
			await call("GET", `/expenses?budgetPeriodId=${period.id}`)
		)
		expect(page.total).toBe(1)
		expect(page.data[0].id).toBe(expense.id)

		expect((await call("DELETE", `/expenses/${expense.id}`)).status).toBe(204)
		untrack(expense.id)

		// the period opened with envelopes: remove them so the period can go
		const envelopes = await json<Row[]>(
			await call("GET", `/budget-envelopes?budgetPeriodId=${period.id}`)
		)
		for (const e of envelopes) {
			expect((await call("DELETE", `/budget-envelopes/${e.id}`)).status).toBe(
				204
			)
		}
		expect((await call("DELETE", `/budget-periods/${period.id}`)).status).toBe(
			204
		)
		untrack(period.id)
		expect((await call("DELETE", `/categories/${category.id}`)).status).toBe(
			204
		)
		untrack(category.id)
		expect(
			(await call("DELETE", `/payment-types/${paymentType.id}`)).status
		).toBe(204)
		untrack(paymentType.id)
	})

	it("answers 400 for a malformed id and 404 for an unknown one", async () => {
		expect((await call("GET", "/banks/not-a-uuid")).status).toBe(400)
		expect((await call("GET", `/banks/${UNKNOWN_ID}`)).status).toBe(404)
	})
})
