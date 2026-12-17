import { resolve } from "node:path"
import swc from "unplugin-swc"
import { defineConfig } from "vitest/config"

export default defineConfig({
	plugins: [swc.vite()],
	resolve: {
		alias: [
			{ find: "@", replacement: resolve(__dirname, "src") },
			// Prisma's runtime package ships ESM and CJS builds. Vitest would load
			// the ESM one for src/ while @prisma/client requires the CJS one, so
			// `instanceof PrismaClientKnownRequestError` failed (409s became 500s).
			// Pinning the CJS build gives one class, as in the webpack bundle.
			{
				find: /^@prisma\/client-runtime-utils$/,
				replacement: resolve(
					__dirname,
					"node_modules/@prisma/client-runtime-utils/dist/index.js"
				)
			}
		]
	},
	test: {
		include: ["test/**/*.e2e-spec.ts"],
		globalSetup: ["test/global-setup.ts"],
		fileParallelism: false,
		testTimeout: 30_000,
		hookTimeout: 60_000,
		// Unlike the unit run, Prisma repositories count here: these tests are what
		// exercises them against a real database.
		coverage: {
			provider: "v8",
			include: ["src/**/*.ts"],
			exclude: [
				"src/**/*.spec.ts",
				"src/**/*.entity.ts",
				"src/**/*.module.ts",
				"src/**/*.dto.ts",
				"src/main.ts"
			],
			reportsDirectory: "coverage-e2e"
		}
	}
})
