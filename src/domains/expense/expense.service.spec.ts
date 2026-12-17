import {
	BadRequestException,
	InternalServerErrorException,
	NotFoundException
} from "@nestjs/common"
import { beforeEach, describe, expect, it, vi } from "vitest"
import type { BankService } from "@/domains/bank/bank.service"
import type { BudgetPeriodService } from "@/domains/budget-period/budget-period.service"
import type { CategoryService } from "@/domains/category/category.service"
import type { PaymentTypeService } from "@/domains/payment-type/payment-type.service"
import type { StoreService } from "@/domains/store/store.service"
import { ExpenseType } from "./dtos/create-expense.dto"
import type { Expense } from "./entities/expense.entity"
import { ExpenseService } from "./expense.service"
import type { ExpenseRepository } from "./repositories/expense.repository"

const userId = "user-1"
const otherUserId = "user-2"

const currentPeriod = () => {
	const now = new Date()
	return {
		id: "period-uuid-current",
		year: now.getUTCFullYear(),
		month: now.getUTCMonth() + 1
	}
}

const mockExpense: Expense = {
	id: "expense-uuid-1",
	budgetPeriodId: "period-uuid-current",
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

const mockRepository: ExpenseRepository = {
	findAll: vi.fn(),
	findById: vi.fn(),
	create: vi.fn(),
	createWithRecurringTemplate: vi.fn(),
	createInstallmentExpenses: vi.fn(),
	update: vi.fn(),
	delete: vi.fn()
}

const mockBudgetPeriodService = {
	findById: vi.fn(),
	findByYearAndMonth: vi.fn()
} as unknown as BudgetPeriodService

const mockCategoryService = {
	findById: vi.fn()
} as unknown as CategoryService

const mockPaymentTypeService = {
	findById: vi.fn()
} as unknown as PaymentTypeService

const mockBankService = {
	findById: vi.fn()
} as unknown as BankService

const mockStoreService = {
	findById: vi.fn()
} as unknown as StoreService

const mockPaymentTypeNoStatement = {
	id: "payment-type-uuid-1",
	hasStatement: false
}
const mockPaymentTypeWithStatement = {
	id: "payment-type-uuid-2",
	hasStatement: true
}

describe("ExpenseService", () => {
	let service: ExpenseService

	beforeEach(() => {
		vi.clearAllMocks()
		vi.mocked(mockBankService.findById).mockReset()
		vi.mocked(mockStoreService.findById).mockReset()
		service = new ExpenseService(
			mockRepository,
			mockBudgetPeriodService,
			mockCategoryService,
			mockPaymentTypeService,
			mockBankService,
			mockStoreService
		)
	})

	describe("findAll", () => {
		it("should return paginated expenses", async () => {
			vi.mocked(mockRepository.findAll).mockResolvedValue({
				data: [mockExpense],
				total: 1,
				totalAmount: 25.5
			})
			const result = await service.findAll(userId, {})
			expect(result.data).toEqual([mockExpense])
			expect(result.total).toBe(1)
			expect(result.totalAmount).toBe(25.5)
			expect(result.page).toBe(1)
			expect(result.limit).toBe(20)
		})

		it("should forward userId to repository", async () => {
			vi.mocked(mockRepository.findAll).mockResolvedValue({
				data: [],
				total: 0,
				totalAmount: 0
			})
			await service.findAll(userId, {})
			expect(mockRepository.findAll).toHaveBeenCalledWith(
				userId,
				expect.any(Object)
			)
		})

		it("should forward budgetPeriodId filter to repository", async () => {
			vi.mocked(mockRepository.findAll).mockResolvedValue({
				data: [mockExpense],
				total: 1,
				totalAmount: 25.5
			})
			await service.findAll(userId, { budgetPeriodId: "period-uuid-1" })
			expect(mockRepository.findAll).toHaveBeenCalledWith(
				userId,
				expect.objectContaining({ budgetPeriodId: "period-uuid-1" })
			)
		})

		it("should default sorting to createdAt desc", async () => {
			vi.mocked(mockRepository.findAll).mockResolvedValue({
				data: [],
				total: 0,
				totalAmount: 0
			})
			await service.findAll(userId, {})
			expect(mockRepository.findAll).toHaveBeenCalledWith(
				userId,
				expect.objectContaining({ sortBy: "createdAt", sortOrder: "desc" })
			)
		})

		it("should forward sortBy and sortOrder to repository", async () => {
			vi.mocked(mockRepository.findAll).mockResolvedValue({
				data: [],
				total: 0,
				totalAmount: 0
			})
			await service.findAll(userId, { sortBy: "amount", sortOrder: "asc" })
			expect(mockRepository.findAll).toHaveBeenCalledWith(
				userId,
				expect.objectContaining({ sortBy: "amount", sortOrder: "asc" })
			)
		})

		it.each(["categoryName", "paymentTypeName", "bankName"] as const)(
			"should forward sortBy %s to repository",
			async (sortBy) => {
				vi.mocked(mockRepository.findAll).mockResolvedValue({
					data: [],
					total: 0,
					totalAmount: 0
				})
				await service.findAll(userId, { sortBy, sortOrder: "asc" })
				expect(mockRepository.findAll).toHaveBeenCalledWith(
					userId,
					expect.objectContaining({ sortBy, sortOrder: "asc" })
				)
			}
		)

		it("should throw InternalServerErrorException on unexpected error", async () => {
			vi.mocked(mockRepository.findAll).mockRejectedValue(new Error("DB down"))
			await expect(service.findAll(userId, {})).rejects.toThrow(
				InternalServerErrorException
			)
		})
	})

	describe("findById", () => {
		it("should return the expense when found", async () => {
			vi.mocked(mockRepository.findById).mockResolvedValue(mockExpense)
			const result = await service.findById(userId, "expense-uuid-1")
			expect(result).toEqual(mockExpense)
		})

		it("should forward userId to the repository", async () => {
			vi.mocked(mockRepository.findById).mockResolvedValue(mockExpense)
			await service.findById(userId, "expense-uuid-1")
			expect(mockRepository.findById).toHaveBeenCalledWith(
				userId,
				"expense-uuid-1"
			)
		})

		it("should throw NotFoundException when expense belongs to another user", async () => {
			vi.mocked(mockRepository.findById).mockResolvedValue(null)
			await expect(
				service.findById(otherUserId, "expense-uuid-1")
			).rejects.toThrow(NotFoundException)
		})

		it("should throw NotFoundException when expense not found", async () => {
			vi.mocked(mockRepository.findById).mockResolvedValue(null)
			await expect(service.findById(userId, "missing")).rejects.toThrow(
				NotFoundException
			)
		})

		it("should throw InternalServerErrorException on unexpected error", async () => {
			vi.mocked(mockRepository.findById).mockRejectedValue(new Error("DB down"))
			await expect(service.findById(userId, "expense-uuid-1")).rejects.toThrow(
				InternalServerErrorException
			)
		})
	})

	describe("create — one-time", () => {
		const dto = {
			type: ExpenseType.ONE_TIME,
			budgetPeriodId: "period-uuid-current",
			categoryId: "category-uuid-1",
			paymentTypeId: "payment-type-uuid-1",
			description: "Groceries",
			amount: 150
		}

		it("should create and return a one-time expense", async () => {
			vi.mocked(mockBudgetPeriodService.findById).mockResolvedValue(
				currentPeriod() as never
			)
			vi.mocked(mockCategoryService.findById).mockResolvedValue({} as never)
			vi.mocked(mockPaymentTypeService.findById).mockResolvedValue(
				mockPaymentTypeNoStatement as never
			)
			vi.mocked(mockRepository.create).mockResolvedValue(mockExpense)
			const result = await service.create(userId, dto)
			expect(result).toEqual(mockExpense)
			expect(mockRepository.create).toHaveBeenCalledWith(
				userId,
				expect.objectContaining({ description: "Groceries", amount: 150 })
			)
		})

		it("should throw NotFoundException when budget period not found", async () => {
			vi.mocked(mockBudgetPeriodService.findById).mockRejectedValue(
				new NotFoundException("not found")
			)
			await expect(service.create(userId, dto)).rejects.toThrow(
				NotFoundException
			)
			expect(mockRepository.create).not.toHaveBeenCalled()
		})

		it("should throw NotFoundException when category not found", async () => {
			vi.mocked(mockBudgetPeriodService.findById).mockResolvedValue(
				currentPeriod() as never
			)
			vi.mocked(mockCategoryService.findById).mockRejectedValue(
				new NotFoundException("not found")
			)
			await expect(service.create(userId, dto)).rejects.toThrow(
				NotFoundException
			)
			expect(mockRepository.create).not.toHaveBeenCalled()
		})

		it("should throw NotFoundException when bank not found", async () => {
			vi.mocked(mockBudgetPeriodService.findById).mockResolvedValue(
				currentPeriod() as never
			)
			vi.mocked(mockCategoryService.findById).mockResolvedValue({} as never)
			vi.mocked(mockPaymentTypeService.findById).mockResolvedValue(
				mockPaymentTypeNoStatement as never
			)
			vi.mocked(mockBankService.findById).mockRejectedValue(
				new NotFoundException("not found")
			)
			await expect(
				service.create(userId, { ...dto, bankId: "bank-uuid-1" })
			).rejects.toThrow(NotFoundException)
			expect(mockRepository.create).not.toHaveBeenCalled()
		})

		it("should throw NotFoundException when store not found", async () => {
			vi.mocked(mockBudgetPeriodService.findById).mockResolvedValue(
				currentPeriod() as never
			)
			vi.mocked(mockCategoryService.findById).mockResolvedValue({} as never)
			vi.mocked(mockPaymentTypeService.findById).mockResolvedValue(
				mockPaymentTypeNoStatement as never
			)
			vi.mocked(mockStoreService.findById).mockRejectedValue(
				new NotFoundException("not found")
			)
			await expect(
				service.create(userId, { ...dto, storeId: "store-uuid-1" })
			).rejects.toThrow(NotFoundException)
			expect(mockRepository.create).not.toHaveBeenCalled()
		})

		it("should not look up bank or store when not provided", async () => {
			vi.mocked(mockBudgetPeriodService.findById).mockResolvedValue(
				currentPeriod() as never
			)
			vi.mocked(mockCategoryService.findById).mockResolvedValue({} as never)
			vi.mocked(mockPaymentTypeService.findById).mockResolvedValue(
				mockPaymentTypeNoStatement as never
			)
			vi.mocked(mockRepository.create).mockResolvedValue(mockExpense)
			await service.create(userId, dto)
			expect(mockBankService.findById).not.toHaveBeenCalled()
			expect(mockStoreService.findById).not.toHaveBeenCalled()
		})

		it("should throw BadRequestException when paymentType.hasStatement and no bankId", async () => {
			vi.mocked(mockBudgetPeriodService.findById).mockResolvedValue(
				currentPeriod() as never
			)
			vi.mocked(mockCategoryService.findById).mockResolvedValue({} as never)
			vi.mocked(mockPaymentTypeService.findById).mockResolvedValue(
				mockPaymentTypeWithStatement as never
			)
			await expect(
				service.create(userId, { ...dto, paymentTypeId: "payment-type-uuid-2" })
			).rejects.toThrow(BadRequestException)
			expect(mockRepository.create).not.toHaveBeenCalled()
		})

		it("should succeed when paymentType.hasStatement and bankId is provided", async () => {
			vi.mocked(mockBudgetPeriodService.findById).mockResolvedValue(
				currentPeriod() as never
			)
			vi.mocked(mockCategoryService.findById).mockResolvedValue({} as never)
			vi.mocked(mockPaymentTypeService.findById).mockResolvedValue(
				mockPaymentTypeWithStatement as never
			)
			vi.mocked(mockRepository.create).mockResolvedValue(mockExpense)
			const result = await service.create(userId, {
				...dto,
				paymentTypeId: "payment-type-uuid-2",
				bankId: "bank-uuid-1"
			})
			expect(result).toEqual(mockExpense)
		})

		it("should throw InternalServerErrorException on unexpected error", async () => {
			vi.mocked(mockBudgetPeriodService.findById).mockResolvedValue(
				currentPeriod() as never
			)
			vi.mocked(mockCategoryService.findById).mockResolvedValue({} as never)
			vi.mocked(mockPaymentTypeService.findById).mockResolvedValue(
				mockPaymentTypeNoStatement as never
			)
			vi.mocked(mockRepository.create).mockRejectedValue(new Error("DB down"))
			await expect(service.create(userId, dto)).rejects.toThrow(
				InternalServerErrorException
			)
		})
	})

	describe("create — recurring", () => {
		const dto = {
			type: ExpenseType.RECURRING,
			budgetPeriodId: "period-uuid-current",
			categoryId: "category-uuid-1",
			paymentTypeId: "payment-type-uuid-1",
			description: "Netflix",
			amount: 20
		}

		it("should call createWithRecurringTemplate with correct startedAt", async () => {
			const period = currentPeriod()
			vi.mocked(mockBudgetPeriodService.findById).mockResolvedValue(
				period as never
			)
			vi.mocked(mockCategoryService.findById).mockResolvedValue({} as never)
			vi.mocked(mockPaymentTypeService.findById).mockResolvedValue(
				mockPaymentTypeNoStatement as never
			)
			vi.mocked(mockRepository.createWithRecurringTemplate).mockResolvedValue(
				mockExpense
			)

			await service.create(userId, dto)

			const expectedStartedAt = new Date(
				Date.UTC(period.year, period.month - 1, 1)
			)
			expect(mockRepository.createWithRecurringTemplate).toHaveBeenCalledWith(
				userId,
				expect.objectContaining({ description: "Netflix", amount: 20 }),
				expect.objectContaining({
					startedAt: expectedStartedAt,
					monthsAlreadyPaid: 0
				})
			)
		})

		it("should forward userId to createWithRecurringTemplate", async () => {
			vi.mocked(mockBudgetPeriodService.findById).mockResolvedValue(
				currentPeriod() as never
			)
			vi.mocked(mockCategoryService.findById).mockResolvedValue({} as never)
			vi.mocked(mockPaymentTypeService.findById).mockResolvedValue(
				mockPaymentTypeNoStatement as never
			)
			vi.mocked(mockRepository.createWithRecurringTemplate).mockResolvedValue(
				mockExpense
			)
			await service.create(userId, dto)
			expect(mockRepository.createWithRecurringTemplate).toHaveBeenCalledWith(
				userId,
				expect.any(Object),
				expect.any(Object)
			)
		})

		it("should pass monthsAlreadyPaid to the template and not to the expense", async () => {
			vi.mocked(mockBudgetPeriodService.findById).mockResolvedValue(
				currentPeriod() as never
			)
			vi.mocked(mockCategoryService.findById).mockResolvedValue({} as never)
			vi.mocked(mockPaymentTypeService.findById).mockResolvedValue(
				mockPaymentTypeNoStatement as never
			)
			vi.mocked(mockRepository.createWithRecurringTemplate).mockResolvedValue(
				mockExpense
			)

			await service.create(userId, { ...dto, monthsAlreadyPaid: 10 })

			const [, expenseData, templateData] = vi.mocked(
				mockRepository.createWithRecurringTemplate
			).mock.calls[0]
			expect(templateData.monthsAlreadyPaid).toBe(10)
			expect(expenseData).not.toHaveProperty("monthsAlreadyPaid")
		})
	})

	describe("create — installment", () => {
		const dto = {
			type: ExpenseType.INSTALLMENT,
			budgetPeriodId: "period-uuid-current",
			categoryId: "category-uuid-1",
			paymentTypeId: "payment-type-uuid-1",
			description: "Laptop",
			amountPerInstallment: 200,
			totalInstallments: 3,
			paymentIntervalDays: 30,
			firstPurchasedAt: new Date("2026-04-01")
		}

		it("should create installment expenses for existing periods and return first", async () => {
			vi.mocked(mockBudgetPeriodService.findById).mockResolvedValue(
				currentPeriod() as never
			)
			vi.mocked(mockCategoryService.findById).mockResolvedValue({} as never)
			vi.mocked(mockPaymentTypeService.findById).mockResolvedValue(
				mockPaymentTypeNoStatement as never
			)
			vi.mocked(mockBudgetPeriodService.findByYearAndMonth)
				.mockResolvedValueOnce({ id: "period-1" } as never)
				.mockResolvedValueOnce({ id: "period-2" } as never)
				.mockResolvedValueOnce(null) // third period not yet created

			const firstExpense = { ...mockExpense, installmentNumber: 1 }
			const secondExpense = { ...mockExpense, installmentNumber: 2 }
			vi.mocked(mockRepository.createInstallmentExpenses).mockResolvedValue([
				firstExpense,
				secondExpense
			])

			const result = await service.create(userId, dto)
			expect(result.installmentNumber).toBe(1)
			const call = vi.mocked(mockRepository.createInstallmentExpenses).mock
				.calls[0]
			expect(call[2]).toHaveLength(2)
		})

		it("should fall back to expenses[0] when no installment #1 is returned", async () => {
			vi.mocked(mockBudgetPeriodService.findById).mockResolvedValue(
				currentPeriod() as never
			)
			vi.mocked(mockCategoryService.findById).mockResolvedValue({} as never)
			vi.mocked(mockPaymentTypeService.findById).mockResolvedValue(
				mockPaymentTypeNoStatement as never
			)
			vi.mocked(mockBudgetPeriodService.findByYearAndMonth).mockResolvedValue({
				id: "period-2"
			} as never)
			const secondExpense = { ...mockExpense, installmentNumber: 2 }
			vi.mocked(mockRepository.createInstallmentExpenses).mockResolvedValue([
				secondExpense
			])
			const result = await service.create(userId, dto)
			expect(result.installmentNumber).toBe(2)
		})

		it("should throw BadRequestException when no due dates match existing periods", async () => {
			vi.mocked(mockBudgetPeriodService.findById).mockResolvedValue(
				currentPeriod() as never
			)
			vi.mocked(mockCategoryService.findById).mockResolvedValue({} as never)
			vi.mocked(mockPaymentTypeService.findById).mockResolvedValue(
				mockPaymentTypeNoStatement as never
			)
			vi.mocked(mockBudgetPeriodService.findByYearAndMonth).mockResolvedValue(
				null
			)
			await expect(service.create(userId, dto)).rejects.toThrow(
				BadRequestException
			)
			expect(mockRepository.createInstallmentExpenses).not.toHaveBeenCalled()
		})

		it("should pass purchasedAt only on first installment", async () => {
			vi.mocked(mockBudgetPeriodService.findById).mockResolvedValue(
				currentPeriod() as never
			)
			vi.mocked(mockCategoryService.findById).mockResolvedValue({} as never)
			vi.mocked(mockPaymentTypeService.findById).mockResolvedValue(
				mockPaymentTypeNoStatement as never
			)
			vi.mocked(mockBudgetPeriodService.findByYearAndMonth)
				.mockResolvedValueOnce({ id: "period-1" } as never)
				.mockResolvedValueOnce({ id: "period-2" } as never)
				.mockResolvedValueOnce({ id: "period-3" } as never)

			vi.mocked(mockRepository.createInstallmentExpenses).mockResolvedValue([
				{ ...mockExpense, installmentNumber: 1 }
			])

			await service.create(userId, dto)
			const expenseRows = vi.mocked(mockRepository.createInstallmentExpenses)
				.mock.calls[0][2]
			expect(expenseRows[0].purchasedAt).not.toBeNull()
			expect(expenseRows[1].purchasedAt).toBeNull()
			expect(expenseRows[2].purchasedAt).toBeNull()
		})
	})

	describe("update", () => {
		it("should throw NotFoundException when expense belongs to another user", async () => {
			vi.mocked(mockRepository.findById).mockResolvedValue(null)
			await expect(
				service.update(otherUserId, "expense-uuid-1", { description: "x" })
			).rejects.toThrow(NotFoundException)
			expect(mockRepository.findById).toHaveBeenCalledWith(
				otherUserId,
				"expense-uuid-1"
			)
			expect(mockRepository.update).not.toHaveBeenCalled()
		})

		it("should update expense when period is current", async () => {
			const dto = { description: "Updated groceries" }
			vi.mocked(mockRepository.findById).mockResolvedValue(mockExpense)
			vi.mocked(mockBudgetPeriodService.findById).mockResolvedValue(
				currentPeriod() as never
			)
			vi.mocked(mockRepository.update).mockResolvedValue({
				...mockExpense,
				...dto
			})
			const result = await service.update(userId, "expense-uuid-1", dto)
			expect(result.description).toBe("Updated groceries")
			expect(mockRepository.update).toHaveBeenCalledWith(
				userId,
				"expense-uuid-1",
				dto
			)
		})

		it("should throw NotFoundException when bank not found on update", async () => {
			vi.mocked(mockRepository.findById).mockResolvedValue(mockExpense)
			vi.mocked(mockBankService.findById).mockRejectedValue(
				new NotFoundException("not found")
			)
			await expect(
				service.update(userId, "expense-uuid-1", { bankId: "bank-uuid-1" })
			).rejects.toThrow(NotFoundException)
			expect(mockRepository.update).not.toHaveBeenCalled()
		})

		it("should throw NotFoundException when store not found on update", async () => {
			vi.mocked(mockRepository.findById).mockResolvedValue(mockExpense)
			vi.mocked(mockStoreService.findById).mockRejectedValue(
				new NotFoundException("not found")
			)
			await expect(
				service.update(userId, "expense-uuid-1", { storeId: "store-uuid-1" })
			).rejects.toThrow(NotFoundException)
			expect(mockRepository.update).not.toHaveBeenCalled()
		})

		it("should skip lookup when clearing bankId/storeId with null", async () => {
			vi.mocked(mockRepository.findById).mockResolvedValue(mockExpense)
			vi.mocked(mockRepository.update).mockResolvedValue(mockExpense)
			await service.update(userId, "expense-uuid-1", { storeId: null })
			expect(mockStoreService.findById).not.toHaveBeenCalled()
		})

		it("should update an expense from a past budget period", async () => {
			const pastExpense = { ...mockExpense, budgetPeriodId: "period-uuid-past" }
			vi.mocked(mockRepository.findById).mockResolvedValue(pastExpense)
			vi.mocked(mockRepository.update).mockResolvedValue({
				...pastExpense,
				description: "x"
			})
			const result = await service.update(userId, "expense-uuid-1", {
				description: "x"
			})
			expect(result.description).toBe("x")
			expect(mockRepository.update).toHaveBeenCalledWith(
				userId,
				"expense-uuid-1",
				{
					description: "x"
				}
			)
		})

		it("should throw NotFoundException when expense not found", async () => {
			vi.mocked(mockRepository.findById).mockResolvedValue(null)
			await expect(
				service.update(userId, "missing", { description: "x" })
			).rejects.toThrow(NotFoundException)
		})

		it("should throw NotFoundException when updated categoryId does not exist", async () => {
			vi.mocked(mockRepository.findById).mockResolvedValue(mockExpense)
			vi.mocked(mockBudgetPeriodService.findById).mockResolvedValue(
				currentPeriod() as never
			)
			vi.mocked(mockCategoryService.findById).mockRejectedValue(
				new NotFoundException("Category not found")
			)
			await expect(
				service.update(userId, "expense-uuid-1", { categoryId: "missing-uuid" })
			).rejects.toThrow(NotFoundException)
			expect(mockRepository.update).not.toHaveBeenCalled()
		})

		it("should throw BadRequestException when switching to statement payment type without bankId", async () => {
			vi.mocked(mockRepository.findById).mockResolvedValue(mockExpense) // bankId: null
			vi.mocked(mockBudgetPeriodService.findById).mockResolvedValue(
				currentPeriod() as never
			)
			vi.mocked(mockPaymentTypeService.findById).mockResolvedValue(
				mockPaymentTypeWithStatement as never
			)
			await expect(
				service.update(userId, "expense-uuid-1", {
					paymentTypeId: "payment-type-uuid-2"
				})
			).rejects.toThrow(BadRequestException)
			expect(mockRepository.update).not.toHaveBeenCalled()
		})

		it("should allow switching to statement payment type when expense already has bankId", async () => {
			const expenseWithBank = {
				...mockExpense,
				bank: { id: "bank-uuid-1", name: "Bank" }
			}
			vi.mocked(mockRepository.findById).mockResolvedValue(expenseWithBank)
			vi.mocked(mockBudgetPeriodService.findById).mockResolvedValue(
				currentPeriod() as never
			)
			vi.mocked(mockPaymentTypeService.findById).mockResolvedValue(
				mockPaymentTypeWithStatement as never
			)
			vi.mocked(mockRepository.update).mockResolvedValue(expenseWithBank)
			await expect(
				service.update(userId, "expense-uuid-1", {
					paymentTypeId: "payment-type-uuid-2"
				})
			).resolves.toBeDefined()
			expect(mockRepository.update).toHaveBeenCalled()
		})

		it("should throw BadRequestException when clearing bankId on a statement-backed payment type", async () => {
			const expenseWithBank = {
				...mockExpense,
				paymentTypeId: "payment-type-uuid-2",
				bankId: "bank-uuid-1"
			}
			vi.mocked(mockRepository.findById).mockResolvedValue(expenseWithBank)
			vi.mocked(mockBudgetPeriodService.findById).mockResolvedValue(
				currentPeriod() as never
			)
			vi.mocked(mockPaymentTypeService.findById).mockResolvedValue(
				mockPaymentTypeWithStatement as never
			)
			await expect(
				service.update(userId, "expense-uuid-1", { bankId: null })
			).rejects.toThrow(BadRequestException)
			expect(mockRepository.update).not.toHaveBeenCalled()
		})

		it("should throw InternalServerErrorException on unexpected error", async () => {
			vi.mocked(mockRepository.findById).mockResolvedValue(mockExpense)
			vi.mocked(mockBudgetPeriodService.findById).mockResolvedValue(
				currentPeriod() as never
			)
			vi.mocked(mockRepository.update).mockRejectedValue(new Error("DB down"))
			await expect(
				service.update(userId, "expense-uuid-1", { description: "x" })
			).rejects.toThrow(InternalServerErrorException)
		})
	})

	describe("delete", () => {
		it("should throw NotFoundException when expense belongs to another user", async () => {
			vi.mocked(mockRepository.findById).mockResolvedValue(null)
			await expect(
				service.delete(otherUserId, "expense-uuid-1")
			).rejects.toThrow(NotFoundException)
			expect(mockRepository.delete).not.toHaveBeenCalled()
		})

		it("should delete an expense", async () => {
			vi.mocked(mockRepository.findById).mockResolvedValue(mockExpense)
			vi.mocked(mockRepository.delete).mockResolvedValue(undefined)
			await service.delete(userId, "expense-uuid-1")
			expect(mockRepository.delete).toHaveBeenCalledWith(
				userId,
				"expense-uuid-1"
			)
		})

		it("should delete an expense from a past budget period", async () => {
			const pastExpense = { ...mockExpense, budgetPeriodId: "period-uuid-past" }
			vi.mocked(mockRepository.findById).mockResolvedValue(pastExpense)
			vi.mocked(mockRepository.delete).mockResolvedValue(undefined)
			await service.delete(userId, "expense-uuid-1")
			expect(mockRepository.delete).toHaveBeenCalledWith(
				userId,
				"expense-uuid-1"
			)
		})

		it("should throw NotFoundException when expense not found", async () => {
			vi.mocked(mockRepository.findById).mockResolvedValue(null)
			await expect(service.delete(userId, "missing")).rejects.toThrow(
				NotFoundException
			)
		})

		it("should throw InternalServerErrorException on unexpected error", async () => {
			vi.mocked(mockRepository.findById).mockResolvedValue(mockExpense)
			vi.mocked(mockBudgetPeriodService.findById).mockResolvedValue(
				currentPeriod() as never
			)
			vi.mocked(mockRepository.delete).mockRejectedValue(new Error("DB down"))
			await expect(service.delete(userId, "expense-uuid-1")).rejects.toThrow(
				InternalServerErrorException
			)
		})
	})
})
