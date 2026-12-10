import { Module } from "@nestjs/common"
import { InfraModule } from "@/infra/infra.module"
import { AdminApiKeyGuard } from "./admin-api-key.guard"
import { AdminUsersController } from "./admin-users.controller"
import { AdminUsersService } from "./admin-users.service"

@Module({
	imports: [InfraModule],
	controllers: [AdminUsersController],
	providers: [AdminUsersService, AdminApiKeyGuard]
})
export class AdminUsersModule {}
