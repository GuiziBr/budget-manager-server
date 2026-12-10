import type { IncomingMessage, ServerResponse } from "node:http"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { blockBetterAuthAdminRoutes } from "./block-admin-routes.middleware"

describe("blockBetterAuthAdminRoutes", () => {
	const next = vi.fn()
	const res = {
		statusCode: 200,
		setHeader: vi.fn(),
		end: vi.fn()
	}

	function run(url: string) {
		blockBetterAuthAdminRoutes(
			{ url } as IncomingMessage,
			res as unknown as ServerResponse,
			next
		)
	}

	beforeEach(() => {
		vi.clearAllMocks()
		res.statusCode = 200
	})

	it.each([
		"/api/auth/admin/list-users",
		"/api/auth/admin",
		"/api/auth/admin/impersonate-user?x=1",
		"/api/auth/ADMIN/set-role",
		"/api/auth//admin/set-role",
		"/api/auth/%61dmin/set-role",
		"/api/auth/x/../admin/create-user",
		"/api/auth/x/%2e%2e/admin/create-user",
		"/api/auth/x/%2E%2E%2Fadmin/create-user",
		"/api/auth/./admin/list-users",
		"//api/auth/admin/list-users",
		"///api/auth/admin/list-users",
		"/%2Fapi/auth/admin/list-users",
		"/\\api/auth/admin/list-users",
		"/api/auth/x\\..\\admin/list-users"
	])("should answer 404 for %s", (url) => {
		run(url)
		expect(res.statusCode).toBe(404)
		expect(res.end).toHaveBeenCalled()
		expect(next).not.toHaveBeenCalled()
	})

	it.each([
		"/api/auth/sign-in/email",
		"/api/auth/get-session",
		"/api/auth/administrator"
	])("should pass %s through", (url) => {
		run(url)
		expect(next).toHaveBeenCalledOnce()
		expect(res.end).not.toHaveBeenCalled()
	})

	it("should not throw on a malformed escape sequence", () => {
		run("/api/auth/%E0%A4%A")
		expect(next).toHaveBeenCalledOnce()
	})
})
