export abstract class HealthRepository {
	// Resolves when the database answers a trivial query, rejects otherwise
	abstract ping(): Promise<void>
}
