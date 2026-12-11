import { Injectable } from "@nestjs/common"
import type { InstallmentGroup } from "@/domains/installment-group/entities/installment-group.entity"
import {
	InstallmentGroupRepository,
	type UpdateInstallmentGroupData
} from "@/domains/installment-group/repositories/installment-group.repository"
import { DatabaseService } from "@/infra/database/database.service"

type PrismaInstallmentGroupRow = {
	id: string
	userId: string
	description: string
	amountPerInstallment: { toNumber(): number }
	totalInstallments: number
	paymentIntervalDays: number
	firstPurchasedAt: Date
	createdAt: Date
	updatedAt: Date
	deletedAt: Date | null
}

@Injectable()
export class PrismaInstallmentGroupRepository extends InstallmentGroupRepository {
	constructor(private readonly db: DatabaseService) {
		super()
	}

	private mapToInstallmentGroup(
		row: PrismaInstallmentGroupRow
	): InstallmentGroup {
		// userId stays server-side: the API never exposes row ownership
		const { userId: _userId, ...group } = row
		return {
			...group,
			amountPerInstallment: row.amountPerInstallment.toNumber()
		}
	}

	async findById(userId: string, id: string): Promise<InstallmentGroup | null> {
		const row = await this.db.installmentGroup.findFirst({
			where: { id, userId, deletedAt: null }
		})
		if (!row) return null
		return this.mapToInstallmentGroup(row)
	}

	async update(
		userId: string,
		id: string,
		data: UpdateInstallmentGroupData,
		currentYear: number,
		currentMonth: number
	): Promise<InstallmentGroup> {
		return this.db.$transaction(async (tx) => {
			await tx.installmentGroup.update({
				where: { id, userId, deletedAt: null },
				data: {
					...(data.amountPerInstallment !== undefined && {
						amountPerInstallment: data.amountPerInstallment
					})
				}
			})

			if (data.amountPerInstallment !== undefined) {
				await tx.expense.updateMany({
					where: {
						userId,
						installmentGroupId: id,
						deletedAt: null,
						budgetPeriod: {
							OR: [
								{ year: { gt: currentYear } },
								{ year: currentYear, month: { gte: currentMonth } }
							]
						}
					},
					data: { amount: data.amountPerInstallment }
				})
			}

			const updated = await tx.installmentGroup.findFirstOrThrow({
				where: { id, userId, deletedAt: null }
			})
			return this.mapToInstallmentGroup(updated)
		})
	}
}
