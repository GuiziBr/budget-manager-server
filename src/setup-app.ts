import type { INestApplication } from "@nestjs/common"
import { ConfigService } from "@nestjs/config"
import helmet from "helmet"
import { setClientIp } from "@/infra/auth/client-ip.middleware"
import type { Env } from "@/infra/env"

// Shared by the long-running server (main.ts) and the Vercel function
// (vercel.ts) so both expose the same middleware and CORS rules.
export function setupApp(app: INestApplication): ConfigService<Env, true> {
	const configService = app.get<ConfigService<Env, true>>(ConfigService)
	app.use(setClientIp)
	app.use(helmet())
	app.enableCors({
		origin: configService.get("FRONTEND_ORIGIN", { infer: true }),
		credentials: true
	})
	return configService
}
