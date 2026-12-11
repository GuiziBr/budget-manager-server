export type UserRole = "user" | "admin"

export class AdminUser {
	id: string
	name: string
	email: string
	role: UserRole
	externalUserId: string | null
	createdAt: Date
}
