export abstract class EnvelopeSpendUserRepository {
	/**
	 * Returns the id the external expense server knows the user by
	 * (`users.external_user_id`), or null when the user has no mapping.
	 */
	abstract findExternalUserId(userId: string): Promise<string | null>
}
