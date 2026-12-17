// Shared boot/HTTP helpers for e2e specs that need the full Nest app.
// Each spec file runs in its own module registry, so Better Auth's in-memory
// rate limit state does not leak between files.
import { randomUUID } from "node:crypto"
import type { INestApplication } from "@nestjs/common"
import { NestFactory } from "@nestjs/core"
import { TEST_DATABASE_URL } from "../test-database-url"

export const ADMIN_KEY = "a".repeat(40)
export const ORIGIN = "http://localhost:3001"

Object.assign(process.env, {
	DATABASE_URL: TEST_DATABASE_URL,
	EXPENSE_API_URL: "http://localhost:4000",
	EXPENSE_API_KEY: "test",
	BETTER_AUTH_SECRET: "s".repeat(40),
	BETTER_AUTH_URL: ORIGIN,
	FRONTEND_ORIGIN: ORIGIN,
	ADMIN_API_KEY: ADMIN_KEY
})

export const run = randomUUID().slice(0, 8)
export const email = (name: string) => `${name}-${run}@e2e.test`

export type Server = { app: INestApplication; base: string }

// Each describe boots its own app: the sign-in and admin rate limits are
// in-memory per app, so tests in one block must not exhaust another's.
export async function boot(): Promise<Server> {
	const [{ AppModule }, { setClientIp }, { default: helmet }] =
		await Promise.all([
			import("@/app.module"),
			import("@/infra/auth/client-ip.middleware"),
			import("helmet")
		])
	const app = await NestFactory.create(AppModule, {
		bodyParser: false,
		logger: false
	})
	app.use(setClientIp)
	app.use(helmet())
	await app.listen(0, "127.0.0.1")
	return { app, base: await app.getUrl() }
}

export function api(server: Server) {
	const call = (
		method: string,
		path: string,
		opts: {
			body?: unknown
			key?: string | null
			cookie?: string
			origin?: string
			contentType?: string
			rawBody?: string
		} = {}
	) => {
		const headers: Record<string, string> = {}
		if (opts.key !== null) headers["x-admin-api-key"] = opts.key ?? ADMIN_KEY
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
		return fetch(`${server.base}${path}`, { method, headers, body })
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
			origin: ORIGIN,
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

export async function cleanup(server: Server) {
	const { DatabaseService } = await import("@/infra/database/database.service")
	const db = server.app.get(DatabaseService)
	await db.user.deleteMany({
		where: { email: { endsWith: `-${run}@e2e.test` } }
	})
}

export const PASSWORD = "correct-horse-1"

// Creates a user through the admin API and signs in; returns the session cookie.
export async function signedIn(
	h: ReturnType<typeof api>,
	name: string,
	role: "user" | "admin"
) {
	const mail = email(name)
	const created = await h.admin("POST", "", {
		name,
		email: mail,
		password: PASSWORD,
		role
	})
	if (created.status !== 201) {
		throw new Error(`could not create ${name}: ${created.status}`)
	}
	const res = await h.signIn(mail, PASSWORD)
	if (res.status !== 200) throw new Error(`could not sign in ${name}`)
	return cookieOf(res)
}

// Sends requests as the owner of `cookie`, parsing nothing.
export function as(h: ReturnType<typeof api>, cookie: string) {
	return (method: string, path: string, body?: unknown) =>
		h.call(method, path, { key: null, cookie, body })
}

// Reads a JSON body; tests narrow the shape with the type argument.
// biome-ignore lint/suspicious/noExplicitAny: tests read ad-hoc response fields
export async function body<T = Record<string, any>>(res: Response) {
	return (await res.json()) as T
}

// Lookup names carry the run id so concurrent or leftover runs never collide
// and `purge` can find what this run created.
export const name = (label: string) => `${label} ${run}`

// Removes everything this run created, children first. Users and their
// budget rows are matched by the run's e-mail suffix, lookups by name suffix.
export async function purge(server: Server) {
	const { DatabaseService } = await import("@/infra/database/database.service")
	const db = server.app.get(DatabaseService)
	const where = { user: { email: { endsWith: `-${run}@e2e.test` } } }
	await db.expense.deleteMany({ where })
	await db.budgetEnvelope.deleteMany({ where })
	await db.income.deleteMany({ where })
	await db.recurringExpense.deleteMany({ where })
	await db.installmentGroup.deleteMany({ where })
	await db.budgetPeriod.deleteMany({ where })
	const byName = { where: { name: { endsWith: run } } }
	await db.category.deleteMany(byName)
	await db.paymentType.deleteMany(byName)
	await db.bank.deleteMany(byName)
	await db.store.deleteMany(byName)
	await cleanup(server)
	await server.app.close()
}
