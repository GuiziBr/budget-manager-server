import {
	Body,
	Controller,
	Delete,
	Get,
	HttpCode,
	HttpStatus,
	Param,
	Post
} from "@nestjs/common"
import { UserId } from "@/infra/auth/user-id.decorator"
import { ZodValidationPipe } from "@/infra/pipes/zod-validation.pipe"
import { BudgetPeriodService } from "./budget-period.service"
import { budgetPeriodParamSchema } from "./dtos/budget-period-param.dto"
import {
	type CreateBudgetPeriodDTO,
	createBudgetPeriodSchema
} from "./dtos/create-budget-period.dto"
import type { BudgetPeriod } from "./entities/budget-period.entity"

@Controller("budget-periods")
export class BudgetPeriodController {
	constructor(private readonly budgetPeriodService: BudgetPeriodService) {}

	@Get()
	findAll(@UserId() userId: string): Promise<BudgetPeriod[]> {
		return this.budgetPeriodService.findAll(userId)
	}

	@Get(":id")
	findById(
		@UserId() userId: string,
		@Param("id", new ZodValidationPipe(budgetPeriodParamSchema)) id: string
	): Promise<BudgetPeriod> {
		return this.budgetPeriodService.findById(userId, id)
	}

	@Post()
	create(
		@UserId() userId: string,
		@Body(new ZodValidationPipe(createBudgetPeriodSchema))
		dto: CreateBudgetPeriodDTO
	): Promise<BudgetPeriod> {
		return this.budgetPeriodService.create(userId, dto)
	}

	@Delete(":id")
	@HttpCode(HttpStatus.NO_CONTENT)
	delete(
		@UserId() userId: string,
		@Param("id", new ZodValidationPipe(budgetPeriodParamSchema)) id: string
	): Promise<void> {
		return this.budgetPeriodService.delete(userId, id)
	}
}
