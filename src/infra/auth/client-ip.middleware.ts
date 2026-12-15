import type { IncomingMessage, ServerResponse } from "node:http"

export const CLIENT_IP_HEADER = "x-client-ip"

// Better Auth keys its rate limits by client IP and, by default, reads the
// caller-controlled x-forwarded-for. This middleware overwrites an internal
// header with the TCP peer address, which a caller cannot choose, and
// Better Auth is configured to read only that header.
//
// Behind a proxy (the Next.js rewrite) the peer is the proxy, so clients
// share a bucket until a trusted-proxy setup is added. That is stricter, not
// bypassable.
// On Vercel the function runs behind the platform's proxy, so the TCP peer is
// a local address (127.0.0.1), not the caller. Vercel sets
// x-vercel-forwarded-for itself and discards any client-supplied value, so it
// is safe to trust there (and only there). Behind the Next.js rewrite this is
// the address of the Next.js function, not the visitor.
const VERCEL_IP_HEADER = "x-vercel-forwarded-for"

function resolveClientIp(req: IncomingMessage): string | undefined {
	if (process.env.VERCEL) {
		const header = req.headers[VERCEL_IP_HEADER]
		const value = Array.isArray(header) ? header[0] : header
		const ip = value?.split(",")[0]?.trim()
		if (ip) return ip
	}
	return req.socket?.remoteAddress
}

export function setClientIp(
	req: IncomingMessage,
	_res: ServerResponse,
	next: (error?: unknown) => void
) {
	const address = resolveClientIp(req)
	if (address) {
		req.headers[CLIENT_IP_HEADER] = address
	} else {
		delete req.headers[CLIENT_IP_HEADER]
	}
	next()
}
