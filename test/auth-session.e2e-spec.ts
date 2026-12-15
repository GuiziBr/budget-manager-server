import { afterAll, beforeAll, describe, expect, it } from "vitest"
import {
	api,
	boot,
	cleanup,
	cookieOf,
	email,
	ORIGIN,
	type Server
} from "./helpers/e2e-app"

describe("sessions and authorization boundaries", () => {
	let server: Server
	let h: ReturnType<typeof api>
	const userMail = email("user")
	const adminMail = email("admin")
	const password = "correct-horse-1"
	let userCookie: string
	let adminCookie: string
	let signInBody: Record<string, unknown>
	let signInSetCookie: string[]

	beforeAll(async () => {
		server = await boot()
		h = api(server)
		await h.admin("POST", "", {
			name: "U",
			email: userMail,
			password,
			externalUserId: "ext-u"
		})
		await h.admin("POST", "", {
			name: "A",
			email: adminMail,
			password,
			role: "admin"
		})
		const u = await h.signIn(userMail, password)
		signInBody = await u.json()
		signInSetCookie = u.headers.getSetCookie()
		userCookie = cookieOf(u)
		adminCookie = cookieOf(await h.signIn(adminMail, password))
	})
	afterAll(async () => {
		await cleanup(server)
		await server.app.close()
	})

	it("sets an HttpOnly, SameSite=Lax session cookie on sign-in", () => {
		const cookie = signInSetCookie.find((c) => c.includes("session_token"))
		expect(cookie).toBeDefined()
		expect(cookie).toMatch(/HttpOnly/i)
		expect(cookie).toMatch(/SameSite=Lax/i)
		expect(cookie).toMatch(/Path=\//i)
		// Plain HTTP here: no Secure flag and no __Secure- prefix.
	})

	it("never returns externalUserId from sign-in or get-session", async () => {
		expect(JSON.stringify(signInBody)).not.toContain("externalUserId")
		expect(JSON.stringify(signInBody)).not.toContain("ext-u")
		const res = await h.call("GET", "/api/auth/get-session", {
			key: null,
			cookie: userCookie
		})
		expect(res.status).toBe(200)
		const body = await res.json()
		expect(body.user.email).toBe(userMail)
		expect(body.user.role).toBe("user")
		expect(JSON.stringify(body)).not.toContain("externalUserId")
	})

	it("authenticates API requests: 401 without a cookie, 200 with one", async () => {
		expect((await h.call("GET", "/categories", { key: null })).status).toBe(401)
		expect(
			(await h.call("GET", "/categories", { key: null, cookie: userCookie }))
				.status
		).toBe(200)
	})

	it("lets a same-origin POST through the origin guard, blocks a foreign one", async () => {
		const ok = await h.call("POST", "/api/auth/sign-out", {
			key: null,
			cookie: adminCookie,
			origin: ORIGIN,
			body: {}
		})
		expect(ok.status).toBe(200)
		const bad = await h.call("POST", "/categories", {
			key: null,
			cookie: userCookie,
			origin: "https://evil.example",
			body: { name: "x" }
		})
		expect(bad.status).toBe(403)
	})

	it("answers 415 for a non-JSON POST body", async () => {
		const res = await h.call("POST", "/categories", {
			key: null,
			cookie: userCookie,
			origin: ORIGIN,
			rawBody: "name=x",
			contentType: "application/x-www-form-urlencoded"
		})
		expect(res.status).toBe(415)
	})

	it("signs out: the session stops working", async () => {
		const out = await h.call("POST", "/api/auth/sign-out", {
			key: null,
			cookie: userCookie,
			origin: ORIGIN,
			body: {}
		})
		expect(out.status).toBe(200)
		expect(
			(await h.call("GET", "/categories", { key: null, cookie: userCookie }))
				.status
		).toBe(401)
	})

	it("keeps public sign-up closed (400)", async () => {
		const res = await h.call("POST", "/api/auth/sign-up/email", {
			key: null,
			origin: ORIGIN,
			body: { name: "x", email: email("signup"), password }
		})
		expect(res.status).toBe(400)
		expect((await res.json()).code).toBe("EMAIL_PASSWORD_SIGN_UP_DISABLED")
	})

	it("does not expose Better Auth admin routes, even to an admin session", async () => {
		// adminCookie was signed out above, so sign in again would burn the
		// sign-in budget; the 404 comes from middleware before any session check.
		for (const path of [
			"/api/auth/admin/list-users",
			"/api/auth/admin/set-role",
			"/api/auth/admin/impersonate-user",
			"/api/auth/admin/create-user"
		]) {
			const res = await h.call("POST", path, {
				key: null,
				cookie: adminCookie,
				origin: ORIGIN,
				body: {}
			})
			expect(res.status).toBe(404)
		}
	})

	it("does not let any session reach /admin/*: key required (401)", async () => {
		const fresh = cookieOf(await h.signIn(adminMail, password))
		const withSession = await h.call("GET", "/admin/users", {
			key: null,
			cookie: fresh
		})
		expect(withSession.status).toBe(401)
		const role = (
			await (
				await h.call("GET", "/api/auth/get-session", {
					key: null,
					cookie: fresh
				})
			).json()
		).user.role
		expect(role).toBe("admin")
	})
})
