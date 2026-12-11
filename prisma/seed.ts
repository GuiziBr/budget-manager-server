import { PrismaPg } from "@prisma/adapter-pg"
import { PrismaClient } from "@prisma/client"
import { Pool } from "pg"
import "dotenv/config"
import { seedBudgetEnvelopes } from "./seeds/budget-envelope.seed"
import { seedBudgetPeriods } from "./seeds/budget-period.seed"
import { seedExpenses } from "./seeds/expense.seed"
import type { Db, SeedContext } from "./seeds/helpers"
import { seedIncomes } from "./seeds/income.seed"
import { seedInstallmentGroups } from "./seeds/installment-group.seed"
import { loadLookupRefs, seedLookups } from "./seeds/lookups.seed"
import { seedRecurringExpenses } from "./seeds/recurring-expense.seed"

const pool = new Pool({ connectionString: process.env.DATABASE_URL })
const adapter = new PrismaPg(
	pool as unknown as ConstructorParameters<typeof PrismaPg>[0]
)
const prisma = new PrismaClient({ adapter })

// Children first (foreign keys). Lookup tables are never deleted.
async function wipeTransactionalData(db: Db) {
	await db.expense.deleteMany()
	await db.budgetEnvelope.deleteMany()
	await db.income.deleteMany()
	await db.recurringExpense.deleteMany()
	await db.installmentGroup.deleteMany()
	await db.budgetPeriod.deleteMany()
	console.log("  transactional tables cleared")
}

// Dev-only admin that owns all seeded budget data. Credentials come from the
// seed environment (see .env.example): SEED_USER_EMAIL and SEED_USER_PASSWORD
// (8+ characters), optionally SEED_USER_NAME. Safe to re-run: the user is
// upserted and its password reset to the configured value.
async function upsertSeedOwner(db: Db) {
	const email = process.env.SEED_USER_EMAIL?.trim().toLowerCase()
	const password = process.env.SEED_USER_PASSWORD
	if (!(email && password)) {
		throw new Error("Set SEED_USER_EMAIL and SEED_USER_PASSWORD to seed")
	}
	if (password.length < 8) {
		throw new Error("SEED_USER_PASSWORD must be at least 8 characters")
	}

	// better-auth is ESM-only; Node 22+ can require() it from this CommonJS script.
	const { hashPassword } = await import("better-auth/crypto")
	const hash = await hashPassword(password)

	const user = await db.user.upsert({
		where: { email },
		update: { role: "admin" },
		create: {
			email,
			name: process.env.SEED_USER_NAME ?? "Dev Admin",
			role: "admin",
			emailVerified: false
		}
	})
	const account = await db.account.findFirst({
		where: { userId: user.id, providerId: "credential" }
	})
	if (account) {
		await db.account.update({
			where: { id: account.id },
			data: { password: hash }
		})
	} else {
		await db.account.create({
			data: {
				userId: user.id,
				accountId: user.id,
				providerId: "credential",
				password: hash
			}
		})
	}
	console.log(`  dev admin: ${email}`)
	return user.id
}

async function main() {
	if (process.env.NODE_ENV === "production") {
		throw new Error("Refusing to seed in production")
	}
	console.log("Upserting the dev admin user...")
	const userId = await upsertSeedOwner(prisma)

	console.log("Seeding lookup tables (upsert, nothing deleted)...")
	await seedLookups(prisma)
	const ref = await loadLookupRefs(prisma)

	console.log("Resetting and seeding transactional data...")
	await prisma.$transaction(
		async (tx) => {
			await wipeTransactionalData(tx)

			// Parents first (foreign keys).
			const periodId = await seedBudgetPeriods(tx, userId)
			const ctx: SeedContext = { ref, periodId, userId }
			await seedInstallmentGroups(tx, ctx)
			await seedRecurringExpenses(tx, ctx)
			await seedExpenses(tx, ctx)
			await seedIncomes(tx, ctx)
			await seedBudgetEnvelopes(tx, ctx)
		},
		{ timeout: 60_000 }
	)
	console.log("Done.")
}

main()
	.catch((err) => {
		console.error(err)
		process.exit(1)
	})
	.finally(async () => {
		await prisma.$disconnect()
		await pool.end()
	})
