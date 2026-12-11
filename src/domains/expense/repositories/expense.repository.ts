import type {
	ExpenseSortByQueryDTO,
	ExpenseSortOrderQueryDTO
} from "../dtos/expense-query.dto"
import type { Expense } from "../entities/expense.entity"

export type ExpenseFilters = {
	budgetPeriodId?: string
	page?: number
	limit?: number
	sortBy?: NonNullable<ExpenseSortByQueryDTO>
	sortOrder?: NonNullable<ExpenseSortOrderQueryDTO>
}

export type CreateExpenseData = {
	budgetPeriodId: string
	categoryId: string
	paymentTypeId: string
	bankId?: string | null
	storeId?: string | null
	description: string
	amount: number
	purchasedAt?: Date | null
	dueAt?: Date | null
	paidAt?: Date | null
}

export type CreateRecurringTemplateData = {
	categoryId: string
	paymentTypeId: string
	bankId?: string | null
	storeId?: string | null
	description: string
	amount: number
	startedAt: Date
	monthsAlreadyPaid: number
}

export type CreateInstallmentGroupData = {
	description: string
	amountPerInstallment: number
	totalInstallments: number
	paymentIntervalDays: number
	firstPurchasedAt: Date
}

export type CreateInstallmentExpenseData = {
	budgetPeriodId: string
	categoryId: string
	paymentTypeId: string
	bankId?: string | null
	storeId?: string | null
	description: string
	amount: number
	installmentNumber: number
	dueAt: Date
	purchasedAt?: Date | null
}

export type UpdateExpenseData = {
	description?: string
	amount?: number
	categoryId?: string
	paymentTypeId?: string
	bankId?: string | null
	storeId?: string | null
	purchasedAt?: Date | null
	dueAt?: Date | null
	paidAt?: Date | null
}

export abstract class ExpenseRepository {
	abstract findAll(
		userId: string,
		filters: ExpenseFilters
	): Promise<{ data: Expense[]; total: number; totalAmount: number }>
	abstract findById(userId: string, id: string): Promise<Expense | null>
	abstract create(userId: string, data: CreateExpenseData): Promise<Expense>
	abstract createWithRecurringTemplate(
		userId: string,
		expenseData: CreateExpenseData,
		recurringData: CreateRecurringTemplateData
	): Promise<Expense>
	abstract createInstallmentExpenses(
		userId: string,
		groupData: CreateInstallmentGroupData,
		expenses: CreateInstallmentExpenseData[]
	): Promise<Expense[]>
	abstract update(
		userId: string,
		id: string,
		data: UpdateExpenseData
	): Promise<Expense>
	abstract delete(userId: string, id: string): Promise<void>
}
