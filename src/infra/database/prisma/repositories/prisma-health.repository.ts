import { Injectable } from "@nestjs/common"
import { HealthRepository } from "@/domains/health/repositories/health.repository"
import { DatabaseService } from "@/infra/database/database.service"

// How long the database may spend on the probe query before it cancels it
const STATEMENT_TIMEOUT_MS = 3000

@Injectable()
export class PrismaHealthRepository extends HealthRepository {
	constructor(private readonly db: DatabaseService) {
		super()
	}

	async ping(): Promise<void> {
		// SET LOCAL applies to this transaction only. If the query stalls, the
		// server cancels it and the pooled connection is released, instead of
		// staying checked out for as long as probes keep arriving.
		await this.db.$transaction(
			async (tx) => {
				await tx.$executeRawUnsafe(
					`SET LOCAL statement_timeout = ${STATEMENT_TIMEOUT_MS}`
				)
				await tx.$queryRaw`SELECT 1`
			},
			{ maxWait: STATEMENT_TIMEOUT_MS, timeout: STATEMENT_TIMEOUT_MS * 2 }
		)
	}
}
