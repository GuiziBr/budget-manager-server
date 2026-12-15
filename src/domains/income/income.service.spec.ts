import { InternalServerErrorException, NotFoundException } from "@nestjs/common"
import { beforeEach, describe, expect, it, vi } from "vitest"
import type { BudgetPeriodService } from "@/domains/budget-period/budget-period.service"
import type { Income } from "./entities/income.entity"
import { IncomeService } from "./income.service"
import type { IncomeRepository } from "./repositories/income.repository"

const userId = "user-1"

const mockIncome: Income = {
	id: "uuid-1",
	budgetPeriodId: "period-uuid-1",
	description: "Monthly salary",
	amount: 5000,
	isSalary: true,
	receivedAt: new Date("2026-04-01"),
	createdAt: new Date(),
	updatedAt: new Date(),
	deletedAt: null
}

const mockRepository: IncomeRepository = {
	findAll: vi.fn(),
	findById: vi.fn(),
	create: vi.fn(),
	update: vi.fn(),
	delete: vi.fn()
}

const mockBudgetPeriodService = {
	findById: vi.fn()
} as unknown as BudgetPeriodService

const currentPeriod = () => {
	const now = new Date()
	return { year: now.getUTCFullYear(), month: now.getUTCMonth() + 1 }
}

const previousPeriod = () => {
	const { year, month } = currentPeriod()
	return month === 1
		? { year: year - 1, month: 12 }
		: { year, month: month - 1 }
}

describe("IncomeService", () => {
	let service: IncomeService

	beforeEach(() => {
		vi.clearAllMocks()
		service = new IncomeService(mockRepository, mockBudgetPeriodService)
	})

	describe("findAll", () => {
		it("should return all incomes", async () => {
			vi.mocked(mockRepository.findAll).mockResolvedValue([mockIncome])
			const result = await service.findAll(userId)
			expect(result).toEqual([mockIncome])
			expect(mockRepository.findAll).toHaveBeenCalledWith(userId, undefined)
		})

		it("should filter by budgetPeriodId when provided", async () => {
			vi.mocked(mockRepository.findAll).mockResolvedValue([mockIncome])
			const result = await service.findAll(userId, "period-uuid-1")
			expect(result).toEqual([mockIncome])
			expect(mockRepository.findAll).toHaveBeenCalledWith(
				userId,
				"period-uuid-1"
			)
		})

		it("should throw InternalServerErrorException on unexpected error", async () => {
			vi.mocked(mockRepository.findAll).mockRejectedValue(new Error("DB down"))
			await expect(service.findAll(userId)).rejects.toThrow(
				InternalServerErrorException
			)
		})
	})

	describe("findById", () => {
		it("should return an income when found", async () => {
			vi.mocked(mockRepository.findById).mockResolvedValue(mockIncome)
			const result = await service.findById(userId, "uuid-1")
			expect(result).toEqual(mockIncome)
			expect(mockRepository.findById).toHaveBeenCalledWith(userId, "uuid-1")
		})

		it("should throw NotFoundException when income not found", async () => {
			vi.mocked(mockRepository.findById).mockResolvedValue(null)
			await expect(service.findById(userId, "uuid-missing")).rejects.toThrow(
				NotFoundException
			)
		})

		it("should throw InternalServerErrorException on unexpected error", async () => {
			vi.mocked(mockRepository.findById).mockRejectedValue(new Error("DB down"))
			await expect(service.findById(userId, "uuid-1")).rejects.toThrow(
				InternalServerErrorException
			)
		})
	})

	describe("create", () => {
		const dto = {
			budgetPeriodId: "period-uuid-1",
			description: "Monthly salary",
			amount: 5000,
			isSalary: true,
			receivedAt: new Date("2026-04-01")
		}

		it("should create and return an income", async () => {
			vi.mocked(mockBudgetPeriodService.findById).mockResolvedValue({} as never)
			vi.mocked(mockRepository.create).mockResolvedValue(mockIncome)
			const result = await service.create(userId, dto)
			expect(result).toEqual(mockIncome)
			expect(mockBudgetPeriodService.findById).toHaveBeenCalledWith(
				userId,
				"period-uuid-1"
			)
			expect(mockRepository.create).toHaveBeenCalledWith(userId, dto)
		})

		it("should throw NotFoundException when budget period not found", async () => {
			vi.mocked(mockBudgetPeriodService.findById).mockRejectedValue(
				new NotFoundException("Budget period with id period-uuid-1 not found")
			)
			await expect(service.create(userId, dto)).rejects.toThrow(
				NotFoundException
			)
			expect(mockRepository.create).not.toHaveBeenCalled()
		})

		it("should throw InternalServerErrorException on unexpected error", async () => {
			vi.mocked(mockBudgetPeriodService.findById).mockResolvedValue({} as never)
			vi.mocked(mockRepository.create).mockRejectedValue(new Error("DB down"))
			await expect(service.create(userId, dto)).rejects.toThrow(
				InternalServerErrorException
			)
		})
	})

	describe("update", () => {
		it("should update and return the income", async () => {
			const dto = { description: "Updated salary", amount: 6000 }
			const updated = { ...mockIncome, ...dto }
			vi.mocked(mockRepository.findById).mockResolvedValue(mockIncome)
			vi.mocked(mockRepository.update).mockResolvedValue(updated)
			const result = await service.update(userId, "uuid-1", dto)
			expect(result).toEqual(updated)
			expect(mockRepository.update).toHaveBeenCalledWith(userId, "uuid-1", dto)
		})

		it("should update an income from a past budget period", async () => {
			const dto = { description: "Fixed salary" }
			const updated = { ...mockIncome, ...dto }
			vi.mocked(mockRepository.findById).mockResolvedValue(mockIncome)
			vi.mocked(mockBudgetPeriodService.findById).mockResolvedValue(
				previousPeriod() as never
			)
			vi.mocked(mockRepository.update).mockResolvedValue(updated)
			const result = await service.update(userId, "uuid-1", dto)
			expect(result).toEqual(updated)
			expect(mockRepository.update).toHaveBeenCalledWith(userId, "uuid-1", dto)
		})

		it("should throw NotFoundException when income not found", async () => {
			vi.mocked(mockRepository.findById).mockResolvedValue(null)
			await expect(
				service.update(userId, "uuid-missing", { description: "x" })
			).rejects.toThrow(NotFoundException)
		})

		it("should throw InternalServerErrorException on unexpected error", async () => {
			vi.mocked(mockRepository.findById).mockResolvedValue(mockIncome)
			vi.mocked(mockRepository.update).mockRejectedValue(new Error("DB down"))
			await expect(
				service.update(userId, "uuid-1", { description: "x" })
			).rejects.toThrow(InternalServerErrorException)
		})
	})

	describe("delete", () => {
		it("should delete the income", async () => {
			vi.mocked(mockRepository.findById).mockResolvedValue(mockIncome)
			vi.mocked(mockRepository.delete).mockResolvedValue(undefined)
			await service.delete(userId, "uuid-1")
			expect(mockRepository.delete).toHaveBeenCalledWith(userId, "uuid-1")
		})

		it("should delete an income from a past budget period", async () => {
			vi.mocked(mockRepository.findById).mockResolvedValue(mockIncome)
			vi.mocked(mockBudgetPeriodService.findById).mockResolvedValue(
				previousPeriod() as never
			)
			vi.mocked(mockRepository.delete).mockResolvedValue(undefined)
			await service.delete(userId, "uuid-1")
			expect(mockRepository.delete).toHaveBeenCalledWith(userId, "uuid-1")
		})

		it("should throw NotFoundException when income not found", async () => {
			vi.mocked(mockRepository.findById).mockResolvedValue(null)
			await expect(service.delete(userId, "uuid-missing")).rejects.toThrow(
				NotFoundException
			)
		})

		it("should throw InternalServerErrorException on unexpected error", async () => {
			vi.mocked(mockRepository.findById).mockResolvedValue(mockIncome)
			vi.mocked(mockRepository.delete).mockRejectedValue(new Error("DB down"))
			await expect(service.delete(userId, "uuid-1")).rejects.toThrow(
				InternalServerErrorException
			)
		})
	})

	describe("tenancy", () => {
		it("should scope every lookup to the given userId", async () => {
			vi.mocked(mockRepository.findById).mockResolvedValue(mockIncome)
			await service.findById("user-2", "uuid-1")
			expect(mockRepository.findById).toHaveBeenCalledWith("user-2", "uuid-1")
			expect(mockRepository.findById).not.toHaveBeenCalledWith(userId, "uuid-1")
		})

		it("should throw NotFoundException when the record belongs to another user", async () => {
			vi.mocked(mockRepository.findById).mockResolvedValue(null)
			await expect(service.findById("user-2", "uuid-1")).rejects.toThrow(
				NotFoundException
			)
		})

		it("should not update or delete a record belonging to another user", async () => {
			vi.mocked(mockRepository.findById).mockResolvedValue(null)
			await expect(
				service.update("user-2", "uuid-1", { description: "x" })
			).rejects.toThrow(NotFoundException)
			await expect(service.delete("user-2", "uuid-1")).rejects.toThrow(
				NotFoundException
			)
			expect(mockRepository.update).not.toHaveBeenCalled()
			expect(mockRepository.delete).not.toHaveBeenCalled()
		})
	})
})
