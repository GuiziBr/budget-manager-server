import { Injectable, Logger, ServiceUnavailableException } from "@nestjs/common"
import type { Health } from "./entities/health.entity"
import { HealthRepository } from "./repositories/health.repository"

// The probe must answer within this time whatever the database does, so a
// stalled connection yields the 503 below instead of a request that hangs.
export const HEALTH_DEADLINE_MS = 5000

@Injectable()
export class HealthService {
	private readonly logger = new Logger(HealthService.name)

	constructor(private readonly healthRepository: HealthRepository) {}

	async check(): Promise<Health> {
		try {
			await this.withDeadline(this.healthRepository.ping())
			return { status: "ok" }
		} catch (error) {
			this.logger.error("Health check failed: database unreachable", error)
			// The body stays generic: this route is public
			throw new ServiceUnavailableException("Service unavailable")
		}
	}

	private async withDeadline(work: Promise<void>): Promise<void> {
		let timer: NodeJS.Timeout | undefined
		const deadline = new Promise<never>((_, reject) => {
			timer = setTimeout(
				() => reject(new Error("health check timed out")),
				HEALTH_DEADLINE_MS
			)
		})
		try {
			await Promise.race([work, deadline])
		} finally {
			clearTimeout(timer)
		}
	}
}
