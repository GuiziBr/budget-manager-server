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
import { UserId } from "@/infra/auth/user-id.decorator"
import { ZodValidationPipe } from "@/infra/pipes/zod-validation.pipe"
import {
	type CreateExpenseDTO,
	createExpenseSchema
} from "./dtos/create-expense.dto"
import { expenseParamSchema } from "./dtos/expense-param.dto"
import {
	type ExpenseSortByQueryDTO,
	type ExpenseSortOrderQueryDTO,
	expenseBudgetPeriodIdQuerySchema,
	expenseLimitQuerySchema,
	expensePageQuerySchema,
	expenseSortByQuerySchema,
	expenseSortOrderQuerySchema
} from "./dtos/expense-query.dto"
import {
	type UpdateExpenseDTO,
	updateExpenseSchema
} from "./dtos/update-expense.dto"
import type { Expense } from "./entities/expense.entity"
import { ExpenseService } from "./expense.service"

@Controller("expenses")
export class ExpenseController {
	constructor(private readonly expenseService: ExpenseService) {}

	@Get()
	findAll(
		@UserId() userId: string,
		@Query(
			"budgetPeriodId",
			new ZodValidationPipe(expenseBudgetPeriodIdQuerySchema)
		)
		budgetPeriodId?: string,
		@Query("page", new ZodValidationPipe(expensePageQuerySchema)) page?: number,
		@Query("limit", new ZodValidationPipe(expenseLimitQuerySchema))
		limit?: number,
		@Query("sortBy", new ZodValidationPipe(expenseSortByQuerySchema))
		sortBy?: ExpenseSortByQueryDTO,
		@Query("sortOrder", new ZodValidationPipe(expenseSortOrderQuerySchema))
		sortOrder?: ExpenseSortOrderQueryDTO
	): Promise<{
		data: Expense[]
		total: number
		totalAmount: number
		page: number
		limit: number
	}> {
		return this.expenseService.findAll(userId, {
			budgetPeriodId,
			page,
			limit,
			sortBy,
			sortOrder
		})
	}

	@Get(":id")
	findById(
		@UserId() userId: string,
		@Param("id", new ZodValidationPipe(expenseParamSchema)) id: string
	): Promise<Expense> {
		return this.expenseService.findById(userId, id)
	}

	@Post()
	create(
		@UserId() userId: string,
		@Body(new ZodValidationPipe(createExpenseSchema)) dto: CreateExpenseDTO
	): Promise<Expense> {
		return this.expenseService.create(userId, dto)
	}

	@Patch(":id")
	update(
		@UserId() userId: string,
		@Param("id", new ZodValidationPipe(expenseParamSchema)) id: string,
		@Body(new ZodValidationPipe(updateExpenseSchema)) dto: UpdateExpenseDTO
	): Promise<Expense> {
		return this.expenseService.update(userId, id, dto)
	}

	@Delete(":id")
	@HttpCode(HttpStatus.NO_CONTENT)
	delete(
		@UserId() userId: string,
		@Param("id", new ZodValidationPipe(expenseParamSchema)) id: string
	): Promise<void> {
		return this.expenseService.delete(userId, id)
	}
}
