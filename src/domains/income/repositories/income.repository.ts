import type { CreateIncomeDTO } from "../dtos/create-income.dto"
import type { UpdateIncomeDTO } from "../dtos/update-income.dto"
import type { Income } from "../entities/income.entity"

export abstract class IncomeRepository {
	abstract findAll(userId: string, budgetPeriodId?: string): Promise<Income[]>
	abstract findById(userId: string, id: string): Promise<Income | null>
	abstract create(userId: string, data: CreateIncomeDTO): Promise<Income>
	abstract update(
		userId: string,
		id: string,
		data: UpdateIncomeDTO
	): Promise<Income>
	abstract delete(userId: string, id: string): Promise<void>
}
