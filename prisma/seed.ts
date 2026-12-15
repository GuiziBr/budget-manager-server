import { PrismaPg } from "@prisma/adapter-pg"
import { PrismaClient } from "@prisma/client"
import { Pool } from "pg"
import "dotenv/config"
import { seedBudgetEnvelopes } from "./seeds/budget-envelope.seed"
import { seedBudgetPeriods } from "./seeds/budget-period.seed"
import { seedExpenses } from "./seeds/expense.seed"
import {
	type Db,
	type IdFor,
	type SeedContext,
	scopedId
} from "./seeds/helpers"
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

type SeedUserConfig = {
	label: string
	email: string
	password: string
	name: string
	role: "admin" | "user"
}

// Dev-only users that own the seeded budget data. Credentials come from the
// seed environment (see .env.example). The admin (SEED_USER_*) is required; the
// regular user (SEED_REGULAR_USER_*) is optional. Both get an identical copy of
// the data. Safe to re-run: users are upserted and passwords reset.
function readSeedUsers(): SeedUserConfig[] {
	const email = process.env.SEED_USER_EMAIL?.trim().toLowerCase()
	const password = process.env.SEED_USER_PASSWORD
	if (!(email && password)) {
		throw new Error("Set SEED_USER_EMAIL and SEED_USER_PASSWORD to seed")
	}
	const users: SeedUserConfig[] = [
		{
			label: "dev admin",
			email,
			password,
			name: process.env.SEED_USER_NAME ?? "Dev Admin",
			role: "admin"
		}
	]

	const userEmail = process.env.SEED_REGULAR_USER_EMAIL?.trim().toLowerCase()
	const userPassword = process.env.SEED_REGULAR_USER_PASSWORD
	if (userEmail || userPassword) {
		if (!(userEmail && userPassword)) {
			throw new Error(
				"Set both SEED_REGULAR_USER_EMAIL and SEED_REGULAR_USER_PASSWORD, or neither"
			)
		}
		users.push({
			label: "dev user",
			email: userEmail,
			password: userPassword,
			name: process.env.SEED_REGULAR_USER_NAME ?? "Dev User",
			role: "user"
		})
	}

	for (const u of users) {
		if (u.password.length < 8) {
			throw new Error(
				`Seed password for ${u.email} must be at least 8 characters`
			)
		}
	}
	if (new Set(users.map((u) => u.email)).size !== users.length) {
		throw new Error("Seed user emails must be different")
	}
	return users
}

async function upsertSeedUser(db: Db, config: SeedUserConfig) {
	const { email, password, name, role, label } = config

	// better-auth is ESM-only; Node 22+ can require() it from this CommonJS script.
	const { hashPassword } = await import("better-auth/crypto")
	const hash = await hashPassword(password)

	const user = await db.user.upsert({
		where: { email },
		update: { role },
		create: { email, name, role, emailVerified: false }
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
	console.log(`  ${label}: ${email}`)
	return user.id
}

async function main() {
	if (process.env.NODE_ENV === "production") {
		throw new Error("Refusing to seed in production")
	}
	const configs = readSeedUsers()
	console.log("Upserting the dev users...")
	const userIds: string[] = []
	for (const config of configs) {
		userIds.push(await upsertSeedUser(prisma, config))
	}

	console.log("Seeding lookup tables (upsert, nothing deleted)...")
	await seedLookups(prisma)
	const ref = await loadLookupRefs(prisma)

	console.log("Resetting and seeding transactional data...")
	await prisma.$transaction(
		async (tx) => {
			await wipeTransactionalData(tx)

			for (const [index, userId] of userIds.entries()) {
				console.log(` ${configs[index].label}:`)
				// The first user keeps the fixture ids; later users get derived ids
				// so the primary keys do not collide.
				const idFor: IdFor =
					index === 0 ? (id) => id : (id) => scopedId(userId, id)

				// Parents first (foreign keys).
				const periodId = await seedBudgetPeriods(tx, userId, idFor)
				const ctx: SeedContext = { ref, periodId, userId, idFor }
				await seedInstallmentGroups(tx, ctx)
				await seedRecurringExpenses(tx, ctx)
				await seedExpenses(tx, ctx)
				await seedIncomes(tx, ctx)
				await seedBudgetEnvelopes(tx, ctx)
			}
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
