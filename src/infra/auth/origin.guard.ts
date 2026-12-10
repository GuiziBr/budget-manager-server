import {
	type CanActivate,
	type ExecutionContext,
	ForbiddenException,
	Injectable,
	UnsupportedMediaTypeException
} from "@nestjs/common"
import { ConfigService } from "@nestjs/config"
import type { Request } from "express"
import type { Env } from "@/infra/env"

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"])

// CSRF defense on every state-changing API request. SameSite=Lax alone does
// not stop same-site subdomains, so when the browser sends an Origin it must
// be the frontend. Requests without Origin (the Next.js server, curl) pass.
@Injectable()
export class OriginGuard implements CanActivate {
	constructor(private readonly config: ConfigService<Env, true>) {}

	canActivate(context: ExecutionContext): boolean {
		const req = context.switchToHttp().getRequest<Request>()
		if (SAFE_METHODS.has(req.method)) {
			return true
		}

		const origin = req.headers.origin
		if (
			origin &&
			origin !== this.config.get("FRONTEND_ORIGIN", { infer: true })
		) {
			throw new ForbiddenException("Forbidden origin")
		}

		const hasBody =
			req.headers["transfer-encoding"] !== undefined ||
			(req.headers["content-length"] !== undefined &&
				req.headers["content-length"] !== "0")
		if (hasBody && !req.is("application/json")) {
			throw new UnsupportedMediaTypeException(
				"Content-Type must be application/json"
			)
		}
		return true
	}
}
