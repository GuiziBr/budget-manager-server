import {
	BadRequestException,
	HttpException,
	Injectable,
	InternalServerErrorException,
	Logger,
	NotFoundException
} from "@nestjs/common"
import { BankService } from "@/domains/bank/bank.service"
import { BudgetPeriodService } from "@/domains/budget-period/budget-period.service"
import { CategoryService } from "@/domains/category/category.service"
import { PaymentTypeService } from "@/domains/payment-type/payment-type.service"
import { StoreService } from "@/domains/store/store.service"
import { type CreateExpenseDTO, ExpenseType } from "./dtos/create-expense.dto"
import type { UpdateExpenseDTO } from "./dtos/update-expense.dto"
import type { Expense } from "./entities/expense.entity"
import {
	type ExpenseFilters,
	ExpenseRepository
} from "./repositories/expense.repository"

@Injectable()
export class ExpenseService {
	private readonly logger = new Logger(ExpenseService.name)

	constructor(
		private readonly expenseRepository: ExpenseRepository,
		private readonly budgetPeriodService: BudgetPeriodService,
		private readonly categoryService: CategoryService,
		private readonly paymentTypeService: PaymentTypeService,
		private readonly bankService: BankService,
		private readonly storeService: StoreService
	) {}

	async findAll(
		userId: string,
		filters: ExpenseFilters
	): Promise<{
		data: Expense[]
		total: number
		totalAmount: number
		page: number
		limit: number
	}> {
		this.logger.debug("Fetching all expenses")
		try {
			const {
				budgetPeriodId,
				page = 1,
				limit = 20,
				sortBy = "createdAt",
				sortOrder = "desc"
			} = filters
			const { data, total, totalAmount } = await this.expenseRepository.findAll(
				userId,
				{
					budgetPeriodId,
					page,
					limit,
					sortBy,
					sortOrder
				}
			)
			return { data, total, totalAmount, page, limit }
		} catch (error) {
			this.logger.error("Failed to fetch expenses", error)
			throw new InternalServerErrorException()
		}
	}

	async findById(userId: string, id: string): Promise<Expense> {
		this.logger.debug(`Fetching expense with id: ${id}`)
		try {
			const expense = await this.expenseRepository.findById(userId, id)
			if (!expense) {
				throw new NotFoundException(`Expense with id ${id} not found`)
			}
			return expense
		} catch (error) {
			if (error instanceof HttpException) throw error
			this.logger.error(`Failed to fetch expense with id: ${id}`, error)
			throw new InternalServerErrorException()
		}
	}

	async create(userId: string, dto: CreateExpenseDTO): Promise<Expense> {
		try {
			const period = await this.budgetPeriodService.findById(
				userId,
				dto.budgetPeriodId
			)
			await this.categoryService.findById(dto.categoryId)
			const paymentType = await this.paymentTypeService.findById(
				dto.paymentTypeId
			)
			if (dto.bankId) await this.bankService.findById(dto.bankId)
			if (dto.storeId) await this.storeService.findById(dto.storeId)

			if (paymentType.hasStatement && !dto.bankId) {
				throw new BadRequestException(
					"bankId is required for this payment type"
				)
			}

			if (dto.type === ExpenseType.ONE_TIME) {
				const { type: _, ...data } = dto
				const expense = await this.expenseRepository.create(userId, data)
				this.logger.log(`Created ${dto.type} expense ${expense.id}`)
				return expense
			}

			if (dto.type === ExpenseType.RECURRING) {
				const { type: _, monthsAlreadyPaid, ...fields } = dto
				const startedAt = new Date(Date.UTC(period.year, period.month - 1, 1))
				const expense =
					await this.expenseRepository.createWithRecurringTemplate(
						userId,
						fields,
						{
							categoryId: fields.categoryId,
							paymentTypeId: fields.paymentTypeId,
							bankId: fields.bankId ?? null,
							storeId: fields.storeId ?? null,
							description: fields.description,
							amount: fields.amount,
							startedAt,
							monthsAlreadyPaid: monthsAlreadyPaid ?? 0
						}
					)
				this.logger.log(`Created ${dto.type} expense ${expense.id}`)
				return expense
			}

			// installment
			const {
				type: _,
				budgetPeriodId: _pid,
				categoryId,
				paymentTypeId,
				bankId,
				storeId,
				description,
				amountPerInstallment,
				totalInstallments,
				paymentIntervalDays,
				firstPurchasedAt
			} = dto
			const baseDate = new Date(firstPurchasedAt)

			const expenseRows = []
			for (let i = 1; i <= totalInstallments; i++) {
				const dueDate = new Date(baseDate)
				dueDate.setUTCDate(dueDate.getUTCDate() + (i - 1) * paymentIntervalDays)

				const duePeriod = await this.budgetPeriodService.findByYearAndMonth(
					userId,
					dueDate.getUTCFullYear(),
					dueDate.getUTCMonth() + 1
				)
				if (!duePeriod) continue

				expenseRows.push({
					budgetPeriodId: duePeriod.id,
					categoryId,
					paymentTypeId,
					bankId: bankId ?? null,
					storeId: storeId ?? null,
					description,
					amount: amountPerInstallment,
					installmentNumber: i,
					dueAt: dueDate,
					purchasedAt: i === 1 ? baseDate : null
				})
			}

			if (expenseRows.length === 0) {
				throw new BadRequestException(
					"No matching budget periods found for any installment due date"
				)
			}

			const expenses = await this.expenseRepository.createInstallmentExpenses(
				userId,
				{
					description,
					amountPerInstallment,
					totalInstallments,
					paymentIntervalDays,
					firstPurchasedAt: baseDate
				},
				expenseRows
			)

			const first = expenses.find((e) => e.installmentNumber === 1)
			const expense = first ?? expenses[0]
			this.logger.log(`Created ${dto.type} expense ${expense.id}`)
			return expense
		} catch (error) {
			if (error instanceof HttpException) throw error
			this.logger.error("Failed to create expense", error)
			throw new InternalServerErrorException()
		}
	}

	async update(
		userId: string,
		id: string,
		dto: UpdateExpenseDTO
	): Promise<Expense> {
		try {
			const expense = await this.findById(userId, id)

			if (dto.categoryId) {
				await this.categoryService.findById(dto.categoryId)
			}
			if (dto.bankId) await this.bankService.findById(dto.bankId)
			if (dto.storeId) await this.storeService.findById(dto.storeId)

			const paymentTypeChanged = dto.paymentTypeId !== undefined
			const bankIdCleared = dto.bankId === null

			if (paymentTypeChanged || bankIdCleared) {
				const paymentType = paymentTypeChanged
					? await this.paymentTypeService.findById(dto.paymentTypeId as string)
					: await this.paymentTypeService.findById(expense.paymentType.id)
				const resolvedBankId =
					dto.bankId !== undefined ? dto.bankId : (expense.bank?.id ?? null)
				if (paymentType.hasStatement && !resolvedBankId) {
					throw new BadRequestException(
						"bankId is required for this payment type"
					)
				}
			}

			const updated = await this.expenseRepository.update(userId, id, dto)
			this.logger.log(`Updated expense ${id}`)
			return updated
		} catch (error) {
			if (error instanceof HttpException) throw error
			this.logger.error(`Failed to update expense with id: ${id}`, error)
			throw new InternalServerErrorException()
		}
	}

	async delete(userId: string, id: string): Promise<void> {
		try {
			await this.findById(userId, id)
			await this.expenseRepository.delete(userId, id)
			this.logger.log(`Deleted expense ${id}`)
		} catch (error) {
			if (error instanceof HttpException) throw error
			this.logger.error(`Failed to delete expense with id: ${id}`, error)
			throw new InternalServerErrorException()
		}
	}
}
