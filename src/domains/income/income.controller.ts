import {
	Body,
	Controller,
	Delete,
	Get,
	HttpCode,
	HttpStatus,
	Param,
	Patch,
	Post,
	Query
} from "@nestjs/common"
import { z } from "zod"
import { UserId } from "@/infra/auth/user-id.decorator"
import { ZodValidationPipe } from "@/infra/pipes/zod-validation.pipe"
import {
	type CreateIncomeDTO,
	createIncomeSchema
} from "./dtos/create-income.dto"
import { incomeParamSchema } from "./dtos/income-param.dto"
import {
	type UpdateIncomeDTO,
	updateIncomeSchema
} from "./dtos/update-income.dto"
import type { Income } from "./entities/income.entity"
import { IncomeService } from "./income.service"

const budgetPeriodIdQuerySchema = z.uuid().optional()

@Controller("incomes")
export class IncomeController {
	constructor(private readonly incomeService: IncomeService) {}

	@Get()
	findAll(
		@UserId() userId: string,
		@Query("budgetPeriodId", new ZodValidationPipe(budgetPeriodIdQuerySchema))
		budgetPeriodId?: string
	): Promise<Income[]> {
		return this.incomeService.findAll(userId, budgetPeriodId)
	}

	@Get(":id")
	findById(
		@UserId() userId: string,
		@Param("id", new ZodValidationPipe(incomeParamSchema)) id: string
	): Promise<Income> {
		return this.incomeService.findById(userId, id)
	}

	@Post()
	create(
		@UserId() userId: string,
		@Body(new ZodValidationPipe(createIncomeSchema)) dto: CreateIncomeDTO
	): Promise<Income> {
		return this.incomeService.create(userId, dto)
	}

	@Patch(":id")
	update(
		@UserId() userId: string,
		@Param("id", new ZodValidationPipe(incomeParamSchema)) id: string,
		@Body(new ZodValidationPipe(updateIncomeSchema)) dto: UpdateIncomeDTO
	): Promise<Income> {
		return this.incomeService.update(userId, id, dto)
	}

	@Delete(":id")
	@HttpCode(HttpStatus.NO_CONTENT)
	delete(
		@UserId() userId: string,
		@Param("id", new ZodValidationPipe(incomeParamSchema)) id: string
	): Promise<void> {
		return this.incomeService.delete(userId, id)
	}
}
