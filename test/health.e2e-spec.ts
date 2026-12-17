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

	// The repository relies on SET LOCAL statement_timeout to free the pooled
	// connection of a stalled probe. This runs the same mechanism against the
	// real database with a query that would otherwise run for 30 seconds.
	it("cancels a stalled query on the server so it stops holding a connection", async () => {
		const { DatabaseService } = await import(
			"@/infra/database/database.service"
		)
		const db = server.app.get(DatabaseService)

		const started = Date.now()
		await expect(
			db.$transaction(async (tx) => {
				await tx.$executeRawUnsafe("SET LOCAL statement_timeout = 200")
				await tx.$queryRaw`SELECT pg_sleep(30), 'health-stall-probe'`
			})
		).rejects.toBeDefined()
		expect(Date.now() - started).toBeLessThan(5000)

		const running = await db.$queryRaw<{ n: bigint }[]>`
			SELECT count(*) AS n FROM pg_stat_activity
			WHERE query LIKE '%health-stall-probe%'
			  AND state = 'active'
			  AND pid <> pg_backend_pid()`
		expect(Number(running[0].n)).toBe(0)
		expect((await h.call("GET", "/health", { key: null })).status).toBe(200)
	})
})
