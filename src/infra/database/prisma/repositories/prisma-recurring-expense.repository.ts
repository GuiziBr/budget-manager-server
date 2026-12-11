import { Injectable, NotFoundException } from "@nestjs/common"
import type { RecurringExpense as PrismaRecurringExpense } from "@prisma/client"
import type { CreateRecurringExpenseDTO } from "@/domains/recurring-expense/dtos/create-recurring-expense.dto"
import type { UpdateRecurringExpenseDTO } from "@/domains/recurring-expense/dtos/update-recurring-expense.dto"
import type { RecurringExpense } from "@/domains/recurring-expense/entities/recurring-expense.entity"
import { RecurringExpenseRepository } from "@/domains/recurring-expense/repositories/recurring-expense.repository"
import { DatabaseService } from "@/infra/database/database.service"
import { lockLookupsForShare } from "@/infra/database/prisma/helpers/lock-lookup"

@Injectable()
export class PrismaRecurringExpenseRepository extends RecurringExpenseRepository {
	constructor(private readonly db: DatabaseService) {
		super()
	}

	private mapToRecurringExpense(
		record: PrismaRecurringExpense
	): RecurringExpense {
		// userId stays server-side: the API never exposes row ownership
		const { userId: _userId, ...recurringExpense } = record
		return { ...recurringExpense, amount: record.amount.toNumber() }
	}

	async findAll(userId: string): Promise<RecurringExpense[]> {
		const records = await this.db.recurringExpense.findMany({
			where: { userId, deletedAt: null }
		})
		return records.map((r) => this.mapToRecurringExpense(r))
	}

	async findById(userId: string, id: string): Promise<RecurringExpense | null> {
		const record = await this.db.recurringExpense.findFirst({
			where: { id, userId, deletedAt: null }
		})
		if (!record) return null
		return this.mapToRecurringExpense(record)
	}

	async findActiveForPeriod(
		userId: string,
		year: number,
		month: number
	): Promise<RecurringExpense[]> {
		// first day of the target month in UTC
		const periodStart = new Date(Date.UTC(year, month - 1, 1))
		const records = await this.db.recurringExpense.findMany({
			where: {
				userId,
				deletedAt: null,
				startedAt: { lte: periodStart },
				OR: [{ cancelledAt: null }, { cancelledAt: { gte: periodStart } }]
			}
		})
		return records.map((r) => this.mapToRecurringExpense(r))
	}

	async create(
		userId: string,
		data: CreateRecurringExpenseDTO
	): Promise<RecurringExpense> {
		return this.db.$transaction(async (tx) => {
			await lockLookupsForShare(tx, data)
			const record = await tx.recurringExpense.create({
				data: { ...data, userId }
			})
			return this.mapToRecurringExpense(record)
		})
	}

	async update(
		userId: string,
		id: string,
		data: UpdateRecurringExpenseDTO
	): Promise<RecurringExpense> {
		if (data.cancelledAt === null) return this.reactivate(userId, id, data)
		const record = await this.db.recurringExpense.update({
			where: { id, userId, deletedAt: null },
			data
		})
		return this.mapToRecurringExpense(record)
	}

	// A cancelled template is not an active reference, so its lookups may have
	// been soft-deleted meanwhile. Lock them (FOR SHARE) in the same
	// transaction as the update so reactivation cannot revive a template that
	// points at a deleted lookup.
	private async reactivate(
		userId: string,
		id: string,
		data: UpdateRecurringExpenseDTO
	): Promise<RecurringExpense> {
		return this.db.$transaction(async (tx) => {
			const existing = await tx.recurringExpense.findFirst({
				where: { id, userId, deletedAt: null }
			})
			if (!existing) {
				throw new NotFoundException(`Recurring expense with id ${id} not found`)
			}
			await lockLookupsForShare(tx, existing)
			const record = await tx.recurringExpense.update({
				where: { id, userId, deletedAt: null },
				data
			})
			return this.mapToRecurringExpense(record)
		})
	}

	async delete(userId: string, id: string): Promise<void> {
		const now = new Date()
		await this.db.recurringExpense.update({
			where: { id, userId, deletedAt: null },
			data: { deletedAt: now, cancelledAt: now }
		})
	}
}
