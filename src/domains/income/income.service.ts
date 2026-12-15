import {
	HttpException,
	Injectable,
	InternalServerErrorException,
	Logger,
	NotFoundException
} from "@nestjs/common"
import { BudgetPeriodService } from "@/domains/budget-period/budget-period.service"
import type { CreateIncomeDTO } from "./dtos/create-income.dto"
import type { UpdateIncomeDTO } from "./dtos/update-income.dto"
import type { Income } from "./entities/income.entity"
import { IncomeRepository } from "./repositories/income.repository"

@Injectable()
export class IncomeService {
	private readonly logger = new Logger(IncomeService.name)

	constructor(
		private readonly incomeRepository: IncomeRepository,
		private readonly budgetPeriodService: BudgetPeriodService
	) {}

	async findAll(userId: string, budgetPeriodId?: string): Promise<Income[]> {
		this.logger.debug("Fetching all incomes")
		try {
			return await this.incomeRepository.findAll(userId, budgetPeriodId)
		} catch (error) {
			this.logger.error("Failed to fetch incomes", error)
			throw new InternalServerErrorException()
		}
	}

	async findById(userId: string, id: string): Promise<Income> {
		this.logger.debug(`Fetching income with id: ${id}`)
		try {
			const income = await this.incomeRepository.findById(userId, id)
			if (!income) {
				throw new NotFoundException(`Income with id ${id} not found`)
			}
			return income
		} catch (error) {
			if (error instanceof HttpException) throw error
			this.logger.error(`Failed to fetch income with id: ${id}`, error)
			throw new InternalServerErrorException()
		}
	}

	async create(userId: string, dto: CreateIncomeDTO): Promise<Income> {
		try {
			await this.budgetPeriodService.findById(userId, dto.budgetPeriodId)
			const income = await this.incomeRepository.create(userId, dto)
			this.logger.log(`Created income ${income.id}`)
			return income
		} catch (error) {
			if (error instanceof HttpException) throw error
			this.logger.error("Failed to create income", error)
			throw new InternalServerErrorException()
		}
	}

	async update(
		userId: string,
		id: string,
		dto: UpdateIncomeDTO
	): Promise<Income> {
		try {
			await this.findById(userId, id)
			const updated = await this.incomeRepository.update(userId, id, dto)
			this.logger.log(`Updated income ${id}`)
			return updated
		} catch (error) {
			if (error instanceof HttpException) throw error
			this.logger.error(`Failed to update income with id: ${id}`, error)
			throw new InternalServerErrorException()
		}
	}

	async delete(userId: string, id: string): Promise<void> {
		try {
			await this.findById(userId, id)
			await this.incomeRepository.delete(userId, id)
			this.logger.log(`Deleted income ${id}`)
		} catch (error) {
			if (error instanceof HttpException) throw error
			this.logger.error(`Failed to delete income with id: ${id}`, error)
			throw new InternalServerErrorException()
		}
	}
}
