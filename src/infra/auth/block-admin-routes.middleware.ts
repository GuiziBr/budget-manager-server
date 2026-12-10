import type { IncomingMessage, ServerResponse } from "node:http"

const ADMIN_ROUTES = /^\/api\/auth\/admin(\/|$)/

// Defense in depth: Better Auth's own /api/auth/admin/* routes are never
// reachable over HTTP. Users are managed only through /admin/users.
export function blockBetterAuthAdminRoutes(
	req: IncomingMessage,
	res: ServerResponse,
	next: (error?: unknown) => void
) {
	const path = (req.url ?? "").split("?")[0]
	let normalized = path
	try {
		normalized = decodeURIComponent(path)
	} catch {
		// Malformed escape: treat as the raw path; it will not match the pattern
		// and Better Auth rejects it.
	}
	normalized = normalized.toLowerCase().replace(/\/{2,}/g, "/")

	if (ADMIN_ROUTES.test(normalized)) {
		res.statusCode = 404
		res.setHeader("Content-Type", "application/json")
		res.end(JSON.stringify({ message: "Not Found", statusCode: 404 }))
		return
	}
	next()
}
