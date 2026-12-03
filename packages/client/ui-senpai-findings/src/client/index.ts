/**
 * Senpai Findings settings section, browser half: registers a `settings.section`
 * occupant polling `@pentest-harness/dsh-host-senpai-findings`'s
 * `/senpai/api/state` route directly (same-origin `fetch`, no Remote/Typert
 * wiring — the route is a plain `webServer`-registered GET endpoint, not a
 * Cordis service), and renders severity cards, a findings table, a detail
 * pane, and the audit timeline.
 */
import type { ClientContext } from '@pentest-harness/dsh-client-runtime/client'
// Type-only: pulls the shell's SlotMap merge (the 'settings.section' entry).
import type {} from '@pentest-harness/dsh-client-ui-settings/client'
// Type-only: pulls the locale plugin's Context merge (ctx.locale).
import type {} from '@pentest-harness/dsh-client-locale/client'
import { FindingsSection } from './FindingsSection.tsx'
import type { FindingsSectionInjected } from './FindingsSection.tsx'
import type { SenpaiState } from './types.ts'
import { en, zh, type SenpaiFindingsKey } from './locales.ts'

export type { FindingsSectionInjected, FindingsSectionProps } from './FindingsSection.tsx'
export type { SenpaiFindingsKey } from './locales.ts'
export type { SenpaiEngagement, SenpaiEvidence, SenpaiFinding, SenpaiState, Severity } from './types.ts'
export { SEVERITIES } from './types.ts'

declare module '@pentest-harness/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** Findings settings section copy. */
    'settings.senpaiFindings': SenpaiFindingsKey
  }
}

/** Dictionary namespace owned by this plugin. */
const NS = 'settings.senpaiFindings'

/** Required services (cordis fiber inject). */
export const inject = ['slots', 'locale']

/**
 * Fetch and parse the `/senpai/api/state` snapshot.
 * @returns the parsed snapshot.
 * @throws when the request fails or the response is not OK.
 */
async function fetchState(): Promise<SenpaiState> {
  const response = await fetch('/senpai/api/state', { cache: 'no-store' })
  if (!response.ok) throw new Error(`senpai findings: /senpai/api/state responded ${String(response.status)}`)
  return await response.json() as SenpaiState
}

/**
 * Register the `settings` dictionaries and the Findings section once the
 * `settings.section` declaration is on the ledger.
 * @param ctx - client root context.
 */
export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'ui-senpai-findings: dictionaries')

  const t = ctx.locale.bind(NS) as (key: SenpaiFindingsKey) => string
  const injected = (): FindingsSectionInjected => ({ fetchState, t })

  ctx.slots.inject('settings.section', () => ctx.slots.register({
    name: 'settings.section',
    id: 'senpai-findings',
    order: 15,
    label: () => t('nav'),
    inject: injected,
  }, FindingsSection))
}
