import { createHash, timingSafeEqual } from "node:crypto"
import {
	type CanActivate,
	type ExecutionContext,
	HttpException,
	HttpStatus,
	Injectable,
	Logger,
	UnauthorizedException
} from "@nestjs/common"
import { ConfigService } from "@nestjs/config"
import type { Request } from "express"
import { FixedWindowRateLimiter } from "@/domains/admin-users/admin-rate-limiter"
import type { Env } from "@/infra/env"

export const ADMIN_API_KEY_HEADER = "x-admin-api-key"
const MAX_REQUESTS_PER_MINUTE = 20

function digest(value: string): Buffer {
	return createHash("sha256").update(value).digest()
}

// Owner-only guard for /admin/*. These routes opt out of the session guard
// (@AllowAnonymous) and are protected by this static key instead.
@Injectable()
export class AdminApiKeyGuard implements CanActivate {
	private readonly logger = new Logger(AdminApiKeyGuard.name)
	private readonly limiter = new FixedWindowRateLimiter(
		MAX_REQUESTS_PER_MINUTE,
		60_000
	)

	constructor(private readonly config: ConfigService<Env, true>) {}

	canActivate(context: ExecutionContext): boolean {
		const req = context.switchToHttp().getRequest<Request>()
		// TCP peer, not x-forwarded-for: the caller cannot choose it.
		const caller = req.socket?.remoteAddress ?? "unknown"

		if (!this.limiter.allow(caller)) {
			this.logger.warn("Admin API rate limit exceeded")
			throw new HttpException("Too Many Requests", HttpStatus.TOO_MANY_REQUESTS)
		}

		const provided = req.headers[ADMIN_API_KEY_HEADER]
		const expected = this.config.get("ADMIN_API_KEY", { infer: true })
		// Hashing gives equal-length buffers, so the compare is constant time
		// regardless of the length of what the caller sent.
		if (
			typeof provided !== "string" ||
			!timingSafeEqual(digest(provided), digest(expected))
		) {
			this.logger.warn("Admin API call rejected: missing or invalid key")
			throw new UnauthorizedException()
		}
		return true
	}
}
