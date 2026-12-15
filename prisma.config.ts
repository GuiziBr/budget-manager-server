import "dotenv/config"
import { defineConfig, env } from "prisma/config"

export default defineConfig({
	schema: "prisma/schema.prisma",
	migrations: {
		path: "prisma/migrations",
		seed: "ts-node --project tsconfig.json prisma/seed.ts",
	},
	datasource: {
		// Migrations need a direct (non-pooled) connection; Neon's Vercel
		// integration provides it as DATABASE_URL_UNPOOLED. Falls back to
		// DATABASE_URL locally and in Docker.
		url: process.env.DATABASE_URL_UNPOOLED ?? env("DATABASE_URL"),
	},
})
