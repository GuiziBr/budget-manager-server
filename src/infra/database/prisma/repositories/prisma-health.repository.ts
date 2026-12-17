import { Injectable } from "@nestjs/common"
import { HealthRepository } from "@/domains/health/repositories/health.repository"
import { DatabaseService } from "@/infra/database/database.service"

@Injectable()
export class PrismaHealthRepository extends HealthRepository {
	constructor(private readonly db: DatabaseService) {
		super()
	}

	async ping(): Promise<void> {
		await this.db.$queryRaw`SELECT 1`
	}
}
