import { ConfigService } from "@nestjs/config"
import { AuthModule } from "@thallesp/nestjs-better-auth"
import { createAuth } from "@/infra/auth/auth.factory"
import { blockBetterAuthAdminRoutes } from "@/infra/auth/block-admin-routes.middleware"
import { DatabaseService } from "@/infra/database/database.service"
import type { Env } from "@/infra/env"
import { InfraModule } from "@/infra/infra.module"

// Registers the Better Auth handler under /api/auth and a global AuthGuard:
// every route requires a session unless marked @AllowAnonymous().
export const BetterAuthModule = AuthModule.forRootAsync({
	imports: [InfraModule],
	inject: [DatabaseService, ConfigService],
	useFactory: (db: DatabaseService, config: ConfigService<Env, true>) => ({
		auth: createAuth(db, {
			BETTER_AUTH_SECRET: config.get("BETTER_AUTH_SECRET", { infer: true }),
			BETTER_AUTH_URL: config.get("BETTER_AUTH_URL", { infer: true }),
			FRONTEND_ORIGIN: config.get("FRONTEND_ORIGIN", { infer: true })
		}),
		middleware: blockBetterAuthAdminRoutes,
		// Only JSON bodies are accepted (see OriginGuard).
		bodyParser: { urlencoded: { enabled: false } }
	})
})
