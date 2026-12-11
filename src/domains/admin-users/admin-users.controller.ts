import {
	Body,
	Controller,
	Get,
	HttpCode,
	HttpStatus,
	Param,
	Patch,
	Post,
	UseGuards,
	UseInterceptors
} from "@nestjs/common"
import { AllowAnonymous } from "@thallesp/nestjs-better-auth"
import { ZodValidationPipe } from "@/infra/pipes/zod-validation.pipe"
import { AdminApiKeyGuard } from "./admin-api-key.guard"
import { AdminAuditInterceptor } from "./admin-audit.interceptor"
import { AdminUsersService } from "./admin-users.service"
import { adminUserParamSchema } from "./dtos/admin-user-param.dto"
import {
	type CreateAdminUserDTO,
	createAdminUserSchema
} from "./dtos/create-admin-user.dto"
import {
	type SetAdminUserPasswordDTO,
	setAdminUserPasswordSchema
} from "./dtos/set-admin-user-password.dto"
import {
	type UpdateAdminUserDTO,
	updateAdminUserSchema
} from "./dtos/update-admin-user.dto"
import type { AdminUser } from "./entities/admin-user.entity"

// Owner-only: no user session can call these routes, only the API key.
@AllowAnonymous()
@UseGuards(AdminApiKeyGuard)
@UseInterceptors(AdminAuditInterceptor)
@Controller("admin/users")
export class AdminUsersController {
	constructor(private readonly adminUsersService: AdminUsersService) {}

	@Post()
	create(
		@Body(new ZodValidationPipe(createAdminUserSchema)) dto: CreateAdminUserDTO
	): Promise<AdminUser> {
		return this.adminUsersService.create(dto)
	}

	@Get()
	findAll(): Promise<AdminUser[]> {
		return this.adminUsersService.findAll()
	}

	@Patch(":id")
	update(
		@Param("id", new ZodValidationPipe(adminUserParamSchema)) id: string,
		@Body(new ZodValidationPipe(updateAdminUserSchema)) dto: UpdateAdminUserDTO
	): Promise<AdminUser> {
		return this.adminUsersService.update(id, dto)
	}

	@Patch(":id/password")
	@HttpCode(HttpStatus.NO_CONTENT)
	setPassword(
		@Param("id", new ZodValidationPipe(adminUserParamSchema)) id: string,
		@Body(new ZodValidationPipe(setAdminUserPasswordSchema))
		dto: SetAdminUserPasswordDTO
	): Promise<void> {
		return this.adminUsersService.setPassword(id, dto.password)
	}
}
