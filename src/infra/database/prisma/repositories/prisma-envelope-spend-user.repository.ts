import { Injectable } from "@nestjs/common"
import { EnvelopeSpendUserRepository } from "@/domains/budget-envelope/repositories/envelope-spend-user.repository"
import { DatabaseService } from "@/infra/database/database.service"

// Better Auth tables are exempt from soft delete and have no deletedAt
@Injectable()
export class PrismaEnvelopeSpendUserRepository extends EnvelopeSpendUserRepository {
	constructor(private readonly db: DatabaseService) {
		super()
	}

	async findExternalUserId(userId: string): Promise<string | null> {
		const user = await this.db.user.findUnique({
			where: { id: userId },
			select: { externalUserId: true }
		})
		return user?.externalUserId ?? null
	}
}
