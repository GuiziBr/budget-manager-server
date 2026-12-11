import { z } from "zod"
import { externalUserIdSchema, roleSchema } from "./admin-user-fields"

export const updateAdminUserSchema = z
	.object({
		name: z.string().trim().min(1).max(255),
		role: roleSchema,
		externalUserId: externalUserIdSchema
	})
	.partial()
	.refine((value) => Object.values(value).some((v) => v !== undefined), {
		message: "At least one of name, role or externalUserId is required"
	})

export type UpdateAdminUserDTO = z.infer<typeof updateAdminUserSchema>
