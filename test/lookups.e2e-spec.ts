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

// CRUD, validation and uniqueness for the four global lookup tables. Role
// checks live in lookup-roles.e2e-spec.ts and races in lookup-race.
const LOOKUPS = [
	{
		path: "/categories",
		label: "category",
		create: (n: string) => ({ name: n, hasBudgetEnvelope: false }),
		patch: { hasBudgetEnvelope: true },
		field: "hasBudgetEnvelope"
	},
	{
		path: "/payment-types",
		label: "payment type",
		create: (n: string) => ({ name: n, hasStatement: false }),
		patch: { hasStatement: true },
		field: "hasStatement"
	},
	{
		path: "/banks",
		label: "bank",
		create: (n: string) => ({ name: n }),
		patch: null,
		field: null
	},
	{
		path: "/stores",
		label: "store",
		create: (n: string) => ({ name: n }),
		patch: null,
		field: null
	}
] as const

describe("lookup tables: CRUD, validation and uniqueness", () => {
	let server: Server
	let boss: ReturnType<typeof as>
	const unknownId = "00000000-0000-4000-8000-000000000000"

	beforeAll(async () => {
		server = await boot()
		boss = as(api(server), await signedIn(api(server), "lookup-boss", "admin"))
	})
	afterAll(() => purge(server))

	describe.each(LOOKUPS)("$path", (l) => {
		it("creates, reads, lists, updates and soft-deletes", async () => {
			const n = name(`${l.label} crud`)
			const created = await boss("POST", l.path, l.create(n))
			expect(created.status).toBe(201)
			const row = await body(created)
			expect(row).toMatchObject({ name: n, deletedAt: null })
			expect(row.id).toEqual(expect.any(String))

			const got = await boss("GET", `${l.path}/${row.id}`)
			expect(got.status).toBe(200)
			expect(await body(got)).toMatchObject({ id: row.id, name: n })

			const list = await body<{ id: string }[]>(await boss("GET", l.path))
			expect(list.map((r) => r.id)).toContain(row.id)

			const renamed = name(`${l.label} renamed`)
			const patched = await boss("PATCH", `${l.path}/${row.id}`, {
				name: renamed,
				...(l.patch ?? {})
			})
			expect(patched.status).toBe(200)
			const updated = await body(patched)
			expect(updated.name).toBe(renamed)
			if (l.field) expect(updated[l.field]).toBe(true)

			expect((await boss("DELETE", `${l.path}/${row.id}`)).status).toBe(204)
			expect((await boss("GET", `${l.path}/${row.id}`)).status).toBe(404)
			const after = await body<{ id: string }[]>(await boss("GET", l.path))
			expect(after.map((r) => r.id)).not.toContain(row.id)
		})

		it("rejects invalid input with 400", async () => {
			expect((await boss("GET", `${l.path}/not-a-uuid`)).status).toBe(400)
			expect((await boss("POST", l.path, {})).status).toBe(400)
			expect((await boss("POST", l.path, l.create(""))).status).toBe(400)
			expect(
				(await boss("PATCH", `${l.path}/not-a-uuid`, { name: "x" })).status
			).toBe(400)
			expect((await boss("DELETE", `${l.path}/not-a-uuid`)).status).toBe(400)

			const row = await body(
				await boss("POST", l.path, l.create(name(`${l.label} valid`)))
			)
			const empty = await boss("PATCH", `${l.path}/${row.id}`, {})
			expect(empty.status).toBe(400)
			expect(JSON.stringify(await body(empty))).toContain(
				"At least one field must be provided"
			)
			expect(
				(await boss("PATCH", `${l.path}/${row.id}`, { name: "" })).status
			).toBe(400)
		})

		it("answers 404 for unknown ids", async () => {
			expect((await boss("GET", `${l.path}/${unknownId}`)).status).toBe(404)
			expect(
				(await boss("PATCH", `${l.path}/${unknownId}`, { name: "x" })).status
			).toBe(404)
			expect((await boss("DELETE", `${l.path}/${unknownId}`)).status).toBe(404)
		})

		it("rejects duplicate names, ignoring case, with 409", async () => {
			const n = name(`${l.label} dup`)
			expect((await boss("POST", l.path, l.create(n))).status).toBe(201)
			const same = await boss("POST", l.path, l.create(n))
			expect(same.status).toBe(409)
			expect((await body(same)).message).toContain("already exists")
			expect(
				(await boss("POST", l.path, l.create(n.toUpperCase()))).status
			).toBe(409)

			const other = await body(
				await boss("POST", l.path, l.create(name(`${l.label} other`)))
			)
			expect(
				(await boss("PATCH", `${l.path}/${other.id}`, { name: n })).status
			).toBe(409)
		})

		it("lets a soft-deleted name be reused", async () => {
			const n = name(`${l.label} reuse`)
			const first = await body(await boss("POST", l.path, l.create(n)))
			expect((await boss("DELETE", `${l.path}/${first.id}`)).status).toBe(204)
			expect((await boss("POST", l.path, l.create(n))).status).toBe(201)
		})
	})
})
