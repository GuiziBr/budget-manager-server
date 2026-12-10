import { describe, expect, it } from "vitest"
import { envSchema } from "./env"

const validEnv = {
	DATABASE_URL: "postgresql://admin:admin@localhost:5432/db?schema=public",
	EXPENSE_API_URL: "http://host.docker.internal:3000",
	EXPENSE_API_KEY: "secret",
	EXPENSE_API_USER_ID: "7c1f0d3e-5b0a-4b8e-9a52-1f6a2c4d8e90",
	BETTER_AUTH_SECRET: "a".repeat(32),
	BETTER_AUTH_URL: "http://localhost:3001",
	FRONTEND_ORIGIN: "http://localhost:3001",
	ADMIN_API_KEY: "b".repeat(32)
}

describe("envSchema", () => {
	it("should accept a valid environment", () => {
		expect(envSchema.safeParse(validEnv).success).toBe(true)
	})

	it("should reject EXPENSE_API_URL without an http(s) scheme", () => {
		const result = envSchema.safeParse({
			...validEnv,
			EXPENSE_API_URL: "localhost:3000"
		})
		expect(result.success).toBe(false)
	})

	it("should reject a BETTER_AUTH_SECRET shorter than 32 characters", () => {
		const result = envSchema.safeParse({
			...validEnv,
			BETTER_AUTH_SECRET: "short"
		})
		expect(result.success).toBe(false)
	})

	it("should reject an ADMIN_API_KEY shorter than 32 characters", () => {
		const result = envSchema.safeParse({ ...validEnv, ADMIN_API_KEY: "short" })
		expect(result.success).toBe(false)
	})

	it("should reject an ADMIN_API_KEY equal to BETTER_AUTH_SECRET", () => {
		const result = envSchema.safeParse({
			...validEnv,
			ADMIN_API_KEY: validEnv.BETTER_AUTH_SECRET
		})
		expect(result.success).toBe(false)
	})

	it("should normalise a trailing slash on FRONTEND_ORIGIN", () => {
		const result = envSchema.safeParse({
			...validEnv,
			FRONTEND_ORIGIN: "https://app.example.com/"
		})
		expect(result.success && result.data.FRONTEND_ORIGIN).toBe(
			"https://app.example.com"
		)
	})

	it("should reject a FRONTEND_ORIGIN with a path", () => {
		const result = envSchema.safeParse({
			...validEnv,
			FRONTEND_ORIGIN: "https://app.example.com/app"
		})
		expect(result.success).toBe(false)
	})
})
