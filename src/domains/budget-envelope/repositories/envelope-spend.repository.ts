export abstract class EnvelopeSpendRepository {
	/**
	 * Returns the amount spent in the month by the given external user for
	 * every envelope category, keyed by category id, in currency units (not
	 * cents). Throws when the spend source is unavailable.
	 */
	abstract findByMonth(
		externalUserId: string,
		year: number,
		month: number
	): Promise<Map<string, number>>
}
