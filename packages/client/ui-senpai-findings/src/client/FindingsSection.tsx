/**
 * Findings settings section: a live, read-only view of the current Senpai
 * engagement over `@pentest-harness/dsh-host-senpai-findings`'s
 * `/senpai/api/state` route — engagement metadata, severity cards that
 * filter the findings table, a detail pane (reproduction, remediation,
 * references, hashed evidence downloads), and the audit timeline. Polls on a
 * fixed interval; all state is component-local viewing state (selection,
 * filter), matching the plugin-inventory settings tab's precedent for a
 * lazy-render, poll-on-mount Settings page.
 */

import { useEffect, useMemo, useState, type ReactNode } from 'react'
import type { InjectFace, PropsRuntime } from '@pentest-harness/dsh-client-ui-slots'
import type { SenpaiFindingsKey } from './locales.ts'
import { SEVERITIES, type SenpaiFinding, type SenpaiState, type Severity } from './types.ts'
import css from './FindingsSection.module.css'

/** Render one audit-entry extra field's value for the timeline summary. */
function stringifyAuditValue(value: unknown): string {
  if (value === null || typeof value === 'object') return JSON.stringify(value)
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') return value.toString()
  return JSON.stringify(value)
}

/** Registration-side face used by the section. */
export interface FindingsSectionInjected {
  /** Fetch the current `.senpai/` state snapshot. */
  fetchState: () => Promise<SenpaiState>
  /** Translate a key in this plugin's `settings.senpaiFindings` namespace. */
  t: (key: SenpaiFindingsKey) => string
}

/** Full component props assembled by the Settings slot renderer. */
export type FindingsSectionProps =
  PropsRuntime<'settings.section'>
  & InjectFace<FindingsSectionInjected>

type ViewState =
  | { readonly status: 'loading' }
  | { readonly status: 'error' }
  | { readonly status: 'ready'; readonly state: SenpaiState }

const POLL_MS = 4000

const SEVERITY_LABEL_KEY = {
  critical: 'severityCritical',
  high: 'severityHigh',
  medium: 'severityMedium',
  low: 'severityLow',
  info: 'severityInfo',
} as const satisfies Record<Severity, SenpaiFindingsKey>

/** One colored severity badge. */
function SeverityBadge({ severity, t }: { severity: Severity; t: FindingsSectionProps['t'] }): ReactNode {
  return (
    <span
      className={css.badge}
      style={{
        color: `var(--dsw-alias-severity-${severity})`,
        borderColor: `var(--dsw-alias-severity-${severity})`,
      }}
    >
      {t(SEVERITY_LABEL_KEY[severity])}
    </span>
  )
}

/** One labeled block of multi-line text; renders nothing when `value` is empty. */
function TextBlock({ label, value, mono = false }: { label: string; value: string; mono?: boolean }): ReactNode {
  if (value.length === 0) return null
  return (
    <div className={css.block}>
      <h4>{label}</h4>
      {mono ? <pre>{value}</pre> : <p>{value}</p>}
    </div>
  )
}

/** Render the Findings settings section. */
export function FindingsSection({ fetchState, t }: FindingsSectionProps): ReactNode {
  const [request, setRequest] = useState(0)
  const [filter, setFilter] = useState<Severity | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [state, setState] = useState<ViewState>({ status: 'loading' })

  useEffect(() => {
    let current = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const tick = (): void => {
      void fetchState().then(
        (snapshot) => {
          if (!current) return
          setState({ status: 'ready', state: snapshot })
          timer = setTimeout(tick, POLL_MS)
        },
        () => {
          if (!current) return
          setState({ status: 'error' })
        },
      )
    }
    tick()
    return () => { current = false; if (timer !== undefined) clearTimeout(timer) }
    // `request` is a manual-retry nonce: bumping it restarts the poll loop.
  }, [fetchState, request])

  const findings = state.status === 'ready' ? state.state.findings : []
  const counts = useMemo(() => {
    const byId = new Map<Severity, number>(SEVERITIES.map(s => [s, 0]))
    for (const f of findings) byId.set(f.severity, (byId.get(f.severity) ?? 0) + 1)
    return byId
  }, [findings])

  const rows = useMemo(() => {
    const filtered = filter === null ? findings : findings.filter(f => f.severity === filter)
    return [...filtered].sort((a, b) => {
      const bySeverity = SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity)
      if (bySeverity !== 0) return bySeverity
      return (b.cvss ?? 0) - (a.cvss ?? 0)
    })
  }, [findings, filter])

  useEffect(() => {
    if (selected !== null && !rows.some(f => f.id === selected)) setSelected(null)
  }, [rows, selected])

  const detail: SenpaiFinding | undefined = rows.find(f => f.id === selected)

  const retry = (): void => {
    setState({ status: 'loading' })
    setRequest(value => value + 1)
  }

  return (
    <div className={css.section} aria-busy={state.status === 'loading'}>
      <p className={css.intro}>{t('intro')}</p>

      {state.status === 'loading' ? <p className={css.status}>{t('loading')}</p> : null}
      {state.status === 'error' ? (
        <div className={css.failure}>
          <p role="alert">{t('error')}</p>
          <button type="button" onClick={retry}>{t('retry')}</button>
        </div>
      ) : null}

      {state.status === 'ready' ? (
        <>
          {state.state.engagement === null ? (
            <p className={css.status}>{t('noEngagement')}</p>
          ) : (
            <dl className={css.engagement}>
              <div><dt>{t('scope')}</dt><dd>{state.state.engagement.scope.join(', ') || '—'}</dd></div>
              <div><dt>{t('outOfScope')}</dt><dd>{state.state.engagement.outOfScope.join(', ') || '—'}</dd></div>
              <div><dt>{t('tester')}</dt><dd>{state.state.engagement.tester || '—'}</dd></div>
              <div><dt>{t('authorization')}</dt><dd>{state.state.engagement.authorization || '—'}</dd></div>
              <div><dt>{t('started')}</dt><dd>{new Date(state.state.engagement.startedAt).toLocaleString()}</dd></div>
            </dl>
          )}

          <div className={css.cards}>
            {SEVERITIES.map((severity) => {
              const on = filter === severity
              return (
                <button
                  key={severity}
                  type="button"
                  className={on ? `${css.card} ${css.cardOn}` : css.card}
                  aria-pressed={on}
                  onClick={() => { setFilter(current => current === severity ? null : severity) }}
                >
                  <span className={css.cardLabel}>
                    <span className={css.chip} style={{ background: `var(--dsw-alias-severity-${severity})` }} />
                    {t(SEVERITY_LABEL_KEY[severity])}
                  </span>
                  <span className={css.cardCount}>{counts.get(severity)}</span>
                </button>
              )
            })}
          </div>

          <div className={css.grid}>
            <div className={css.panel}>
              <h3 className={css.panelHeading}>{t('title')} ({rows.length})</h3>
              {rows.length === 0 ? (
                <p className={css.status}>{t('empty')}</p>
              ) : (
                <table className={css.table}>
                  <thead>
                    <tr>
                      <th>{t('columnId')}</th>
                      <th>{t('columnSeverity')}</th>
                      <th>{t('columnTitle')}</th>
                      <th>{t('columnCvss')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((finding) => {
                      const isSelected = selected === finding.id
                      return (
                        <tr
                          key={finding.id}
                          className={isSelected ? `${css.row} ${css.rowSelected}` : css.row}
                          onClick={() => { setSelected(current => current === finding.id ? null : finding.id) }}
                        >
                          <td>{finding.id}</td>
                          <td><SeverityBadge severity={finding.severity} t={t} /></td>
                          <td>
                            {finding.title}
                            {finding.target.length > 0 ? <span className={css.rowTarget}>{finding.target}</span> : null}
                          </td>
                          <td>{finding.cvss ?? '—'}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              )}
            </div>

            <div className={css.panel}>
              <h3 className={css.panelHeading}>{t('title')}</h3>
              {detail === undefined ? (
                <p className={css.status}>{t('selectFinding')}</p>
              ) : (
                <div className={css.detail}>
                  <h3>{detail.id} · {detail.title}</h3>
                  <dl className={css.kv}>
                    <dt>{t('columnSeverity')}</dt>
                    <dd><SeverityBadge severity={detail.severity} t={t} /> {detail.status}</dd>
                    <dt>{t('columnCvss')}</dt>
                    <dd>{detail.cvss ?? '—'}{detail.cvssVector !== null ? ` ${detail.cvssVector}` : ''}</dd>
                    <dt>{t('target')}</dt>
                    <dd>{detail.target || '—'}</dd>
                    <dt>{t('cwe')}</dt>
                    <dd>{detail.cwe ?? '—'}</dd>
                  </dl>
                  <TextBlock label={t('description')} value={detail.description} />
                  <TextBlock label={t('impact')} value={detail.impact} />
                  <TextBlock label={t('reproduction')} value={detail.reproduction} mono />
                  <TextBlock label={t('remediation')} value={detail.remediation} />
                  {detail.references.length > 0 ? (
                    <div className={css.block}>
                      <h4>{t('references')}</h4>
                      {detail.references.map(ref => (
                        <p key={ref}><a href={ref} target="_blank" rel="noreferrer">{ref}</a></p>
                      ))}
                    </div>
                  ) : null}
                  {detail.evidence.length > 0 ? (
                    <div className={css.block}>
                      <h4>{t('evidence')}</h4>
                      {detail.evidence.map(item => (
                        <div className={css.evidenceRow} key={item.file}>
                          <a href={`/${item.file}`}>{item.file.replace(/^evidence\//, '')}</a>
                          <code>sha256:{item.sha256.slice(0, 12)}…</code>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>
              )}
            </div>
          </div>

          <div className={css.panel}>
            <h3 className={css.panelHeading}>{t('auditTimeline')}</h3>
            {state.state.audit.length === 0 ? (
              <p className={css.status}>{t('noAudit')}</p>
            ) : (
              <div className={css.timeline}>
                {state.state.audit.map((entry, index) => {
                  const { time, type, ...rest } = entry
                  const summary = Object.entries(rest)
                    .filter(([, value]) => value !== null && value !== '')
                    .map(([key, value]) => `${key}=${stringifyAuditValue(value)}`)
                    .join('  ')
                  return (
                    <div className={css.timelineRow} key={`${time}-${String(index)}`}>
                      <span className={css.timelineTime}>{new Date(time).toLocaleTimeString()}</span>
                      <span><span className={css.timelineType}>{type}</span> {summary}</span>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </>
      ) : null}
    </div>
  )
}
