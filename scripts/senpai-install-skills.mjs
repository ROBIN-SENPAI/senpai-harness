#!/usr/bin/env node
// Copies the Senpai skills into the user skill root (`$DSH_HOME/skills`, default
// `~/.dsh/skills`) so every session discovers them, and fills the toolkit path
// placeholder with this checkout's absolute path.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const src = join(repo, 'skills')
const dest = join(process.env.DSH_HOME || join(homedir(), '.dsh'), 'skills')
if (!existsSync(src)) { console.error(`skills folder not found: ${src}`); process.exit(1) }

const toolkit = join(repo, 'tools', 'senpai', 'senpai.mjs').replaceAll('\\', '/')
mkdirSync(dest, { recursive: true })
let n = 0
const install = (from, name) => {
  cpSync(from, join(dest, name), { recursive: true })
  const file = join(dest, name, 'SKILL.md')
  const text = readFileSync(file, 'utf8')
  .replaceAll('"<senpai-repo>/tools/senpai/senpai.mjs"', `"${toolkit}"`)
  .replaceAll('<senpai-repo>/tools/senpai/senpai.mjs', `"${toolkit}"`)
  writeFileSync(file, text)
  n++
}
// Every folder nesting depth is its own vendor layout (senpai-*/android-* sit
// directly in `skills/`, claude-red nests category/skill, ctf-skills nests one
// level), so walk the tree and install each directory that directly contains a
// SKILL.md, by its own folder name, without recursing further into it.
const walk = (dir) => {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (!e.isDirectory()) continue
    const sub = join(dir, e.name)
    if (existsSync(join(sub, 'SKILL.md'))) install(sub, e.name)
    else walk(sub)
  }
}
walk(src)
console.log(`Installed ${n} Senpai skills into ${dest}`)
console.log(`Toolkit: node ${toolkit}`)
