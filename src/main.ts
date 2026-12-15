import { NestFactory } from "@nestjs/core"
import { AppModule } from "./app.module"
import { setupApp } from "./setup-app"

async function bootstrap() {
	// Better Auth parses its own bodies; AuthModule re-adds JSON parsing for
	// the rest of the API.
	const app = await NestFactory.create(AppModule, { bodyParser: false })
	const configService = setupApp(app)
	app.enableShutdownHooks()
	const port = configService.get("PORT", { infer: true })
	await app.listen(port)
}
bootstrap()
