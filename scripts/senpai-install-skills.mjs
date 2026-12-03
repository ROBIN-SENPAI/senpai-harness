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
for (const e of readdirSync(src, { withFileTypes: true })) {
  if (e.isDirectory() && e.name.startsWith('senpai-')) install(join(src, e.name), e.name)
}
// claude-red is nested as <category>/<skill>/SKILL.md; each skill is installed flat.
const red = join(src, 'claude-red')
if (existsSync(red)) {
  for (const cat of readdirSync(red, { withFileTypes: true }).filter(e => e.isDirectory())) {
    for (const skill of readdirSync(join(red, cat.name), { withFileTypes: true }).filter(e => e.isDirectory())) {
      if (existsSync(join(red, cat.name, skill.name, 'SKILL.md'))) install(join(red, cat.name, skill.name), skill.name)
    }
  }
}
console.log(`Installed ${n} Senpai skills into ${dest}`)
console.log(`Toolkit: node ${toolkit}`)
