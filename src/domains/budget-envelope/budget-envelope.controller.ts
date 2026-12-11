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
import { BudgetEnvelopeService } from "./budget-envelope.service"
import { budgetEnvelopeParamSchema } from "./dtos/budget-envelope-param.dto"
import {
	type CreateBudgetEnvelopeDTO,
	createBudgetEnvelopeSchema
} from "./dtos/create-budget-envelope.dto"
import {
	type UpdateBudgetEnvelopeDTO,
	updateBudgetEnvelopeSchema
} from "./dtos/update-budget-envelope.dto"
import type {
	BudgetEnvelope,
	BudgetEnvelopeWithSpend
} from "./entities/budget-envelope.entity"

const budgetPeriodIdQuerySchema = z.uuid().optional()

@Controller("budget-envelopes")
export class BudgetEnvelopeController {
	constructor(private readonly budgetEnvelopeService: BudgetEnvelopeService) {}

	@Get()
	findAll(
		@UserId() userId: string,
		@Query("budgetPeriodId", new ZodValidationPipe(budgetPeriodIdQuerySchema))
		budgetPeriodId?: string
	): Promise<BudgetEnvelopeWithSpend[]> {
		return this.budgetEnvelopeService.findAll(userId, budgetPeriodId)
	}

	@Get(":id")
	findById(
		@UserId() userId: string,
		@Param("id", new ZodValidationPipe(budgetEnvelopeParamSchema)) id: string
	): Promise<BudgetEnvelopeWithSpend> {
		return this.budgetEnvelopeService.findById(userId, id)
	}

	@Post()
	create(
		@UserId() userId: string,
		@Body(new ZodValidationPipe(createBudgetEnvelopeSchema))
		dto: CreateBudgetEnvelopeDTO
	): Promise<BudgetEnvelopeWithSpend> {
		return this.budgetEnvelopeService.create(userId, dto)
	}

	@Patch(":id")
	update(
		@UserId() userId: string,
		@Param("id", new ZodValidationPipe(budgetEnvelopeParamSchema)) id: string,
		@Body(new ZodValidationPipe(updateBudgetEnvelopeSchema))
		dto: UpdateBudgetEnvelopeDTO
	): Promise<BudgetEnvelope> {
		return this.budgetEnvelopeService.update(userId, id, dto)
	}

	@Delete(":id")
	@HttpCode(HttpStatus.NO_CONTENT)
	delete(
		@UserId() userId: string,
		@Param("id", new ZodValidationPipe(budgetEnvelopeParamSchema)) id: string
	): Promise<void> {
		return this.budgetEnvelopeService.delete(userId, id)
	}
}
