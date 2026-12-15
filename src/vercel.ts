import type { IncomingMessage, ServerResponse } from "node:http"
import { NestFactory } from "@nestjs/core"
import { AppModule } from "./app.module"
import { setupApp } from "./setup-app"

type Handler = (req: IncomingMessage, res: ServerResponse) => void

let handlerPromise: Promise<Handler> | undefined

async function createHandler(): Promise<Handler> {
	const app = await NestFactory.create(AppModule, { bodyParser: false })
	setupApp(app)
	await app.init()
	return app.getHttpAdapter().getInstance()
}

// Vercel Function entry: the Nest app is created once per instance and reused.
export default async function handler(
	req: IncomingMessage,
	res: ServerResponse
) {
	handlerPromise ??= createHandler().catch((error) => {
		handlerPromise = undefined
		throw error
	})
	const app = await handlerPromise
	app(req, res)
}
