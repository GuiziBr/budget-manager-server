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
import { openPeriod, UNKNOWN_ID } from "./helpers/fixtures"

// biome-ignore lint/suspicious/noExplicitAny: tests read ad-hoc response fields
type Row = Record<string, any>

describe("incomes", () => {
	let server: Server
	let user: ReturnType<typeof as>
	let periodId: string
	let otherPeriodId: string

	const create = (payload: object) =>
		user("POST", "/incomes", { budgetPeriodId: periodId, ...payload })

	beforeAll(async () => {
		server = await boot()
		user = as(api(server), await signedIn(api(server), "income-user", "user"))
		periodId = await openPeriod(user, 2024, 3)
		otherPeriodId = await openPeriod(user, 2024, 4)
	})
	afterAll(() => purge(server))

	it("creates with defaults, reads, lists and filters by period", async () => {
		const res = await create({ description: "Freelance", amount: 150.5 })
		expect(res.status).toBe(201)
		const income = await body(res)
		expect(income).toMatchObject({
			budgetPeriodId: periodId,
			description: "Freelance",
			amount: 150.5,
			isSalary: false,
			receivedAt: null,
			deletedAt: null
		})

		expect((await body(await user("GET", `/incomes/${income.id}`))).id).toBe(
			income.id
		)
		const all = await body<Row[]>(await user("GET", "/incomes"))
		expect(all.map((i) => i.id)).toContain(income.id)

		const otherRes = await user("POST", "/incomes", {
			budgetPeriodId: otherPeriodId,
			description: "Other month",
			amount: 1
		})
		expect(otherRes.status).toBe(201)
		const other = await body(otherRes)
		expect(other.id).toEqual(expect.any(String))
		// the exclusion check below is only meaningful if it exists unfiltered
		const unfiltered = await body<Row[]>(await user("GET", "/incomes"))
		expect(unfiltered.map((i) => i.id)).toContain(other.id)
		const filtered = await body<Row[]>(
			await user("GET", `/incomes?budgetPeriodId=${periodId}`)
		)
		expect(filtered.map((i) => i.id)).toContain(income.id)
		expect(filtered.map((i) => i.id)).not.toContain(other.id)
	})

	it("stores salary flag and received date", async () => {
		const res = await create({
			description: "Salary",
			amount: 5200,
			isSalary: true,
			receivedAt: "2024-03-05"
		})
		expect(res.status).toBe(201)
		expect(await body(res)).toMatchObject({
			isSalary: true,
			receivedAt: "2024-03-05T00:00:00.000Z"
		})
	})

	it("updates fields and clears receivedAt with null", async () => {
		const income = await body(
			await create({
				description: "Gift",
				amount: 20,
				receivedAt: "2024-03-02"
			})
		)
		const res = await user("PATCH", `/incomes/${income.id}`, {
			description: "Birthday gift",
			amount: 25,
			isSalary: true,
			receivedAt: null
		})
		expect(res.status).toBe(200)
		expect(await body(res)).toMatchObject({
			description: "Birthday gift",
			amount: 25,
			isSalary: true,
			receivedAt: null
		})
	})

	it("soft-deletes", async () => {
		const income = await body(await create({ description: "Temp", amount: 5 }))
		expect((await user("DELETE", `/incomes/${income.id}`)).status).toBe(204)
		expect((await user("GET", `/incomes/${income.id}`)).status).toBe(404)
		const list = await body<Row[]>(await user("GET", "/incomes"))
		expect(list.map((i) => i.id)).not.toContain(income.id)
	})

	it.each([
		["no description", { amount: 10 }],
		["empty description", { description: "", amount: 10 }],
		["no amount", { description: "x" }],
		["zero amount", { description: "x", amount: 0 }],
		["negative amount", { description: "x", amount: -1 }],
		["more than 2 decimals", { description: "x", amount: 1.005 }],
		["amount above the limit", { description: "x", amount: 100_000_000 }]
	])("rejects %s with 400", async (_label, payload) => {
		expect((await create(payload)).status).toBe(400)
	})

	it("accepts the largest allowed amount", async () => {
		const res = await create({ description: "Max", amount: 99_999_999.99 })
		expect(res.status).toBe(201)
	})

	it("answers 404 for an unknown period and 400 for a bad period id", async () => {
		const unknown = await user("POST", "/incomes", {
			budgetPeriodId: UNKNOWN_ID,
			description: "x",
			amount: 1
		})
		expect(unknown.status).toBe(404)
		const bad = await user("POST", "/incomes", {
			budgetPeriodId: "nope",
			description: "x",
			amount: 1
		})
		expect(bad.status).toBe(400)
		expect((await user("GET", "/incomes?budgetPeriodId=nope")).status).toBe(400)
	})

	it("validates ids and PATCH bodies", async () => {
		const income = await body(await create({ description: "Edit", amount: 1 }))
		expect((await user("GET", "/incomes/nope")).status).toBe(400)
		expect((await user("GET", `/incomes/${UNKNOWN_ID}`)).status).toBe(404)
		expect((await user("DELETE", `/incomes/${UNKNOWN_ID}`)).status).toBe(404)
		expect(
			(await user("PATCH", `/incomes/${UNKNOWN_ID}`, { amount: 1 })).status
		).toBe(404)
		const empty = await user("PATCH", `/incomes/${income.id}`, {})
		expect(empty.status).toBe(400)
		expect(JSON.stringify(await body(empty))).toContain(
			"At least one field must be provided"
		)
		expect(
			(await user("PATCH", `/incomes/${income.id}`, { amount: 0 })).status
		).toBe(400)
	})

	it("does not apply a past-period rule to incomes (2024 periods above)", async () => {
		// docs/APIs/income.md lists no 422: only envelopes are frozen in the past
		const res = await create({ description: "Late entry", amount: 1 })
		expect(res.status).toBe(201)
	})
})
