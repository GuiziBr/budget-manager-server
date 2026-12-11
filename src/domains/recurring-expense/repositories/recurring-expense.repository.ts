import type { CreateRecurringExpenseDTO } from "../dtos/create-recurring-expense.dto"
import type { UpdateRecurringExpenseDTO } from "../dtos/update-recurring-expense.dto"
import type { RecurringExpense } from "../entities/recurring-expense.entity"

export abstract class RecurringExpenseRepository {
	abstract findAll(userId: string): Promise<RecurringExpense[]>
	abstract findById(
		userId: string,
		id: string
	): Promise<RecurringExpense | null>
	abstract findActiveForPeriod(
		userId: string,
		year: number,
		month: number
	): Promise<RecurringExpense[]>
	abstract create(
		userId: string,
		data: CreateRecurringExpenseDTO
	): Promise<RecurringExpense>
	abstract update(
		userId: string,
		id: string,
		data: UpdateRecurringExpenseDTO
	): Promise<RecurringExpense>
	abstract delete(userId: string, id: string): Promise<void>
}
