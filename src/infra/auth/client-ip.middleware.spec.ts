import type { IncomingMessage, ServerResponse } from "node:http"
import { describe, expect, it, vi } from "vitest"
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
})
