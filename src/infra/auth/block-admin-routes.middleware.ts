import type { IncomingMessage, ServerResponse } from "node:http"

const ADMIN_ROUTES = /^\/api\/auth\/admin(\/|$)/

// Resolve dot segments the way the downstream request adapter does
// (WHATWG URL), decode, then resolve again so encoded dots or slashes
// (%2e%2e, %2f) cannot hide an admin path.
function normalizePath(rawUrl: string): string {
	let path = pathOf(rawUrl)
	try {
		path = decodeURIComponent(path)
	} catch {
		// Malformed escape: keep the raw path; Better Auth rejects it.
	}
	return pathOf(path.replace(/\\/g, "/"))
		.toLowerCase()
		.replace(/\/{2,}/g, "/")
}

function pathOf(value: string): string {
	// A leading "//" (or "/" plus a backslash) is parsed as a host, so
	// "//api/x" becomes host "api" and hides the real path from the check.
	const path = value.replace(/^[/\\]{2,}/, "/")
	try {
		return new URL(path, "http://localhost").pathname
	} catch {
		return value.split("?")[0]
	}
}

// Defense in depth: Better Auth's own /api/auth/admin/* routes are never
// reachable over HTTP. Users are managed only through /admin/users.
export function blockBetterAuthAdminRoutes(
	req: IncomingMessage,
	res: ServerResponse,
	next: (error?: unknown) => void
) {
	const normalized = normalizePath(req.url ?? "")

	if (ADMIN_ROUTES.test(normalized)) {
		res.statusCode = 404
		res.setHeader("Content-Type", "application/json")
		res.end(JSON.stringify({ message: "Not Found", statusCode: 404 }))
		return
	}
	next()
}
