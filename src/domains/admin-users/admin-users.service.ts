import {
	ConflictException,
	Injectable,
	NotFoundException
} from "@nestjs/common"
import { AuthService } from "@thallesp/nestjs-better-auth"
import type { AppAuth } from "@/infra/auth/auth.factory"
import { DatabaseService } from "@/infra/database/database.service"
import type { CreateAdminUserDTO } from "./dtos/create-admin-user.dto"
import type { UpdateAdminUserDTO } from "./dtos/update-admin-user.dto"
import type { AdminUser, UserRole } from "./entities/admin-user.entity"

type RawUser = {
	id: string
	name: string
	email: string
	role?: string | null
	externalUserId?: string | null
	createdAt: Date
}

// Runs user management in-process, with no session: Better Auth skips its
// permission checks when createUser is called without request headers, and
// the plugin's session-bound setRole / setUserPassword are not used.
type AdminApi = {
	createUser(args: {
		body: {
			name: string
			email: string
			password: string
			role: UserRole
			data?: Record<string, unknown>
		}
	}): Promise<{ user: { id: string } }>
}

const PRISMA_UNIQUE_VIOLATION = "P2002"

function isUniqueViolation(error: unknown): boolean {
	let current: unknown = error
	for (let depth = 0; depth < 5 && current; depth++) {
		if ((current as { code?: unknown }).code === PRISMA_UNIQUE_VIOLATION) {
			return true
		}
		current = (current as { cause?: unknown }).cause
	}
	return false
}

function toAdminUser(user: RawUser): AdminUser {
	return {
		id: user.id,
		name: user.name,
		email: user.email,
		role: (user.role ?? "user") as UserRole,
		externalUserId: user.externalUserId ?? null,
		createdAt: user.createdAt
	}
}

@Injectable()
export class AdminUsersService {
	constructor(
		private readonly authService: AuthService<AppAuth>,
		private readonly db: DatabaseService
	) {}

	private get context() {
		return this.authService.instance.$context
	}

	async create(dto: CreateAdminUserDTO): Promise<AdminUser> {
		const ctx = await this.context
		const email = dto.email.toLowerCase()
		if (await ctx.internalAdapter.findUserByEmail(email)) {
			throw new ConflictException("Email already exists")
		}

		const api = this.authService.api as unknown as AdminApi
		let id: string
		try {
			const { user } = await api.createUser({
				body: {
					name: dto.name,
					email,
					password: dto.password,
					role: dto.role,
					data:
						dto.externalUserId == null
							? undefined
							: { externalUserId: dto.externalUserId }
				}
			})
			id = user.id
		} catch (error) {
			// A concurrent create with the same email passes the check above and
			// hits the unique index. Any other failure (for example the credential
			// write after the user row) is not a duplicate and is preserved.
			if (isUniqueViolation(error)) {
				throw new ConflictException("Email already exists")
			}
			throw error
		}

		return this.findOrFail(id)
	}

	async findAll(): Promise<AdminUser[]> {
		const users = await this.db.user.findMany({
			select: {
				id: true,
				name: true,
				email: true,
				role: true,
				externalUserId: true,
				createdAt: true
			},
			orderBy: { createdAt: "asc" }
		})
		return users.map(toAdminUser)
	}

	async update(id: string, dto: UpdateAdminUserDTO): Promise<AdminUser> {
		const ctx = await this.context
		await this.findOrFail(id)
		const data = Object.fromEntries(
			Object.entries(dto).filter(([, value]) => value !== undefined)
		)
		await ctx.internalAdapter.updateUser(id, data)
		return this.findOrFail(id)
	}

	async setPassword(id: string, password: string): Promise<void> {
		const ctx = await this.context
		await this.findOrFail(id)
		const hash = await ctx.password.hash(password)
		const credential = await ctx.internalAdapter.findCredentialAccount(id)
		if (credential) {
			await ctx.internalAdapter.updatePassword(id, hash)
		} else {
			await ctx.internalAdapter.linkAccount({
				providerId: "credential",
				accountId: id,
				userId: id,
				password: hash
			})
		}
		await ctx.internalAdapter.deleteUserSessions(id)
	}

	private async findOrFail(id: string): Promise<AdminUser> {
		const ctx = await this.context
		const user = await ctx.internalAdapter.findUserById(id)
		if (!user) {
			throw new NotFoundException("User not found")
		}
		return toAdminUser(user as RawUser)
	}
}
