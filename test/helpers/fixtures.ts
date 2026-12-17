// Fixtures shared by the domain specs. Everything is named with the run id
// (see `name` in e2e-app.ts) so `purge` removes it afterwards.
import { as, body, name } from "./e2e-app"

type Caller = ReturnType<typeof as>

export async function createLookups(boss: Caller, tag: string) {
	const make = async (path: string, payload: object) => {
		const res = await boss("POST", path, payload)
		if (res.status !== 201) throw new Error(`${path} -> ${res.status}`)
		return (await body<{ id: string }>(res)).id
	}
	return {
		envelopeCategory: await make("/categories", {
			name: name(`${tag} envelope cat`),
			hasBudgetEnvelope: true
		}),
		plainCategory: await make("/categories", {
			name: name(`${tag} plain cat`),
			hasBudgetEnvelope: false
		}),
		cash: await make("/payment-types", {
			name: name(`${tag} cash`),
			hasStatement: false
		}),
		card: await make("/payment-types", {
			name: name(`${tag} card`),
			hasStatement: true
		}),
		bank: await make("/banks", { name: name(`${tag} bank`) }),
		store: await make("/stores", { name: name(`${tag} store`) })
	}
}

export type Lookups = Awaited<ReturnType<typeof createLookups>>

export const iso = (d: Date) => d.toISOString().slice(0, 10)
export const addDays = (d: Date, days: number) =>
	new Date(d.getTime() + days * 86_400_000)
export const ym = (d: Date) => ({
	year: d.getUTCFullYear(),
	month: d.getUTCMonth() + 1
})
export const UNKNOWN_ID = "00000000-0000-4000-8000-000000000000"

export async function openPeriod(
	user: Caller,
	year: number,
	month: number
): Promise<string> {
	const res = await user("POST", "/budget-periods", { year, month })
	if (res.status !== 201)
		throw new Error(`period ${year}/${month} -> ${res.status}`)
	return (await body<{ id: string }>(res)).id
}
