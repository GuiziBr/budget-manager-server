import { randomUUID } from "node:crypto"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import {
	api,
	boot,
	cleanup,
	cookieOf,
	email,
	type Server
} from "./helpers/e2e-app"

describe("admin users API", () => {
	let server: Server
	let h: ReturnType<typeof api>
	let userId: string
	const mail = email("ana")

	beforeAll(async () => {
		server = await boot()
		h = api(server)
	})
	afterAll(async () => {
		await cleanup(server)
		await server.app.close()
	})

	it("rejects calls without the key or with a wrong key (401)", async () => {
		expect((await h.admin("GET", "", undefined, null)).status).toBe(401)
		expect((await h.admin("GET", "", undefined, "wrong")).status).toBe(401)
		expect((await h.admin("POST", "", { name: "x" }, "wrong")).status).toBe(401)
	})

	it("creates a user (201) with a lower-cased email and no password", async () => {
		const res = await h.admin("POST", "", {
			name: "Ana",
			email: mail.toUpperCase(),
			password: "correct-horse-1",
			externalUserId: "ext-ana"
		})
		expect(res.status).toBe(201)
		const body = await res.json()
		userId = body.id
		expect(body).toMatchObject({
			name: "Ana",
			email: mail,
			role: "user",
			externalUserId: "ext-ana"
		})
		expect(JSON.stringify(body)).not.toContain("correct-horse-1")
		expect(body.password).toBeUndefined()
	})

	it("answers 409 for a duplicate email, ignoring case", async () => {
		const res = await h.admin("POST", "", {
			name: "Ana 2",
			email: mail.toUpperCase(),
			password: "correct-horse-1"
		})
		expect(res.status).toBe(409)
	})

	it("answers 400 for a weak password, bad email, unknown role", async () => {
		const base = { name: "B", email: email("b"), password: "correct-horse-1" }
		expect(
			(await h.admin("POST", "", { ...base, password: "short" })).status
		).toBe(400)
		expect((await h.admin("POST", "", { ...base, email: "nope" })).status).toBe(
			400
		)
		expect((await h.admin("POST", "", { ...base, role: "root" })).status).toBe(
			400
		)
	})

	it("answers 409 to exactly one of two concurrent creates with the same email", async () => {
		const body = {
			name: "Race",
			email: email("race"),
			password: "correct-horse-1"
		}
		const results = await Promise.all([
			h.admin("POST", "", body),
			h.admin("POST", "", body)
		])
		expect(results.map((r) => r.status).sort()).toEqual([201, 409])
	})

	it("lists users without credentials", async () => {
		const res = await h.admin("GET", "")
		expect(res.status).toBe(200)
		const users = await res.json()
		const ana = users.find((u: { id: string }) => u.id === userId)
		expect(Object.keys(ana).sort()).toEqual(
			["createdAt", "email", "externalUserId", "id", "name", "role"].sort()
		)
	})

	it("updates name, role and externalUserId; 400 when empty; 404 when unknown", async () => {
		const ok = await h.admin("PATCH", `/${userId}`, {
			name: "Ana B",
			role: "admin",
			externalUserId: null
		})
		expect(ok.status).toBe(200)
		expect(await ok.json()).toMatchObject({
			name: "Ana B",
			role: "admin",
			externalUserId: null
		})
		expect((await h.admin("PATCH", `/${userId}`, {})).status).toBe(400)
		expect((await h.admin("PATCH", "/not-a-uuid", { name: "x" })).status).toBe(
			400
		)
		expect(
			(await h.admin("PATCH", `/${randomUUID()}`, { name: "x" })).status
		).toBe(404)
	})

	it("resets a password (204), revokes sessions, old password stops working", async () => {
		await h.admin("PATCH", `/${userId}`, { role: "user" })
		const first = await h.signIn(mail, "correct-horse-1")
		expect(first.status).toBe(200)
		const cookie = cookieOf(first)
		const before = await h.call("GET", "/categories", { key: null, cookie })
		expect(before.status).toBe(200)

		const reset = await h.admin("PATCH", `/${userId}/password`, {
			password: "brand-new-pass-2"
		})
		expect(reset.status).toBe(204)

		const after = await h.call("GET", "/categories", { key: null, cookie })
		expect(after.status).toBe(401)
		expect((await h.signIn(mail, "correct-horse-1")).status).toBe(401)
		expect((await h.signIn(mail, "brand-new-pass-2")).status).toBe(200)
	})

	it("validates and 404s the password route", async () => {
		expect(
			(await h.admin("PATCH", `/${userId}/password`, { password: "short" }))
				.status
		).toBe(400)
		expect(
			(
				await h.admin("PATCH", `/${randomUUID()}/password`, {
					password: "long-enough-1"
				})
			).status
		).toBe(404)
	})

	it("has no delete route", async () => {
		expect((await h.admin("DELETE", `/${userId}`)).status).toBe(404)
	})
})
