import { beforeEach, describe, expect, it, vi } from "vitest"
import { HealthController } from "./health.controller"
import type { HealthService } from "./health.service"

const mockService: HealthService = {
	check: vi.fn()
} as unknown as HealthService

describe("HealthController", () => {
	let controller: HealthController

	beforeEach(() => {
		vi.clearAllMocks()
		controller = new HealthController(mockService)
	})

	it("returns what the service reports", async () => {
		vi.mocked(mockService.check).mockResolvedValue({ status: "ok" })

		await expect(controller.check()).resolves.toEqual({ status: "ok" })
	})

	it("propagates a failed check", async () => {
		const failure = new Error("down")
		vi.mocked(mockService.check).mockRejectedValue(failure)

		await expect(controller.check()).rejects.toBe(failure)
	})
})
