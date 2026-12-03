#!/usr/bin/env node
/**
 * senpai — friendly launcher alias for `dsh`. Typing `senpai` alone boots the
 * web profile directly, the same as `dsh web`. Any arguments that do not
 * already select a profile or subcommand (`--profile`, `plugin`, `web`,
 * `-h`/`--help`, `-V`/`--version`) are treated as web-profile arguments, so
 * `senpai --no-open` and `senpai --port 4000` work like `dsh web --no-open`/
 * `dsh web --port 4000`; `senpai --profile headless "..."` and
 * `senpai plugin --profile x add y` forward unchanged, exactly as their `dsh`
 * equivalents. Kept as its own thin entry rather than a `dsh` behavior
 * change, so `dsh` with no arguments still errors as every existing `dsh`
 * test and doc expects.
 * @module @pentest-harness/dsh/bin-senpai
 */

/* v8 ignore file -- built-bin acceptance exercises this self-executing dispatch, like bin.ts. */

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { loadLayeredEnv } from '@pentest-harness/dsh-app-boot'
import { parseDshArgs } from './args.ts'

/** This app's version, read from its checked-in package.json. */
function readVersion(): string {
  const manifest = JSON.parse(
    readFileSync(fileURLToPath(new URL('../package.json', import.meta.url)), 'utf8'),
  ) as { version?: unknown }
  return typeof manifest.version === 'string' ? manifest.version : '0.0.0'
}

// Only these first tokens already pick a profile or subcommand; anything else
// (including no arguments at all) implicitly means "boot the web profile".
const EXPLICIT_FIRST_TOKENS = new Set(['web', 'plugin', '--profile', '-h', '--help', '-V', '--version'])
const argv = process.argv.slice(2)
const effectiveArgv = argv.length > 0 && EXPLICIT_FIRST_TOKENS.has(argv[0] ?? '') ? argv : ['web', ...argv]
const invocation = parseDshArgs(effectiveArgv, readVersion())

switch (invocation.mode) {
  case 'profile': {
    const { runProfile } = await import('./profile-boot.ts')
    await runProfile({
      environment: loadLayeredEnv('dsh'),
      profile: invocation.profile,
      patchFiles: invocation.patches,
      args: invocation.args,
    })
    break
  }
  case 'plugin': {
    const { runPlugin } = await import('./plugin.ts')
    process.exit(runPlugin(invocation.profile, invocation.args))
    break
  }
  case 'dump-config': {
    const { runDumpConfig } = await import('./dump-config.ts')
    runDumpConfig(invocation.profile, invocation.defaultOnly, invocation.patches)
    break
  }
  default:
    invocation satisfies never
    throw new Error(`senpai: unhandled invocation mode ${JSON.stringify(invocation)}`)
}
