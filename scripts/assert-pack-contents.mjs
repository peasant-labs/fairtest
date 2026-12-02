#!/usr/bin/env node
// @ts-check
/* Pack-content assertion for @peasant-labs/fairtest.
 * Asserts the actual `npm pack --dry-run --json --ignore-scripts` file set
 * matches package.json exports and files, excludes tests/fixtures/workflows,
 * and keeps Playwright/axe strictly out of runtime dependencies. */
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))

const norm = (/** @type {string} */ value) => value.replace(/^\.\//, '')
const targets = new Set()
for (const entry of Object.values(pkg.exports ?? {})) {
  if (typeof entry === 'string') targets.add(norm(entry))
  else if (entry && typeof entry === 'object') {
    for (const value of Object.values(entry)) {
      if (typeof value === 'string') targets.add(norm(value))
    }
  }
}

let report
try {
  const out = execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], {
    cwd: ROOT,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  report = JSON.parse(out)[0]
} catch (err) {
  throw new Error(`pack-content assertion failed in scripts/assert-pack-contents.mjs: could not run \`npm pack --dry-run --json --ignore-scripts\` in ${ROOT}: ${err instanceof Error ? err.message : String(err)}`)
}

/** @type {Set<string>} */
const packed = new Set((report.files ?? []).map((/** @type {{ path: string }} */ entry) => entry.path))
/** @type {string[]} */
const problems = []

if (pkg.name !== '@peasant-labs/fairtest') problems.push(`package name drifted to ${JSON.stringify(pkg.name)}`)
if (pkg.private !== false) problems.push('package must set private: false')

const deps = Object.keys(pkg.dependencies ?? {}).sort()
if (JSON.stringify(deps) !== JSON.stringify(['yaml'])) {
  problems.push(`runtime dependencies drifted to ${JSON.stringify(deps)} (expected only ["yaml"])`)
}
for (const peer of ['@axe-core/playwright', '@playwright/test']) {
  if (!(peer in (pkg.peerDependencies ?? {}))) problems.push(`missing optional peerDependency ${peer}`)
  if (pkg.peerDependenciesMeta?.[peer]?.optional !== true) problems.push(`peerDependency ${peer} must stay optional: true`)
}

const missingTargets = [...targets].filter((target) => !packed.has(target))
if (missingTargets.length > 0) {
  problems.push(`exports targets absent from packed tarball: ${missingTargets.join(', ')}`)
}
for (const requiredMeta of ['package.json', 'README.md', 'LICENSE']) {
  if (!packed.has(requiredMeta)) problems.push(`missing required package file ${requiredMeta}`)
}

const forbiddenPrefixes = ['test/', 'testdata/', 'scripts/', '.github/']
const leakedPaths = [...packed].filter((filePath) => forbiddenPrefixes.some((prefix) => filePath.startsWith(prefix)))
if (leakedPaths.length > 0) {
  problems.push(`packed tarball contains development/test paths: ${leakedPaths.join(', ')}`)
}

if (problems.length > 0) {
  throw new Error([
    'pack-content assertion FAILED in scripts/assert-pack-contents.mjs:',
    ...problems.map((problem) => `  - ${problem}`),
  ].join('\n'))
}

console.log(`pack-content assertion passed: all ${targets.size} exports present in ${packed.size} packed files, yaml-only deps, zero leaked test/script/workflow paths.`)
