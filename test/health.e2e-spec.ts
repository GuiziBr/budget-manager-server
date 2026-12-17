import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import { api, boot, type Server } from "./helpers/e2e-app"

describe("GET /health", () => {
	let server: Server
	let h: ReturnType<typeof api>

	beforeAll(async () => {
		server = await boot()
		h = api(server)
	})
	afterAll(() => server.app.close())

	it("answers 200 without a session, key or origin", async () => {
		const res = await h.call("GET", "/health", { key: null })
		expect(res.status).toBe(200)
		expect(await res.json()).toEqual({ status: "ok" })
	})

	it("answers 503 with a generic body when the database fails", async () => {
		const { DatabaseService } = await import(
			"@/infra/database/database.service"
		)
		const db = server.app.get(DatabaseService)
		const spy = vi
			.spyOn(db, "$transaction")
			.mockRejectedValueOnce(
				new Error("connect ECONNREFUSED 10.0.0.5:5432") as never
			)

		const res = await h.call("GET", "/health", { key: null })

		expect(spy).toHaveBeenCalled()
		expect(res.status).toBe(503)
		const text = await res.text()
		expect(text).not.toContain("ECONNREFUSED")
		spy.mockRestore()
		expect((await h.call("GET", "/health", { key: null })).status).toBe(200)
	})

	it("answers 503 instead of hanging when the database stalls", async () => {
		const { DatabaseService } = await import(
			"@/infra/database/database.service"
		)
		const db = server.app.get(DatabaseService)
		const spy = vi
			.spyOn(db, "$transaction")
			.mockReturnValueOnce(new Promise(() => {}) as never)

		const started = Date.now()
		const res = await h.call("GET", "/health", { key: null })

		expect(res.status).toBe(503)
		expect(Date.now() - started).toBeLessThan(10_000)
		spy.mockRestore()
	})
})
