import { type BetterAuthPlugin, betterAuth } from "better-auth"
import { prismaAdapter } from "better-auth/adapters/prisma"
import { admin } from "better-auth/plugins"
import { createAccessControl } from "better-auth/plugins/access"
import { CLIENT_IP_HEADER } from "@/infra/auth/client-ip.middleware"
import type { DatabaseService } from "@/infra/database/database.service"
import type { Env } from "@/infra/env"

const SIGN_IN_WINDOW_SECONDS = 60
const SIGN_IN_MAX_ATTEMPTS = 5

// The roles exist only so users.role can drive the lookup-write check.
// They get no `user` or `session` permissions, so no user session can reach
// the plugin's admin routes (impersonate-user, set-role, list-users, ...).
const ac = createAccessControl({
	user: [
		"create",
		"list",
		"set-role",
		"ban",
		"impersonate",
		"delete",
		"set-password",
		"get",
		"update"
	],
	session: ["list", "revoke", "delete"]
} as const)

const adminRole = ac.newRole({ user: [], session: [] })
const userRole = ac.newRole({ user: [], session: [] })

export function createAuth(
	db: DatabaseService,
	config: Pick<
		Env,
		"BETTER_AUTH_SECRET" | "BETTER_AUTH_URL" | "FRONTEND_ORIGIN"
	>
) {
	return betterAuth({
		secret: config.BETTER_AUTH_SECRET,
		baseURL: config.BETTER_AUTH_URL,
		trustedOrigins: [config.FRONTEND_ORIGIN],
		database: prismaAdapter(db, { provider: "postgresql" }),
		advanced: {
			database: { generateId: "uuid" },
			// Only the server-set header; never the caller-controlled x-forwarded-for.
			ipAddress: { ipAddressHeaders: [CLIENT_IP_HEADER] }
		},
		emailAndPassword: { enabled: true, disableSignUp: true },
		user: {
			additionalFields: {
				// Server-side only: never accepted from or returned to the client.
				externalUserId: {
					type: "string",
					required: false,
					input: false,
					returned: false
				}
			}
		},
		rateLimit: {
			enabled: true,
			customRules: {
				"/sign-in/email": {
					window: SIGN_IN_WINDOW_SECONDS,
					max: SIGN_IN_MAX_ATTEMPTS
				}
			}
		},
		plugins: [
			// Cast: the plugin's types assume strictNullChecks, which this project
			// does not enable (tsconfig). Runtime behaviour is unaffected.
			admin({
				ac,
				roles: { admin: adminRole, user: userRole },
				defaultRole: "user",
				adminRoles: ["admin"]
			}) as unknown as BetterAuthPlugin
		]
	})
}

export type AppAuth = ReturnType<typeof createAuth>
