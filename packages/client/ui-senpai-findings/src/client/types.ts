/** Wire shapes served by `@pentest-harness/dsh-host-senpai-findings`'s `/senpai/api/state` route. */

/** Known severity levels, ordered most to least severe. */
export const SEVERITIES = ['critical', 'high', 'medium', 'low', 'info'] as const

/** One severity level. */
export type Severity = typeof SEVERITIES[number]

/** One evidence item attached to a finding. */
export interface SenpaiEvidence {
  readonly file: string
  readonly sha256: string
  readonly bytes: number
  readonly addedAt: string
}

/** One recorded finding. */
export interface SenpaiFinding {
  readonly id: string
  readonly title: string
  readonly severity: Severity
  readonly cvss: number | null
  readonly cvssVector: string | null
  readonly status: string
  readonly target: string
  readonly description: string
  readonly impact: string
  readonly reproduction: string
  readonly remediation: string
  readonly references: readonly string[]
  readonly cwe: string | null
  readonly evidence: readonly SenpaiEvidence[]
  readonly createdAt: string
  readonly updatedAt: string
}

/** Engagement metadata, or null before `senpai init` has run. */
export interface SenpaiEngagement {
  readonly name: string
  readonly client: string
  readonly tester: string
  readonly scope: readonly string[]
  readonly outOfScope: readonly string[]
  readonly authorization: string
  readonly startedAt: string
}

/** One append-only audit-log entry; shape varies by `type`. */
export interface SenpaiAuditEntry {
  readonly time: string
  readonly type: string
  readonly [key: string]: unknown
}

/** The full `/senpai/api/state` snapshot. */
export interface SenpaiState {
  readonly engagement: SenpaiEngagement | null
  readonly findings: readonly SenpaiFinding[]
  readonly audit: readonly SenpaiAuditEntry[]
  readonly generatedAt: string
}
