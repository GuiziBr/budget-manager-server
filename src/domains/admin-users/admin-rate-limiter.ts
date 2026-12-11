// Fixed-window, in-memory limiter keyed by caller. Enough for a handful of
// owner-only routes on a single instance; it also slows key guessing.
export class FixedWindowRateLimiter {
	private readonly hits = new Map<string, { count: number; resetAt: number }>()

	constructor(
		private readonly max: number,
		private readonly windowMs: number
	) {}

	/** Returns true when the call is allowed. */
	allow(key: string, now = Date.now()): boolean {
		for (const [k, entry] of this.hits) {
			if (entry.resetAt <= now) this.hits.delete(k)
		}
		const entry = this.hits.get(key)
		if (!entry) {
			this.hits.set(key, { count: 1, resetAt: now + this.windowMs })
			return true
		}
		entry.count += 1
		return entry.count <= this.max
	}
}
