import { Injectable, Logger, ServiceUnavailableException } from "@nestjs/common"
import type { Health } from "./entities/health.entity"
import { HealthRepository } from "./repositories/health.repository"

@Injectable()
export class HealthService {
	private readonly logger = new Logger(HealthService.name)

	constructor(private readonly healthRepository: HealthRepository) {}

	async check(): Promise<Health> {
		try {
			await this.healthRepository.ping()
			return { status: "ok" }
		} catch (error) {
			this.logger.error("Health check failed: database unreachable", error)
			// The body stays generic: this route is public
			throw new ServiceUnavailableException("Service unavailable")
		}
	}
}
