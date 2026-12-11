import { afterAll, beforeAll, describe, expect, it } from "vitest"
import {
	api,
	boot,
	cleanup,
	cookieOf,
	email,
	ORIGIN,
	run,
	type Server
} from "./helpers/e2e-app"

const LOOKUPS = [
	{
		path: "/categories",
		body: (n: string) => ({ name: n, hasBudgetEnvelope: false })
	},
	{
		path: "/payment-types",
		body: (n: string) => ({ name: n, hasStatement: false })
	},
	{ path: "/banks", body: (n: string) => ({ name: n }) },
	{ path: "/stores", body: (n: string) => ({ name: n }) }
]

describe("lookup writes need the admin role", () => {
	let server: Server
	let h: ReturnType<typeof api>
	let userCookie: string
	let adminCookie: string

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

	beforeAll(async () => {
		server = await boot()
		h = api(server)
		userCookie = await signedIn("plain", "user")
		adminCookie = await signedIn("boss", "admin")
	})
	afterAll(async () => {
		const { DatabaseService } = await import(
			"@/infra/database/database.service"
		)
		const db = server.app.get(DatabaseService)
		await db.category.deleteMany({ where: { name: { endsWith: run } } })
		await db.paymentType.deleteMany({ where: { name: { endsWith: run } } })
		await db.bank.deleteMany({ where: { name: { endsWith: run } } })
		await db.store.deleteMany({ where: { name: { endsWith: run } } })
		await cleanup(server)
		await server.app.close()
	})

	const call = (
		method: string,
		path: string,
		cookie?: string,
		body?: unknown
	) => h.call(method, path, { key: null, cookie, body })

	for (const { path, body } of LOOKUPS) {
		describe(path, () => {
			let id: string

			it("returns 401 without a session", async () => {
				expect((await call("GET", path)).status).toBe(401)
				expect(
					(await call("POST", path, undefined, body(`a-${run}`))).status
				).toBe(401)
			})

			it("lets a plain user read but not write (403)", async () => {
				expect((await call("GET", path, userCookie)).status).toBe(200)
				const res = await call("POST", path, userCookie, body(`u-${run}`))
				expect(res.status).toBe(403)
				expect(await res.json()).toEqual({
					message: "Insufficient permissions",
					error: "Forbidden",
					statusCode: 403
				})
			})

			it("lets an admin create, update and delete", async () => {
				const created = await call("POST", path, adminCookie, body(`c-${run}`))
				expect(created.status).toBe(201)
				id = (await created.json()).id

				expect((await call("GET", `${path}/${id}`, userCookie)).status).toBe(
					200
				)

				const patchAsUser = await call("PATCH", `${path}/${id}`, userCookie, {
					name: `x-${run}`
				})
				expect(patchAsUser.status).toBe(403)
				const deleteAsUser = await call("DELETE", `${path}/${id}`, userCookie)
				expect(deleteAsUser.status).toBe(403)

				const patched = await call("PATCH", `${path}/${id}`, adminCookie, {
					name: `p-${run}`
				})
				expect(patched.status).toBe(200)
				expect(
					(await call("DELETE", `${path}/${id}`, adminCookie)).status
				).toBe(204)
			})
		})
	}

	it("keeps the Origin check for admin writes", async () => {
		const res = await h.call("POST", "/banks", {
			key: null,
			cookie: adminCookie,
			origin: "http://evil.example",
			body: { name: `o-${run}` }
		})
		expect(res.status).toBe(403)
		const ok = await h.call("POST", "/banks", {
			key: null,
			cookie: adminCookie,
			origin: ORIGIN,
			body: { name: `o2-${run}` }
		})
		expect(ok.status).toBe(201)
	})

	it("reads the role from users.role on every request", async () => {
		const { DatabaseService } = await import(
			"@/infra/database/database.service"
		)
		const db = server.app.get(DatabaseService)
		await db.user.update({
			where: { email: email("plain") },
			data: { role: "admin" }
		})
		const res = await call("POST", "/stores", userCookie, { name: `r-${run}` })
		expect(res.status).toBe(201)
		await db.user.update({
			where: { email: email("plain") },
			data: { role: "user" }
		})
		expect(
			(await call("POST", "/stores", userCookie, { name: `r2-${run}` })).status
		).toBe(403)
	})
})
