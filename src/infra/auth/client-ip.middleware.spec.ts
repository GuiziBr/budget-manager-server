import type { IncomingMessage, ServerResponse } from "node:http"
import { afterEach, describe, expect, it, vi } from "vitest"
import { CLIENT_IP_HEADER, setClientIp } from "./client-ip.middleware"

function run(headers: Record<string, string>, remoteAddress?: string) {
	const req = {
		headers,
		socket: { remoteAddress }
	} as unknown as IncomingMessage
	const next = vi.fn()
	setClientIp(req, {} as ServerResponse, next)
	return { req, next }
}

describe("setClientIp", () => {
	it("should set the header from the socket address", () => {
		const { req, next } = run({}, "203.0.113.7")
		expect(req.headers[CLIENT_IP_HEADER]).toBe("203.0.113.7")
		expect(next).toHaveBeenCalledOnce()
	})

	it("should overwrite a client-supplied value", () => {
		const { req } = run({ [CLIENT_IP_HEADER]: "1.2.3.4" }, "203.0.113.7")
		expect(req.headers[CLIENT_IP_HEADER]).toBe("203.0.113.7")
	})

	it("should ignore x-forwarded-for", () => {
		const { req } = run({ "x-forwarded-for": "1.2.3.4" }, "203.0.113.7")
		expect(req.headers[CLIENT_IP_HEADER]).toBe("203.0.113.7")
	})

	it("should drop a client-supplied value when the socket has no address", () => {
		const { req, next } = run({ [CLIENT_IP_HEADER]: "1.2.3.4" })
		expect(req.headers[CLIENT_IP_HEADER]).toBeUndefined()
		expect(next).toHaveBeenCalledOnce()
	})

	describe("on Vercel", () => {
		afterEach(() => vi.unstubAllEnvs())

		it("should use x-vercel-forwarded-for instead of the local peer", () => {
			vi.stubEnv("VERCEL", "1")
			const { req } = run(
				{ "x-vercel-forwarded-for": "198.51.100.9" },
				"127.0.0.1"
			)
			expect(req.headers[CLIENT_IP_HEADER]).toBe("198.51.100.9")
		})

		it("should fall back to the peer when the header is missing", () => {
			vi.stubEnv("VERCEL", "1")
			const { req } = run({}, "127.0.0.1")
			expect(req.headers[CLIENT_IP_HEADER]).toBe("127.0.0.1")
		})

		it("should still ignore x-forwarded-for", () => {
			vi.stubEnv("VERCEL", "1")
			const { req } = run({ "x-forwarded-for": "1.2.3.4" }, "127.0.0.1")
			expect(req.headers[CLIENT_IP_HEADER]).toBe("127.0.0.1")
		})
	})
})
