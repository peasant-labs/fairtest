// @ts-check

// Fairtest package isolation and optional-peer boundary guard.
// Proves the published package keeps core, host-contract, evidence, bridge, and
// capture completely free of browser/DOM/runner/endpoint leakage and optional
// Playwright/axe peers, while confiding Playwright + axe imports strictly to
// src/journey/assertions.mjs (plus re-export in src/journey/index.mjs).

import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { basename, join, sep } from 'node:path'
import { describe, it } from 'node:test'
import { assertExactFields, assertWithinRoot, isAllowedImport } from '../src/core/index.mjs'

const PKG_ROOT_URL = new URL('..', import.meta.url)
const SRC_ROOT_URL = new URL('../src/', import.meta.url)
const MANIFEST = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
const DECLARED_DEPS = new Set(Object.keys(MANIFEST.dependencies ?? {}))
const NEUTRAL_DIRS = ['core', 'host-contract', 'evidence', 'bridge', 'capture']
const OPTIONAL_PEERS = ['@playwright/test', '@axe-core/playwright']
const BROWSER_ABSENT = ['playwright', 'puppeteer-core', 'jsdom', '@playwright/test', '@axe-core/playwright', 'agent-browser']

const FORBIDDEN_PATTERNS = [
  { name: 'page-global', pattern: /\b(window|navigator|globalThis)\b/ },
  { name: 'live-document', pattern: /\bdocument\s*\.\s*(createElement|querySelector|querySelectorAll|getElementById|body|head|documentElement|addEventListener|cookie|title|write|location)\b/ },
  { name: 'runner-name', pattern: /playwright|puppeteer|jsdom|storybook|agent-browser/i },
  { name: 'scheme-address', pattern: /https?:\/\/|localhost|127\.0\.0\.1/ },
  { name: 'app-selector-inuse', pattern: /#inuse/ },
  { name: 'app-theme-attribute', pattern: /\[data-theme/ },
]

/** @returns {{ file: string, text: string }[]} */
function neutralSources() {
  /** @type {{ file: string, text: string }[]} */
  const entries = [{ file: 'src/index.mjs', text: readFileSync(new URL('index.mjs', SRC_ROOT_URL), 'utf8') }]
  for (const dir of NEUTRAL_DIRS) {
    const dirUrl = new URL(`${dir}/`, SRC_ROOT_URL)
    for (const name of readdirSync(dirUrl).filter((entry) => entry.endsWith('.mjs')).sort()) {
      entries.push({ file: `src/${dir}/${name}`, text: readFileSync(new URL(name, dirUrl), 'utf8') })
    }
  }
  return entries
}

/** @param {string} text */
function stripComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '')
}

/** @param {string} text */
function staticSpecifiers(text) {
  const code = stripComments(text)
  const found = []
  for (const match of code.matchAll(/(?:import|export)[^'"]*from\s*['"]([^'"]+)['"]/g)) found.push(match[1])
  for (const match of code.matchAll(/^\s*import\s*['"]([^'"]+)['"]/gm)) found.push(match[1])
  return found
}

describe('fairtest package surface and isolation', () => {
  it('publishes @peasant-labs/fairtest with public access, yaml-only runtime deps, and optional Playwright/axe peers', () => {
    assert.equal(MANIFEST.name, '@peasant-labs/fairtest')
    assert.equal(MANIFEST.private, false)
    assert.equal(MANIFEST.type, 'module')
    assert.equal(MANIFEST.publishConfig?.access, 'public')
    assert.deepEqual(Object.keys(MANIFEST.dependencies ?? {}), ['yaml'])
    for (const peer of OPTIONAL_PEERS) {
      assert.ok(peer in (MANIFEST.peerDependencies ?? {}), `peerDependencies must declare ${peer}`)
      assert.equal(MANIFEST.peerDependenciesMeta?.[peer]?.optional, true, `${peer} must remain optional`)
    }
    for (const subpath of ['.', './core', './host-contract', './evidence', './bridge', './bridge/local', './bridge/process', './capture', './journey', './journey/assertions', './journey/determinism', './journey/determinism-constants', './product', './product/view', './product/proof', './product/accessibility', './product/provenance', './product/producer']) {
      assert.ok(subpath in (MANIFEST.exports ?? {}), `exports map must expose ${subpath}`)
    }
  })

  it('keeps neutral modules free of browser, runner, endpoint, and app leakage', () => {
    const ALLOWED_REL_PREFIXES = ['./core/', './host-contract/', './evidence/', '../core/', '../host-contract/', '../evidence/', '../bridge/', '../capture/', './']
    for (const { file, text } of neutralSources()) {
      const code = stripComments(text)
      assert.ok(!code.includes('require('), `${file}: require() is forbidden`)
      assert.ok(!/\bimport\s*\(/.test(code), `${file}: dynamic import() is forbidden`)
      for (const specifier of staticSpecifiers(text)) {
        if (specifier.startsWith('node:')) continue
        if (specifier.startsWith('./') || specifier.startsWith('../')) {
          assert.ok(ALLOWED_REL_PREFIXES.some((prefix) => specifier.startsWith(prefix)), `${file}: relative import ${JSON.stringify(specifier)} leaves neutral src tree`)
          continue
        }
        const pkgRoot = specifier.startsWith('@') ? specifier.split('/').slice(0, 2).join('/') : specifier.split('/')[0]
        assert.ok(DECLARED_DEPS.has(pkgRoot), `${file}: undeclared dependency ${JSON.stringify(specifier)}`)
      }
      for (const { name, pattern } of FORBIDDEN_PATTERNS) {
        assert.ok(!pattern.test(text), `${file}: matched forbidden pattern ${name}`)
      }
    }
  })

  it('confines Playwright and axe imports strictly to src/journey/assertions.mjs and keeps product modules app-agnostic', () => {
    for (const file of ['determinism.mjs', 'determinism-constants.mjs']) {
      const text = readFileSync(new URL(`journey/${file}`, SRC_ROOT_URL), 'utf8')
      for (const specifier of staticSpecifiers(text)) {
        assert.ok(specifier.startsWith('./') || specifier.startsWith('node:'), `src/journey/${file}: unexpected bare import ${JSON.stringify(specifier)}`)
      }
    }
    const productDir = new URL('product/', SRC_ROOT_URL)
    for (const name of readdirSync(productDir).filter((entry) => entry.endsWith('.mjs')).sort()) {
      const text = readFileSync(new URL(name, productDir), 'utf8')
      for (const specifier of staticSpecifiers(text)) {
        assert.ok(specifier.startsWith('./') || specifier.startsWith('../') || specifier.startsWith('node:'), `src/product/${name}: unexpected bare import ${JSON.stringify(specifier)}`)
      }
      assert.ok(!/#inuse|\.iu-|fairtrade-graph-product|peasant sections|fairtrade worktree/i.test(text), `src/product/${name}: contains app-specific literal`)
      if (!['accessibility.mjs', 'producer.mjs', 'index.mjs'].includes(name)) {
        assert.ok(!/assertions\.mjs/.test(text), `src/product/${name}: peer-free product module must not reach journey/assertions.mjs`)
      }
    }
    const assertionsText = readFileSync(new URL('journey/assertions.mjs', SRC_ROOT_URL), 'utf8')
    const assertionBare = staticSpecifiers(assertionsText).filter((s) => !s.startsWith('.') && !s.startsWith('node:'))
    assert.deepEqual(assertionBare.sort(), [...OPTIONAL_PEERS].sort())
  })

  it('rejects undeclared bare imports, containment escapes, and leaked fields', () => {
    for (const missing of BROWSER_ABSENT) {
      assert.equal(isAllowedImport(missing, [...DECLARED_DEPS]), false)
    }
    assert.equal(isAllowedImport('yaml', [...DECLARED_DEPS]), true)
    assert.throws(() => assertWithinRoot('/scope/packages/other.mjs', '/scope/packages/fairtest'), /escapes its root.*repair:/s)
    assert.throws(() => assertExactFields({ alpha: 'x', window: 'y' }, ['alpha'], 'probe', 'case.value'), /window.*at path.*repair:/s)
  })
})

describe('fairtest external-root isolation proof', () => {
  it('runs root, core, host-contract, evidence, bridge, capture, and determinism from a temporary root with browser peers absent', () => {
    const external = mkdtempSync(join(tmpdir(), 'fairtest-isolation-external-'))
    try {
      mkdirSync(join(external, 'src', 'journey'), { recursive: true })
      mkdirSync(join(external, 'src', 'product'), { recursive: true })
      copyFileSync(new URL('index.mjs', SRC_ROOT_URL), join(external, 'src', 'index.mjs'))
      for (const dir of NEUTRAL_DIRS) {
        mkdirSync(join(external, 'src', dir), { recursive: true })
        const dirUrl = new URL(`${dir}/`, SRC_ROOT_URL)
        for (const name of readdirSync(dirUrl).filter((entry) => entry.endsWith('.mjs')).sort()) {
          copyFileSync(new URL(name, dirUrl), join(external, 'src', dir, basename(name)))
        }
      }
      for (const file of ['determinism.mjs', 'determinism-constants.mjs']) {
        copyFileSync(new URL(`journey/${file}`, SRC_ROOT_URL), join(external, 'src', 'journey', file))
      }
      for (const file of ['dom-probes.mjs', 'view.mjs', 'proof.mjs', 'provenance.mjs']) {
        copyFileSync(new URL(`product/${file}`, SRC_ROOT_URL), join(external, 'src', 'product', file))
      }

      mkdirSync(join(external, 'node_modules'), { recursive: true })
      const realYaml = new URL('node_modules/yaml/', PKG_ROOT_URL)
      symlinkSync(realpathSync(realYaml), join(external, 'node_modules', 'yaml'), 'dir')

      const scoped = createRequire(join(external, 'probe.mjs'))
      for (const missing of BROWSER_ABSENT) {
        assert.throws(() => scoped.resolve(missing), /Cannot find module/, `${missing} must not resolve from the external root`)
      }

      const smokePath = join(external, 'smoke.mjs')
      writeFileSync(
        smokePath,
        [
          "import { realpathSync } from 'node:fs'",
          "import { sep } from 'node:path'",
          "import * as pkg from './src/index.mjs'",
          "import * as bridge from './src/bridge/index.mjs'",
          "import * as capture from './src/capture/index.mjs'",
          "import * as determinism from './src/journey/determinism.mjs'",
          "import * as productView from './src/product/view.mjs'",
          "import * as productProof from './src/product/proof.mjs'",
          "import * as productProvenance from './src/product/provenance.mjs'",
          "const policy = pkg.createMeasurementPolicy({ version: 1, minBytes: 2, minDistinct: 1, minFraction: 0 })",
          "if (!pkg.evaluateMeasurement({ bytes: 2, distinct: 1, fraction: 0 }, policy).pass) throw new Error('policy failed')",
          "const target = pkg.validateTargetDeclaration({ kind: 'product', identity: { kind: 'product', id: 'product-a', createdAtMs: 1000 }, capabilities: [...pkg.PRODUCT_REQUIRED_CAPABILITIES], fixtures: ['fixture-a'], actions: [] }, 'smoke')",
          "if (target.kind !== 'product') throw new Error('target failed')",
          "const localDecl = bridge.createLocalBridgeDeclaration({ purpose: 'local', runId: 'run-1', invocationId: 'inv-1', project: 'demo', targetId: 'product-a', createdAtMs: 1000 }, [...pkg.BRIDGE_REQUIRED_CAPABILITIES])",
          "if (localDecl.kind !== 'local') throw new Error('bridge failed')",
          "const cap = capture.createCaptureRecord({ state: 'ready', surface: 'demo', kind: 'product', width: 1280, theme: 'dark', observedTheme: 'dark', observedAtMs: 1000, servedAssets: [{ asset: 'index.html', sha256: '01'.repeat(32) }], targets: [{ target: 'shell', kind: 'surface', selector: 'main', read: null, contrast: null, shot: { file: 'shots/shell.png', sha256: '02'.repeat(32) }, unshootable: null }] })",
          "if (cap.state !== 'ready') throw new Error('capture failed')",
          "if (typeof determinism.installDeterminism !== 'function') throw new Error('determinism failed')",
          "if (typeof productView.assertProductActiveViewMounted !== 'function') throw new Error('productView failed')",
          "if (productProof.normalizeRenderedTheme(null) !== 'dark') throw new Error('productProof failed')",
          "if (productProvenance.PRODUCT_ARTIFACT_CLASSES.length !== 6) throw new Error('productProvenance failed')",
          "const here = realpathSync(new URL('./src/index.mjs', import.meta.url))",
          "const root = realpathSync(new URL('.', import.meta.url))",
          "if (!here.startsWith(root + sep)) throw new Error('resolved outside external root')",
          "console.log(JSON.stringify({ ok: true, here }))",
          '',
        ].join('\n'),
      )
      const stdout = execFileSync('node', [smokePath], { cwd: external, encoding: 'utf8' })
      const receipt = JSON.parse(/** @type {string} */ (stdout.trim().split('\n').at(-1)))
      assert.equal(receipt.ok, true)
      assert.ok(receipt.here.startsWith(realpathSync(external) + sep))
    } finally {
      rmSync(external, { recursive: true, force: true })
    }
  })
})
