import {
	type DateToken,
	type Db,
	loadJson,
	resolveDate,
	type SeedContext
} from "./helpers"

export async function seedInstallmentGroups(
	db: Db,
	{ userId, idFor }: SeedContext
) {
	const rows = loadJson<{
		id: string
		description: string
		amountPerInstallment: number
		totalInstallments: number
		paymentIntervalDays: number
		firstPurchasedAt: DateToken
	}>("installment-groups.json")
	await db.installmentGroup.createMany({
		data: rows.map((g) => ({
			...g,
			id: idFor(g.id),
			userId,
			firstPurchasedAt: resolveDate(g.firstPurchasedAt)
		}))
	})
	console.log(`  installment_groups: ${rows.length}`)
}
