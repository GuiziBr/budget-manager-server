import { z } from "zod"
import {
	externalUserIdSchema,
	passwordSchema,
	roleSchema
} from "./admin-user-fields"

export const createAdminUserSchema = z.object({
	name: z.string().trim().min(1).max(255),
	email: z.email().max(255),
	password: passwordSchema,
	role: roleSchema.default("user"),
	externalUserId: externalUserIdSchema.optional()
})

export type CreateAdminUserDTO = z.infer<typeof createAdminUserSchema>
