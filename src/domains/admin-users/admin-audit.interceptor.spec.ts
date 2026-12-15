import {
	type CallHandler,
	type ExecutionContext,
	Logger,
	NotFoundException
} from "@nestjs/common"
import { lastValueFrom, of, throwError } from "rxjs"
import { describe, expect, it, vi } from "vitest"
import { AdminAuditInterceptor } from "./admin-audit.interceptor"

function ctx() {
	return {
		switchToHttp: () => ({
			getRequest: () => ({
				method: "PATCH",
				route: { path: "/admin/users/:id" },
				params: { id: "uuid-1" },
				body: { password: "secret-password" },
				headers: { "x-admin-api-key": "secret-key" }
			})
		})
	} as unknown as ExecutionContext
}

describe("AdminAuditInterceptor", () => {
	it("logs success with route and target, without secrets", async () => {
		const interceptor = new AdminAuditInterceptor()
		const log = vi
			.spyOn(Logger.prototype, "log")
			.mockImplementation(() => undefined)
		const handler: CallHandler = { handle: () => of("ok") }
		await lastValueFrom(interceptor.intercept(ctx(), handler))
		expect(log).toHaveBeenCalledWith(
			"PATCH /admin/users/:id target=uuid-1 outcome=success"
		)
		expect(JSON.stringify(log.mock.calls)).not.toContain("secret")
	})

	it("logs failures with the status and rethrows", async () => {
		const interceptor = new AdminAuditInterceptor()
		const warn = vi
			.spyOn(Logger.prototype, "warn")
			.mockImplementation(() => undefined)
		const handler: CallHandler = {
			handle: () => throwError(() => new NotFoundException())
		}
		await expect(
			lastValueFrom(interceptor.intercept(ctx(), handler))
		).rejects.toBeInstanceOf(NotFoundException)
		expect(warn).toHaveBeenCalledWith(
			"PATCH /admin/users/:id target=uuid-1 outcome=failed status=404"
		)
	})
})
