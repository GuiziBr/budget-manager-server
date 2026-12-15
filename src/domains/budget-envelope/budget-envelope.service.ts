import {
	BadRequestException,
	HttpException,
	Injectable,
	InternalServerErrorException,
	Logger,
	NotFoundException,
	UnprocessableEntityException
} from "@nestjs/common"
import { BudgetPeriodService } from "@/domains/budget-period/budget-period.service"
import type { BudgetPeriod } from "@/domains/budget-period/entities/budget-period.entity"
import { CategoryService } from "@/domains/category/category.service"
import type { CreateBudgetEnvelopeDTO } from "./dtos/create-budget-envelope.dto"
import type { UpdateBudgetEnvelopeDTO } from "./dtos/update-budget-envelope.dto"
import type {
	BudgetEnvelope,
	BudgetEnvelopeWithSpend
} from "./entities/budget-envelope.entity"
import { BudgetEnvelopeRepository } from "./repositories/budget-envelope.repository"
import { EnvelopeSpendRepository } from "./repositories/envelope-spend.repository"
import { EnvelopeSpendUserRepository } from "./repositories/envelope-spend-user.repository"

// Spend of past periods is final and cached forever; current and future
// periods can still change, so they are re-fetched after this window.
const OPEN_PERIOD_SPEND_TTL_MS = 60_000

interface CachedSpend {
	amounts: Map<string, number>
	fetchedAt: Date
}

@Injectable()
export class BudgetEnvelopeService {
	private readonly logger = new Logger(BudgetEnvelopeService.name)
	private readonly spendCache = new Map<string, CachedSpend>()

	constructor(
		private readonly budgetEnvelopeRepository: BudgetEnvelopeRepository,
		private readonly budgetPeriodService: BudgetPeriodService,
		private readonly categoryService: CategoryService,
		private readonly envelopeSpendRepository: EnvelopeSpendRepository,
		private readonly envelopeSpendUserRepository: EnvelopeSpendUserRepository
	) {}

	async findAll(
		userId: string,
		budgetPeriodId?: string
	): Promise<BudgetEnvelopeWithSpend[]> {
		this.logger.debug("Fetching all budget envelopes")
		try {
			const envelopes = await this.budgetEnvelopeRepository.findAll(
				userId,
				budgetPeriodId
			)
			return await this.withSpend(userId, envelopes)
		} catch (error) {
			this.logger.error("Failed to fetch budget envelopes", error)
			throw new InternalServerErrorException()
		}
	}

	async findById(userId: string, id: string): Promise<BudgetEnvelopeWithSpend> {
		this.logger.debug(`Fetching budget envelope with id: ${id}`)
		try {
			const envelope = await this.getOrFail(userId, id)
			const [withSpend] = await this.withSpend(userId, [envelope])
			return withSpend
		} catch (error) {
			if (error instanceof HttpException) throw error
			this.logger.error(`Failed to fetch budget envelope with id: ${id}`, error)
			throw new InternalServerErrorException()
		}
	}

	async create(
		userId: string,
		dto: CreateBudgetEnvelopeDTO
	): Promise<BudgetEnvelopeWithSpend> {
		try {
			const [period, category] = await Promise.all([
				this.budgetPeriodService.findById(userId, dto.budgetPeriodId),
				this.categoryService.findById(dto.categoryId)
			])
			if (this.isPastPeriod(period)) {
				throw new UnprocessableEntityException(
					"Cannot create a budget envelope for a past budget period"
				)
			}
			if (!category.hasBudgetEnvelope) {
				throw new BadRequestException(
					`Category '${category.name}' does not support budget envelopes`
				)
			}
			const envelope = await this.budgetEnvelopeRepository.create(userId, dto)
			this.logger.log(`Created budget envelope ${envelope.id}`)
			const [withSpend] = await this.withSpend(userId, [envelope])
			return withSpend
		} catch (error) {
			if (error instanceof HttpException) throw error
			this.logger.error("Failed to create budget envelope", error)
			throw new InternalServerErrorException()
		}
	}

	async update(
		userId: string,
		id: string,
		dto: UpdateBudgetEnvelopeDTO
	): Promise<BudgetEnvelope> {
		try {
			const envelope = await this.getOrFail(userId, id)
			await this.assertPeriodIsNotPast(
				userId,
				envelope.budgetPeriodId,
				"update"
			)
			const updated = await this.budgetEnvelopeRepository.update(
				userId,
				id,
				dto
			)
			this.logger.log(`Updated budget envelope ${id}`)
			return updated
		} catch (error) {
			if (error instanceof HttpException) throw error
			this.logger.error(
				`Failed to update budget envelope with id: ${id}`,
				error
			)
			throw new InternalServerErrorException()
		}
	}

	async delete(userId: string, id: string): Promise<void> {
		try {
			const envelope = await this.getOrFail(userId, id)
			await this.assertPeriodIsNotPast(
				userId,
				envelope.budgetPeriodId,
				"delete"
			)
			await this.budgetEnvelopeRepository.delete(userId, id)
			this.logger.log(`Deleted budget envelope ${id}`)
		} catch (error) {
			if (error instanceof HttpException) throw error
			this.logger.error(
				`Failed to delete budget envelope with id: ${id}`,
				error
			)
			throw new InternalServerErrorException()
		}
	}

	private async getOrFail(userId: string, id: string): Promise<BudgetEnvelope> {
		const envelope = await this.budgetEnvelopeRepository.findById(userId, id)
		if (!envelope) {
			throw new NotFoundException(`Budget envelope with id ${id} not found`)
		}
		return envelope
	}

	private isPastPeriod(period: BudgetPeriod): boolean {
		const now = new Date()
		const currentYear = now.getUTCFullYear()
		const currentMonth = now.getUTCMonth() + 1
		return (
			period.year < currentYear ||
			(period.year === currentYear && period.month < currentMonth)
		)
	}

	private async assertPeriodIsNotPast(
		userId: string,
		budgetPeriodId: string,
		action: "update" | "delete"
	): Promise<void> {
		const period = await this.budgetPeriodService.findById(
			userId,
			budgetPeriodId
		)
		if (this.isPastPeriod(period)) {
			throw new UnprocessableEntityException(
				`Cannot ${action} a budget envelope from a past budget period`
			)
		}
	}

	/**
	 * Adds the actual spend to each envelope. The external spend API is called
	 * once per distinct period, for the user's `external_user_id`. When it is
	 * unavailable, or the user has no mapping, the spend is `null`: the
	 * envelope list must never fail because of an outside dependency.
	 */
	private async withSpend(
		userId: string,
		envelopes: BudgetEnvelope[]
	): Promise<BudgetEnvelopeWithSpend[]> {
		const periodIds = [...new Set(envelopes.map((e) => e.budgetPeriodId))]
		const externalUserId = await this.findExternalUserId(userId)
		const spendByPeriod = new Map<string, CachedSpend | null>()
		if (externalUserId) {
			await Promise.all(
				periodIds.map(async (periodId) => {
					spendByPeriod.set(
						periodId,
						await this.getPeriodSpend(userId, externalUserId, periodId)
					)
				})
			)
		}

		return envelopes.map((envelope) => {
			const spend = spendByPeriod.get(envelope.budgetPeriodId)
			if (!spend) {
				return { ...envelope, spentAmount: null, spendUpdatedAt: null }
			}
			const amount = spend.amounts.get(envelope.categoryId) ?? 0
			return {
				...envelope,
				spentAmount: Math.max(0, amount),
				spendUpdatedAt: spend.fetchedAt
			}
		})
	}

	private async findExternalUserId(userId: string): Promise<string | null> {
		try {
			return await this.envelopeSpendUserRepository.findExternalUserId(userId)
		} catch (error) {
			this.logger.error("Failed to resolve the external user id", error)
			return null
		}
	}

	private async getPeriodSpend(
		userId: string,
		externalUserId: string,
		budgetPeriodId: string
	): Promise<CachedSpend | null> {
		try {
			const period = await this.budgetPeriodService.findById(
				userId,
				budgetPeriodId
			)
			// The mapping is part of the key: changing a user's external id makes
			// old entries unreachable, and an in-flight call for the old mapping
			// can only be stored under the old key
			const key = `${userId}:${externalUserId}:${period.year}-${period.month}`
			const cached = this.spendCache.get(key)
			if (cached && this.isCacheFresh(cached, period)) {
				return cached
			}
			const amounts = await this.envelopeSpendRepository.findByMonth(
				externalUserId,
				period.year,
				period.month
			)
			const entry = { amounts, fetchedAt: new Date() }
			this.spendCache.set(key, entry)
			return entry
		} catch (error) {
			this.logger.error(
				`Failed to fetch envelope spend for budget period ${budgetPeriodId}`,
				error
			)
			return null
		}
	}

	private isCacheFresh(cached: CachedSpend, period: BudgetPeriod): boolean {
		if (this.isPastPeriod(period)) return true
		return Date.now() - cached.fetchedAt.getTime() < OPEN_PERIOD_SPEND_TTL_MS
	}
}
