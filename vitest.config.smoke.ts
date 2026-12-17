import { defineConfig } from "vitest/config"

// Black-box smoke tests against a running server (SMOKE_BASE_URL, ADMIN_API_KEY).
// They import no app code and need no database access, so they can target a
// local, CI or deployed instance. See test/smoke/smoke.smoke-spec.ts.
export default defineConfig({
	test: {
		include: ["test/smoke/**/*.smoke-spec.ts"],
		fileParallelism: false,
		testTimeout: 30_000,
		hookTimeout: 60_000
	}
})
