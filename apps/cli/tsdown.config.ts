import { defineConfig } from 'tsdown'

/**
 * The dsh CLI ships two entries: both `bin` names in package.json. `bin.js` is
 * the `dsh` launcher; `bin-senpai.js` is the friendly `senpai` alias (no
 * arguments boots the web profile directly). The root tsdown builds only
 * `lib/types/index.js`, so this override points at the two `lib/types/bin*.js`
 * files instead; each entry's reachable mode modules bundle with it.
 * Declarations come from `tsc -b` (dts: false), matching every package.
 */
export default defineConfig({
  entry: ['lib/types/bin.js', 'lib/types/bin-senpai.js'],
  outDir: 'lib',
  format: ['esm'],
  platform: 'node',
  target: 'es2024',
  fixedExtension: false,
  dts: false,
  clean: false,
})
