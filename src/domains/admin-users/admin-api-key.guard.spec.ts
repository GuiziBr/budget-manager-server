import {
	type ExecutionContext,
	HttpException,
	UnauthorizedException
} from "@nestjs/common"
import type { ConfigService } from "@nestjs/config"
import { describe, expect, it } from "vitest"
import type { Env } from "@/infra/env"
import { AdminApiKeyGuard } from "./admin-api-key.guard"

const KEY = "k".repeat(40)

function build() {
	const config = { get: () => KEY } as unknown as ConfigService<Env, true>
	return new AdminApiKeyGuard(config)
}

function ctx(headers: Record<string, unknown>, ip = "1.1.1.1") {
	return {
		switchToHttp: () => ({
			getRequest: () => ({ headers, socket: { remoteAddress: ip } })
		})
	} as unknown as ExecutionContext
}

describe("AdminApiKeyGuard", () => {
	it("allows the correct key", () => {
		expect(build().canActivate(ctx({ "x-admin-api-key": KEY }))).toBe(true)
	})

	it("rejects a missing key with 401", () => {
		expect(() => build().canActivate(ctx({}))).toThrow(UnauthorizedException)
	})

	it("rejects a wrong key, including one of a different length", () => {
		const guard = build()
		expect(() => guard.canActivate(ctx({ "x-admin-api-key": "nope" }))).toThrow(
			UnauthorizedException
		)
		expect(() =>
			guard.canActivate(ctx({ "x-admin-api-key": `${KEY}x` }))
		).toThrow(UnauthorizedException)
	})

	it("rejects a repeated header (array value)", () => {
		expect(() =>
			build().canActivate(ctx({ "x-admin-api-key": [KEY, KEY] }))
		).toThrow(UnauthorizedException)
	})

	it("answers 429 once a caller exceeds the limit", () => {
		const guard = build()
		for (let i = 0; i < 20; i++) {
			guard.canActivate(ctx({ "x-admin-api-key": KEY }, "2.2.2.2"))
		}
		try {
			guard.canActivate(ctx({ "x-admin-api-key": KEY }, "2.2.2.2"))
			expect.unreachable()
		} catch (error) {
			expect(error).toBeInstanceOf(HttpException)
			expect((error as HttpException).getStatus()).toBe(429)
		}
		// Other callers are unaffected.
		expect(guard.canActivate(ctx({ "x-admin-api-key": KEY }, "3.3.3.3"))).toBe(
			true
		)
	})
})
