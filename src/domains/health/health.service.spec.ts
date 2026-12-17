import { ServiceUnavailableException } from "@nestjs/common"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { HEALTH_DEADLINE_MS, HealthService } from "./health.service"
import type { HealthRepository } from "./repositories/health.repository"

const mockRepository: HealthRepository = {
	ping: vi.fn()
} as unknown as HealthRepository

describe("HealthService", () => {
	let service: HealthService

	beforeEach(() => {
		vi.clearAllMocks()
		service = new HealthService(mockRepository)
	})

	it("reports ok when the database answers", async () => {
		vi.mocked(mockRepository.ping).mockResolvedValue()

		await expect(service.check()).resolves.toEqual({ status: "ok" })
		expect(mockRepository.ping).toHaveBeenCalledOnce()
	})

	it("throws 503 without leaking the cause when the database fails", async () => {
		vi.mocked(mockRepository.ping).mockRejectedValue(
			new Error("connect ECONNREFUSED 10.0.0.5:5432")
		)

		const error = await service.check().catch((e) => e)

		expect(error).toBeInstanceOf(ServiceUnavailableException)
		expect(JSON.stringify(error.getResponse())).not.toContain("ECONNREFUSED")
	})

	describe("when the database stops answering", () => {
		beforeEach(() => vi.useFakeTimers())
		afterEach(() => vi.useRealTimers())

		it("gives up at the deadline with the generic 503", async () => {
			vi.mocked(mockRepository.ping).mockReturnValue(new Promise(() => {}))

			const result = service.check().catch((e) => e)
			await vi.advanceTimersByTimeAsync(HEALTH_DEADLINE_MS)

			expect(await result).toBeInstanceOf(ServiceUnavailableException)
		})

		it("does not wait for the deadline when the database answers", async () => {
			vi.mocked(mockRepository.ping).mockResolvedValue()

			await expect(service.check()).resolves.toEqual({ status: "ok" })
			expect(vi.getTimerCount()).toBe(0)
		})
	})
})
