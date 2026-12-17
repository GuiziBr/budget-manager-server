// HTTP helpers shared by the integration suite (which boots the app in the
// test process) and the smoke suite (which targets a running server). Nothing
// here reads env or imports the app, so the smoke suite can use it as is.

export type CallOptions = {
	body?: unknown
	// `undefined` sends the client's admin key, `null` sends none
	key?: string | null
	cookie?: string
	origin?: string
	contentType?: string
	rawBody?: string
}

export type ClientOptions = {
	base: string
	adminKey: string
	// sent on sign-in only; omitted when absent, like curl or Postman
	origin?: string
}

export function createClient({ base, adminKey, origin }: ClientOptions) {
	const call = (method: string, path: string, opts: CallOptions = {}) => {
		const headers: Record<string, string> = {}
		if (opts.key !== null) headers["x-admin-api-key"] = opts.key ?? adminKey
		if (opts.cookie) headers.cookie = opts.cookie
		if (opts.origin) headers.origin = opts.origin
		let body: string | undefined
		if (opts.rawBody !== undefined) {
			body = opts.rawBody
			headers["content-type"] = opts.contentType ?? "text/plain"
		} else if (opts.body !== undefined) {
			body = JSON.stringify(opts.body)
			headers["content-type"] = "application/json"
		}
		return fetch(`${base}${path}`, { method, headers, body })
	}
	const admin = (
		method: string,
		path: string,
		body?: unknown,
		key?: string | null
	) => call(method, `/admin/users${path}`, { body, key })
	const signIn = (mail: string, password: string) =>
		call("POST", "/api/auth/sign-in/email", {
			key: null,
			origin,
			body: { email: mail, password }
		})
	return { call, admin, signIn }
}

export function cookieOf(res: Response) {
	return res.headers
		.getSetCookie()
		.map((c) => c.split(";")[0])
		.join("; ")
}
