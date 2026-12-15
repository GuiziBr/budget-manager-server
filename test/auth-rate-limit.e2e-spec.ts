import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { api, boot, email, type Server } from "./helpers/e2e-app"

describe("sign-in rate limit", () => {
	let server: Server
	let h: ReturnType<typeof api>

	beforeAll(async () => {
		server = await boot()
		h = api(server)
	})
	afterAll(async () => {
		await server.app.close()
	})

	it("answers 429 after repeated sign-in attempts", async () => {
		const statuses: number[] = []
		for (let i = 0; i < 7; i++) {
			statuses.push((await h.signIn(email("nobody"), "whatever-123")).status)
		}
		expect(statuses.slice(0, 5)).toEqual([401, 401, 401, 401, 401])
		expect(statuses).toContain(429)
	})
})
