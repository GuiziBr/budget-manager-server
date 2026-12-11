import { beforeEach, describe, expect, it, vi } from "vitest"
import { BudgetEnvelopeController } from "./budget-envelope.controller"
import type { BudgetEnvelopeService } from "./budget-envelope.service"
import type {
	BudgetEnvelope,
	BudgetEnvelopeWithSpend
} from "./entities/budget-envelope.entity"

const userId = "user-1"

const mockEnvelope: BudgetEnvelope = {
	id: "envelope-uuid",
	budgetPeriodId: "period-uuid",
	categoryId: "category-uuid",
	allocatedAmount: 500,
	createdAt: new Date(),
	updatedAt: new Date(),
	deletedAt: null
}

const mockEnvelopeWithSpend: BudgetEnvelopeWithSpend = {
	...mockEnvelope,
	spentAmount: 245.18,
	spendUpdatedAt: new Date()
}

const mockService: BudgetEnvelopeService = {
	findAll: vi.fn(),
	findById: vi.fn(),
	create: vi.fn(),
	update: vi.fn(),
	delete: vi.fn()
} as unknown as BudgetEnvelopeService

describe("BudgetEnvelopeController", () => {
	let controller: BudgetEnvelopeController

	beforeEach(() => {
		vi.clearAllMocks()
		controller = new BudgetEnvelopeController(mockService)
	})

	describe("findAll", () => {
		it("should delegate to service.findAll without filter", async () => {
			vi.mocked(mockService.findAll).mockResolvedValue([mockEnvelopeWithSpend])
			const result = await controller.findAll(userId)
			expect(result).toEqual([mockEnvelopeWithSpend])
			expect(mockService.findAll).toHaveBeenCalledWith(userId, undefined)
		})

		it("should delegate to service.findAll with budgetPeriodId", async () => {
			vi.mocked(mockService.findAll).mockResolvedValue([mockEnvelopeWithSpend])
			await controller.findAll(userId, "period-uuid")
			expect(mockService.findAll).toHaveBeenCalledWith(userId, "period-uuid")
		})
	})

	describe("findById", () => {
		it("should delegate to service.findById with the given id", async () => {
			vi.mocked(mockService.findById).mockResolvedValue(mockEnvelopeWithSpend)
			const result = await controller.findById(userId, "envelope-uuid")
			expect(result).toEqual(mockEnvelopeWithSpend)
			expect(mockService.findById).toHaveBeenCalledWith(userId, "envelope-uuid")
		})
	})

	describe("create", () => {
		it("should delegate to service.create with the dto", async () => {
			const dto = {
				budgetPeriodId: "period-uuid",
				categoryId: "category-uuid",
				allocatedAmount: 500
			}
			vi.mocked(mockService.create).mockResolvedValue(mockEnvelopeWithSpend)
			const result = await controller.create(userId, dto)
			expect(result).toEqual(mockEnvelopeWithSpend)
			expect(mockService.create).toHaveBeenCalledWith(userId, dto)
		})
	})

	describe("update", () => {
		it("should delegate to service.update with id and dto", async () => {
			const updated = { ...mockEnvelope, allocatedAmount: 600 }
			vi.mocked(mockService.update).mockResolvedValue(updated)
			const result = await controller.update(userId, "envelope-uuid", {
				allocatedAmount: 600
			})
			expect(result).toEqual(updated)
			expect(mockService.update).toHaveBeenCalledWith(userId, "envelope-uuid", {
				allocatedAmount: 600
			})
		})
	})

	describe("delete", () => {
		it("should delegate to service.delete with the given id", async () => {
			vi.mocked(mockService.delete).mockResolvedValue(undefined)
			await controller.delete(userId, "envelope-uuid")
			expect(mockService.delete).toHaveBeenCalledWith(userId, "envelope-uuid")
		})
	})
})
