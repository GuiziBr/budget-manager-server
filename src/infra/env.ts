import { z } from "zod"

export const envSchema = z
	.object({
		DATABASE_URL: z.url(),
		PORT: z.coerce.number().default(3000),
		EXPENSE_API_URL: z.url({ protocol: /^https?$/ }),
		EXPENSE_API_KEY: z.string().min(1),
		// Removed in the per-user envelope spend change (replaced by users.external_user_id)
		EXPENSE_API_USER_ID: z.uuid(),
		BETTER_AUTH_SECRET: z.string().min(32),
		BETTER_AUTH_URL: z.url(),
		FRONTEND_ORIGIN: z.url(),
		ADMIN_API_KEY: z.string().min(32)
	})
	.refine((env) => env.ADMIN_API_KEY !== env.BETTER_AUTH_SECRET, {
		message: "ADMIN_API_KEY must differ from BETTER_AUTH_SECRET",
		path: ["ADMIN_API_KEY"]
	})

export type Env = z.infer<typeof envSchema>
