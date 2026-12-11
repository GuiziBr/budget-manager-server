import {
	type CallHandler,
	type ExecutionContext,
	HttpException,
	Injectable,
	Logger,
	type NestInterceptor
} from "@nestjs/common"
import type { Request } from "express"
import { type Observable, tap } from "rxjs"

// One log line per admin call that passed the key guard: method, route
// pattern, target user id and outcome. Never the key, password or body.
// Rejected keys and rate limits are logged by AdminApiKeyGuard.
@Injectable()
export class AdminAuditInterceptor implements NestInterceptor {
	private readonly logger = new Logger("AdminAudit")

	intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
		const req = context.switchToHttp().getRequest<Request>()
		const route = `${req.method} ${req.route?.path ?? "/admin/users"}`
		const target = req.params?.id ? ` target=${req.params.id}` : ""
		return next.handle().pipe(
			tap({
				next: () => this.logger.log(`${route}${target} outcome=success`),
				error: (error: unknown) => {
					const status =
						error instanceof HttpException ? error.getStatus() : 500
					this.logger.warn(`${route}${target} outcome=failed status=${status}`)
				}
			})
		)
	}
}
