import { Controller, Get } from "@nestjs/common"
import { AllowAnonymous } from "@thallesp/nestjs-better-auth"
import type { Health } from "./entities/health.entity"
import { HealthService } from "./health.service"

// Public on purpose: load balancers and CI probe it before any session exists.
// It returns no version or database details.
@AllowAnonymous()
@Controller("health")
export class HealthController {
	constructor(private readonly healthService: HealthService) {}

	@Get()
	check(): Promise<Health> {
		return this.healthService.check()
	}
}
