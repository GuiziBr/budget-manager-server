import { z } from "zod"
import { passwordSchema } from "./admin-user-fields"

export const setAdminUserPasswordSchema = z.object({
	password: passwordSchema
})

export type SetAdminUserPasswordDTO = z.infer<typeof setAdminUserPasswordSchema>
