import { beforeEach, describe, expect, it, vi } from "vitest"
import { ExpenseType } from "./dtos/create-expense.dto"
import type { Expense } from "./entities/expense.entity"
import { ExpenseController } from "./expense.controller"
import type { ExpenseService } from "./expense.service"

const userId = "user-1"

const mockExpense: Expense = {
	id: "expense-uuid-1",
	budgetPeriodId: "period-uuid-1",
	recurringExpenseId: null,
	description: "Groceries",
	installmentNumber: null,
	purchasedAt: new Date("2026-04-01"),
	dueAt: null,
	paidAt: null,
	amount: 150,
	category: { id: "category-uuid-1", name: "Groceries" },
	paymentType: { id: "payment-type-uuid-1", name: "Credit card" },
	bank: null,
	store: null,
	installment: null,
	monthsRunning: null,
	createdAt: new Date(),
	updatedAt: new Date(),
	deletedAt: null
}

const mockService: ExpenseService = {
	findAll: vi.fn(),
	findById: vi.fn(),
	create: vi.fn(),
	update: vi.fn(),
	delete: vi.fn()
} as unknown as ExpenseService

describe("ExpenseController", () => {
	let controller: ExpenseController

	beforeEach(() => {
		vi.clearAllMocks()
		controller = new ExpenseController(mockService)
	})

	describe("findAll", () => {
		it("should delegate to service.findAll with filters", async () => {
			const response = {
				data: [mockExpense],
				total: 1,
				totalAmount: 10,
				page: 1,
				limit: 20
			}
			vi.mocked(mockService.findAll).mockResolvedValue(response)
			const result = await controller.findAll(
				userId,
				"period-uuid-1",
				1,
				20,
				"amount",
				"asc"
			)
			expect(result).toEqual(response)
			expect(mockService.findAll).toHaveBeenCalledWith(userId, {
				budgetPeriodId: "period-uuid-1",
				page: 1,
				limit: 20,
				sortBy: "amount",
				sortOrder: "asc"
			})
		})

		it.each(["categoryName", "paymentTypeName", "bankName"] as const)(
			"should forward sortBy %s to the service",
			async (sortBy) => {
				const response = {
					data: [],
					total: 0,
					totalAmount: 0,
					page: 1,
					limit: 20
				}
				vi.mocked(mockService.findAll).mockResolvedValue(response)
				await controller.findAll(
					userId,
					undefined,
					undefined,
					undefined,
					sortBy,
					"desc"
				)
				expect(mockService.findAll).toHaveBeenCalledWith(
					userId,
					expect.objectContaining({ sortBy, sortOrder: "desc" })
				)
			}
		)

		it("should delegate with undefined filters when not provided", async () => {
			const response = {
				data: [],
				total: 0,
				totalAmount: 0,
				page: 1,
				limit: 20
			}
			vi.mocked(mockService.findAll).mockResolvedValue(response)
			await controller.findAll(userId)
			expect(mockService.findAll).toHaveBeenCalledWith(userId, {
				budgetPeriodId: undefined,
				page: undefined,
				limit: undefined,
				sortBy: undefined,
				sortOrder: undefined
			})
		})
	})

	describe("findById", () => {
		it("should delegate to service.findById", async () => {
			vi.mocked(mockService.findById).mockResolvedValue(mockExpense)
			const result = await controller.findById(userId, "expense-uuid-1")
			expect(result).toEqual(mockExpense)
			expect(mockService.findById).toHaveBeenCalledWith(
				userId,
				"expense-uuid-1"
			)
		})
	})

	describe("create", () => {
		it("should delegate to service.create", async () => {
			const dto = {
				type: ExpenseType.ONE_TIME,
				budgetPeriodId: "period-uuid-1",
				categoryId: "category-uuid-1",
				paymentTypeId: "payment-type-uuid-1",
				description: "Groceries",
				amount: 150
			}
			vi.mocked(mockService.create).mockResolvedValue(mockExpense)
			const result = await controller.create(userId, dto)
			expect(result).toEqual(mockExpense)
			expect(mockService.create).toHaveBeenCalledWith(userId, dto)
		})
	})

	describe("update", () => {
		it("should delegate to service.update", async () => {
			const dto = { description: "Updated groceries" }
			vi.mocked(mockService.update).mockResolvedValue({
				...mockExpense,
				...dto
			})
			const result = await controller.update(userId, "expense-uuid-1", dto)
			expect(result.description).toBe("Updated groceries")
			expect(mockService.update).toHaveBeenCalledWith(
				userId,
				"expense-uuid-1",
				dto
			)
		})
	})

	describe("delete", () => {
		it("should delegate to service.delete", async () => {
			vi.mocked(mockService.delete).mockResolvedValue(undefined)
			await controller.delete(userId, "expense-uuid-1")
			expect(mockService.delete).toHaveBeenCalledWith(userId, "expense-uuid-1")
		})
	})
})
