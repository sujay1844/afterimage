/** How much each key may use within a stretch of time. */
export class Budget {
  private readonly limit: number
  private readonly period: number
  private readonly used = new Map<string, number>()
  private endsAt = 0

  constructor(limit: number, period: number) {
    this.limit = limit
    this.period = period
  }

  /** Whether there was enough left. */
  spend(key: string, amount = 1): boolean {
    const now = Date.now()
    if (now >= this.endsAt) {
      this.used.clear()
      this.endsAt = now + this.period
    }
    const total = (this.used.get(key) ?? 0) + amount
    if (total > this.limit) return false
    this.used.set(key, total)
    return true
  }
}
