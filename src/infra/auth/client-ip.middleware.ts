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
export function setClientIp(
	req: IncomingMessage,
	_res: ServerResponse,
	next: (error?: unknown) => void
) {
	const address = req.socket?.remoteAddress
	if (address) {
		req.headers[CLIENT_IP_HEADER] = address
	} else {
		delete req.headers[CLIENT_IP_HEADER]
	}
	next()
}
