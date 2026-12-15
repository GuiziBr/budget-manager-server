import type { CreateBudgetEnvelopeDTO } from "../dtos/create-budget-envelope.dto"
import type { UpdateBudgetEnvelopeDTO } from "../dtos/update-budget-envelope.dto"
import type { BudgetEnvelope } from "../entities/budget-envelope.entity"

export abstract class BudgetEnvelopeRepository {
	abstract findAll(
		userId: string,
		budgetPeriodId?: string
	): Promise<BudgetEnvelope[]>
	abstract findById(userId: string, id: string): Promise<BudgetEnvelope | null>
	abstract create(
		userId: string,
		data: CreateBudgetEnvelopeDTO
	): Promise<BudgetEnvelope>
	abstract update(
		userId: string,
		id: string,
		data: UpdateBudgetEnvelopeDTO
	): Promise<BudgetEnvelope>
	abstract delete(userId: string, id: string): Promise<void>
}
