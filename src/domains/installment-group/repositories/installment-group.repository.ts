import type { InstallmentGroup } from "../entities/installment-group.entity"

export type UpdateInstallmentGroupData = {
	amountPerInstallment?: number
}

export abstract class InstallmentGroupRepository {
	abstract findById(
		userId: string,
		id: string
	): Promise<InstallmentGroup | null>
	abstract update(
		userId: string,
		id: string,
		data: UpdateInstallmentGroupData,
		currentYear: number,
		currentMonth: number
	): Promise<InstallmentGroup>
}
