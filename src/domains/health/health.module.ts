import { Module } from "@nestjs/common"
import { PrismaHealthRepository } from "@/infra/database/prisma/repositories/prisma-health.repository"
import { InfraModule } from "@/infra/infra.module"
import { HealthController } from "./health.controller"
import { HealthService } from "./health.service"
import { HealthRepository } from "./repositories/health.repository"

@Module({
	imports: [InfraModule],
	controllers: [HealthController],
	providers: [
		HealthService,
		{ provide: HealthRepository, useClass: PrismaHealthRepository }
	]
})
export class HealthModule {}
