import { describe, expect, it } from "vitest"
import { createAdminUserSchema } from "./create-admin-user.dto"
import { setAdminUserPasswordSchema } from "./set-admin-user-password.dto"
import { updateAdminUserSchema } from "./update-admin-user.dto"

const valid = { name: "Ana", email: "ana@example.com", password: "12345678" }

describe("createAdminUserSchema", () => {
	it("defaults role to user", () => {
		expect(createAdminUserSchema.parse(valid).role).toBe("user")
	})

	it("rejects short passwords, bad emails and unknown roles", () => {
		expect(
			createAdminUserSchema.safeParse({ ...valid, password: "1234567" }).success
		).toBe(false)
		expect(
			createAdminUserSchema.safeParse({ ...valid, email: "nope" }).success
		).toBe(false)
		expect(
			createAdminUserSchema.safeParse({ ...valid, role: "root" }).success
		).toBe(false)
	})
})

describe("updateAdminUserSchema", () => {
	it("requires at least one field", () => {
		expect(updateAdminUserSchema.safeParse({}).success).toBe(false)
		expect(updateAdminUserSchema.safeParse({ role: "admin" }).success).toBe(
			true
		)
	})

	it("allows clearing externalUserId with null", () => {
		expect(
			updateAdminUserSchema.parse({ externalUserId: null }).externalUserId
		).toBeNull()
	})

	it("ignores unknown keys such as email", () => {
		expect(updateAdminUserSchema.parse({ name: "B", email: "x@y.z" })).toEqual({
			name: "B"
		})
	})
})

describe("setAdminUserPasswordSchema", () => {
	it("enforces 8 to 128 characters", () => {
		expect(
			setAdminUserPasswordSchema.safeParse({ password: "short" }).success
		).toBe(false)
		expect(
			setAdminUserPasswordSchema.safeParse({ password: "x".repeat(129) })
				.success
		).toBe(false)
		expect(
			setAdminUserPasswordSchema.safeParse({ password: "x".repeat(8) }).success
		).toBe(true)
	})
})
