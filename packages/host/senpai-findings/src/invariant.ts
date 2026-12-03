/**
 * Package-owned invariant companion for `@pentest-harness/dsh-host-senpai-findings`.
 * @module @pentest-harness/dsh-host-senpai-findings/invariant
 */

import type { Context } from '@pentest-harness/cordis'
import type { InvariantInstaller } from '@pentest-harness/dsh-invariants'

const PACKAGE_NAME = '@pentest-harness/dsh-host-senpai-findings'

/** Cordis companion plugin name. */
export const name = 'host-senpai-findings-invariant'
/** Service required before the companion can register. */
export const inject = ['invariants']

/**
 * No runtime invariant: the package owns two named `webServer` routes, whose
 * register/release symmetry the carrier's own duplicate-path guard already
 * covers (a collision throws at registration, not later).
 */
const install: InvariantInstaller = () => {}

/**
 * Register this package's invariant companion.
 * @param ctx - Cordis context carrying the invariant service.
 * @returns the installed registration's disposer after setup succeeds.
 */
export const apply = (ctx: Context): Promise<() => void> =>
  Promise.resolve(ctx.invariants.register(PACKAGE_NAME, install))
