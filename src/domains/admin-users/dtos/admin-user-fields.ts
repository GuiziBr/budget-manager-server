import { z } from "zod"

// Better Auth's default minimum is 8 and its maximum is 128.
export const passwordSchema = z.string().min(8).max(128)

export const roleSchema = z.enum(["user", "admin"])

export const externalUserIdSchema = z.string().trim().min(1).max(255).nullable()
