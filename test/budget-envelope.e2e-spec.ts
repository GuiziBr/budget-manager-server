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
	createLookups,
	type Lookups,
	openPeriod,
	UNKNOWN_ID,
	ym
} from "./helpers/fixtures"

// biome-ignore lint/suspicious/noExplicitAny: tests read ad-hoc response fields
type Row = Record<string, any>

describe("budget envelopes", () => {
	let server: Server
	let user: ReturnType<typeof as>
	let boss: ReturnType<typeof as>
	let lk: Lookups
	let currentPeriod: string
	let pastPeriod: string
	// categories created after the periods opened, so no envelope exists yet
	let freshCategory: string
	let freshCategory2: string
	const { year, month } = ym(new Date())

	const makeCategory = async (label: string, hasBudgetEnvelope: boolean) =>
		(
			await body(
				await boss("POST", "/categories", {
					name: name(label),
					hasBudgetEnvelope
				})
			)
		).id as string

	beforeAll(async () => {
		server = await boot()
		const h = api(server)
		boss = as(h, await signedIn(h, "env-boss", "admin"))
		user = as(h, await signedIn(h, "env-user", "user"))
		lk = await createLookups(boss, "env")
		currentPeriod = await openPeriod(user, year, month)
		pastPeriod = await openPeriod(user, 2023, 5)
		freshCategory = await makeCategory("env fresh", true)
		freshCategory2 = await makeCategory("env fresh two", true)
	})
	afterAll(() => purge(server))

	it("opens periods with one envelope per envelope category", async () => {
		const list = await body<Row[]>(
			await user("GET", `/budget-envelopes?budgetPeriodId=${currentPeriod}`)
		)
		const mine = list.filter((e) => e.categoryId === lk.envelopeCategory)
		expect(mine).toHaveLength(1)
		expect(list.some((e) => e.categoryId === lk.plainCategory)).toBe(false)
	})

	it("creates, reads, updates and deletes an envelope in the current period", async () => {
		const res = await user("POST", "/budget-envelopes", {
			budgetPeriodId: currentPeriod,
			categoryId: freshCategory,
			allocatedAmount: 300
		})
		expect(res.status).toBe(201)
		const envelope = await body(res)
		expect(envelope).toMatchObject({
			budgetPeriodId: currentPeriod,
			categoryId: freshCategory,
			allocatedAmount: 300,
			deletedAt: null
		})
		// No external user mapping: spend is unknown, never an error
		expect(envelope.spentAmount).toBeNull()
		expect(envelope.spendUpdatedAt).toBeNull()

		const got = await body(
			await user("GET", `/budget-envelopes/${envelope.id}`)
		)
		expect(got).toMatchObject({ id: envelope.id, spentAmount: null })

		const patched = await user("PATCH", `/budget-envelopes/${envelope.id}`, {
			allocatedAmount: 450.25
		})
		expect(patched.status).toBe(200)
		const updated = await body(patched)
		expect(updated.allocatedAmount).toBe(450.25)
		expect(updated).not.toHaveProperty("spentAmount")

		expect(
			(await user("DELETE", `/budget-envelopes/${envelope.id}`)).status
		).toBe(204)
		expect((await user("GET", `/budget-envelopes/${envelope.id}`)).status).toBe(
			404
		)
	})

	it("rejects a second envelope for the same category and period with 409", async () => {
		const payload = {
			budgetPeriodId: currentPeriod,
			categoryId: freshCategory2,
			allocatedAmount: 10
		}
		expect((await user("POST", "/budget-envelopes", payload)).status).toBe(201)
		const dup = await user("POST", "/budget-envelopes", payload)
		expect(dup.status).toBe(409)
		expect((await body(dup)).message).toContain("already exists")
	})

	it("rejects categories without envelope support with 400", async () => {
		const res = await user("POST", "/budget-envelopes", {
			budgetPeriodId: currentPeriod,
			categoryId: lk.plainCategory,
			allocatedAmount: 10
		})
		expect(res.status).toBe(400)
		expect((await body(res)).message).toContain("does not support")
	})

	it("answers 404 for unknown period or category", async () => {
		const ok = { allocatedAmount: 10 }
		expect(
			(
				await user("POST", "/budget-envelopes", {
					...ok,
					budgetPeriodId: UNKNOWN_ID,
					categoryId: freshCategory
				})
			).status
		).toBe(404)
		expect(
			(
				await user("POST", "/budget-envelopes", {
					...ok,
					budgetPeriodId: currentPeriod,
					categoryId: UNKNOWN_ID
				})
			).status
		).toBe(404)
		expect((await user("GET", `/budget-envelopes/${UNKNOWN_ID}`)).status).toBe(
			404
		)
	})

	it.each([
		["no amount", {}],
		["zero amount", { allocatedAmount: 0 }],
		["more than 2 decimals", { allocatedAmount: 1.234 }],
		["spentAmount in the body", { allocatedAmount: 1, spentAmount: 5 }]
	])("rejects %s on create with 400", async (_label, extra) => {
		const res = await user("POST", "/budget-envelopes", {
			budgetPeriodId: currentPeriod,
			categoryId: freshCategory,
			...extra
		})
		expect(res.status).toBe(400)
	})

	it("validates ids, filter and PATCH bodies", async () => {
		const envelope = (
			await body<Row[]>(
				await user("GET", `/budget-envelopes?budgetPeriodId=${currentPeriod}`)
			)
		)[0]
		expect((await user("GET", "/budget-envelopes/nope")).status).toBe(400)
		expect(
			(await user("GET", "/budget-envelopes?budgetPeriodId=nope")).status
		).toBe(400)
		expect(
			(await user("PATCH", `/budget-envelopes/${envelope.id}`, {})).status
		).toBe(400)
		expect(
			(
				await user("PATCH", `/budget-envelopes/${envelope.id}`, {
					allocatedAmount: -5
				})
			).status
		).toBe(400)
		expect(
			(
				await user("PATCH", `/budget-envelopes/${UNKNOWN_ID}`, {
					allocatedAmount: 5
				})
			).status
		).toBe(404)
		expect(
			(await user("DELETE", `/budget-envelopes/${UNKNOWN_ID}`)).status
		).toBe(404)
	})

	it("freezes envelopes of past periods with 422", async () => {
		const existing = (
			await body<Row[]>(
				await user("GET", `/budget-envelopes?budgetPeriodId=${pastPeriod}`)
			)
		).find((e) => e.categoryId === lk.envelopeCategory)
		expect(existing).toBeDefined()

		const create = await user("POST", "/budget-envelopes", {
			budgetPeriodId: pastPeriod,
			categoryId: freshCategory,
			allocatedAmount: 10
		})
		expect(create.status).toBe(422)
		expect((await body(create)).message).toContain("past budget period")
		expect(
			(
				await user("PATCH", `/budget-envelopes/${existing?.id}`, {
					allocatedAmount: 99
				})
			).status
		).toBe(422)
		expect(
			(await user("DELETE", `/budget-envelopes/${existing?.id}`)).status
		).toBe(422)
		// reading a past envelope still works
		expect(
			(await user("GET", `/budget-envelopes/${existing?.id}`)).status
		).toBe(200)
	})
})
