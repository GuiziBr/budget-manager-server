import { describe, expect, it } from "vitest"
import { FixedWindowRateLimiter } from "./admin-rate-limiter"

describe("FixedWindowRateLimiter", () => {
	it("allows up to max calls per window, then blocks", () => {
		const limiter = new FixedWindowRateLimiter(2, 1000)
		expect(limiter.allow("a", 0)).toBe(true)
		expect(limiter.allow("a", 1)).toBe(true)
		expect(limiter.allow("a", 2)).toBe(false)
	})

	it("resets after the window and tracks keys independently", () => {
		const limiter = new FixedWindowRateLimiter(1, 1000)
		expect(limiter.allow("a", 0)).toBe(true)
		expect(limiter.allow("b", 0)).toBe(true)
		expect(limiter.allow("a", 500)).toBe(false)
		expect(limiter.allow("a", 1000)).toBe(true)
	})
})
