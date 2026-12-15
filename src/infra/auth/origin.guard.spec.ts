import {
	type ExecutionContext,
	ForbiddenException,
	UnsupportedMediaTypeException
} from "@nestjs/common"
import type { ConfigService } from "@nestjs/config"
import { describe, expect, it } from "vitest"
import type { Env } from "@/infra/env"
import { OriginGuard } from "./origin.guard"

const FRONTEND = "https://app.example.com"

const guard = new OriginGuard({
	get: () => FRONTEND
} as unknown as ConfigService<Env, true>)

function contextFor(
	method: string,
	headers: Record<string, string> = {},
	json = true
) {
	const req = {
		method,
		headers,
		is: (type: string) => (json && type === "application/json") || false
	}
	return {
		switchToHttp: () => ({ getRequest: () => req })
	} as unknown as ExecutionContext
}

describe("OriginGuard", () => {
	it("should allow safe methods regardless of origin", () => {
		expect(
			guard.canActivate(contextFor("GET", { origin: "https://evil.test" }))
		).toBe(true)
	})

	it("should reject a state-changing request from another origin", () => {
		expect(() =>
			guard.canActivate(contextFor("POST", { origin: "https://evil.test" }))
		).toThrow(ForbiddenException)
	})

	it("should reject a request from a sibling subdomain", () => {
		expect(() =>
			guard.canActivate(
				contextFor("DELETE", { origin: "https://other.example.com" })
			)
		).toThrow(ForbiddenException)
	})

	it("should allow a request from the frontend origin", () => {
		expect(
			guard.canActivate(
				contextFor("POST", { origin: FRONTEND, "content-length": "10" })
			)
		).toBe(true)
	})

	it("should allow a request without Origin (server-to-server, curl)", () => {
		expect(guard.canActivate(contextFor("PATCH"))).toBe(true)
	})

	it("should allow a body-less DELETE", () => {
		expect(guard.canActivate(contextFor("DELETE", {}, false))).toBe(true)
	})

	it("should reject a non-JSON body", () => {
		expect(() =>
			guard.canActivate(contextFor("POST", { "content-length": "10" }, false))
		).toThrow(UnsupportedMediaTypeException)
	})
})
