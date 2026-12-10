import { ConfigService } from "@nestjs/config"
import { NestFactory } from "@nestjs/core"
import helmet from "helmet"
import { AppModule } from "./app.module"
import { setClientIp } from "./infra/auth/client-ip.middleware"
import { Env } from "./infra/env"

async function bootstrap() {
	// Better Auth parses its own bodies; AuthModule re-adds JSON parsing for
	// the rest of the API.
	const app = await NestFactory.create(AppModule, { bodyParser: false })
	const configService = app.get<ConfigService<Env, true>>(ConfigService)
	app.use(setClientIp)
	app.use(helmet())
	app.enableCors({
		origin: configService.get("FRONTEND_ORIGIN", { infer: true }),
		credentials: true
	})
	app.enableShutdownHooks()
	const port = configService.get("PORT", { infer: true })
	await app.listen(port)
}
bootstrap()
