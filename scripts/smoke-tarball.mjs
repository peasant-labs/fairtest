#!/usr/bin/env node
// @ts-check
/* Isolated tarball smoke check for @peasant-labs/fairtest.
 * Packs the actual .tgz artifact, installs/extracts it into an isolated scratch
 * tree with only `yaml` present (no Playwright or axe), proves all neutral
 * entrypoints and determinism helpers import and execute cleanly while ./journey
 * refuses cleanly on the missing peer, then adds minimal peer doubles and proves
 * @peasant-labs/fairtest/journey and ./journey/assertions load and run. */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const scratch = mkdtempSync(join(tmpdir(), 'fairtest-tarball-smoke-'))

try {
  const packedJson = execFileSync('npm', ['pack', '--pack-destination', scratch, '--json', '--ignore-scripts'], {
    cwd: ROOT,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  const [{ filename }] = JSON.parse(packedJson)
  const tarball = join(scratch, filename)

  const consumer = join(scratch, 'consumer')
  const pkgRoot = join(consumer, 'node_modules', '@peasant-labs', 'fairtest')
  mkdirSync(pkgRoot, { recursive: true })
  execFileSync('tar', ['-xzf', tarball, '-C', pkgRoot, '--strip-components=1'], { stdio: 'inherit' })

  const realYaml = realpathSync(join(ROOT, 'node_modules', 'yaml'))
  symlinkSync(realYaml, join(consumer, 'node_modules', 'yaml'), 'dir')

  writeFileSync(join(consumer, 'package.json'), '{"name":"fairtest-smoke-consumer","private":true,"type":"module"}\n')
  writeFileSync(
    join(consumer, 'smoke-neutral.mjs'),
    [
      "import assert from 'node:assert/strict'",
      "import * as root from '@peasant-labs/fairtest'",
      "import * as core from '@peasant-labs/fairtest/core'",
      "import * as contract from '@peasant-labs/fairtest/host-contract'",
      "import * as evidence from '@peasant-labs/fairtest/evidence'",
      "import * as bridge from '@peasant-labs/fairtest/bridge'",
      "import * as localBridge from '@peasant-labs/fairtest/bridge/local'",
      "import * as processBridge from '@peasant-labs/fairtest/bridge/process'",
      "import * as capture from '@peasant-labs/fairtest/capture'",
      "import * as determinism from '@peasant-labs/fairtest/journey/determinism'",
      "import * as constants from '@peasant-labs/fairtest/journey/determinism-constants'",
      "import * as productView from '@peasant-labs/fairtest/product/view'",
      "import * as productProof from '@peasant-labs/fairtest/product/proof'",
      "import * as productProvenance from '@peasant-labs/fairtest/product/provenance'",
      "assert.equal(typeof root.createIdentity, 'function')",
      "assert.equal(root.createIdentity, core.createIdentity)",
      "assert.equal(root.validateResolution, contract.validateResolution)",
      "assert.equal(root.verifyEvidenceRun, evidence.verifyEvidenceRun)",
      "assert.equal(bridge.createLocalBridgeDeclaration, localBridge.createLocalBridgeDeclaration)",
      "assert.equal(bridge.createProcessCleanupReceipt, processBridge.createProcessCleanupReceipt)",
      "assert.equal(typeof capture.createCaptureRecord, 'function')",
      "assert.equal(typeof determinism.installDeterminism, 'function')",
      "assert.equal(determinism.FROZEN_EPOCH_MS, constants.FROZEN_EPOCH_MS)",
      "assert.equal(typeof productView.assertProductActiveViewMounted, 'function')",
      "assert.equal(productProof.normalizeRenderedTheme(null), 'dark')",
      "assert.equal(productProvenance.PRODUCT_ARTIFACT_CLASSES.length, 6)",
      "await assert.rejects(() => import('@peasant-labs/fairtest/journey'), /ERR_MODULE_NOT_FOUND|Cannot find package/)",
      "await assert.rejects(() => import('@peasant-labs/fairtest/product'), /ERR_MODULE_NOT_FOUND|Cannot find package/)",
      "console.log('smoke-neutral: ok')",
      '',
    ].join('\n'),
  )
  const neutralOut = execFileSync('node', ['smoke-neutral.mjs'], { cwd: consumer, encoding: 'utf8' })
  assert.ok(neutralOut.includes('smoke-neutral: ok'))

  const pwDir = join(consumer, 'node_modules', '@playwright', 'test')
  const axeDir = join(consumer, 'node_modules', '@axe-core', 'playwright')
  mkdirSync(pwDir, { recursive: true })
  mkdirSync(axeDir, { recursive: true })
  writeFileSync(join(pwDir, 'package.json'), '{"name":"@playwright/test","type":"module","exports":"./index.mjs"}\n')
  writeFileSync(join(pwDir, 'index.mjs'), "export const expect = () => ({ toHaveAttribute: async () => {} })\n")
  writeFileSync(join(axeDir, 'package.json'), '{"name":"@axe-core/playwright","type":"module","exports":"./index.mjs"}\n')
  writeFileSync(join(axeDir, 'index.mjs'), "export class AxeBuilder {}\n")

  writeFileSync(
    join(consumer, 'smoke-journey.mjs'),
    [
      "import assert from 'node:assert/strict'",
      "import * as journey from '@peasant-labs/fairtest/journey'",
      "import * as assertions from '@peasant-labs/fairtest/journey/assertions'",
      "import * as product from '@peasant-labs/fairtest/product'",
      "assert.equal(journey.scanAxe, assertions.scanAxe)",
      "assert.equal(typeof journey.installDeterminism, 'function')",
      "assert.deepEqual([...journey.DEFAULT_AXE_TAGS], ['wcag2a', 'wcag2aa'])",
      "assert.equal(typeof product.captureProductRow, 'function')",
      "assert.equal(typeof product.measureProductView, 'function')",
      "assert.equal(typeof product.assertProductActiveViewMounted, 'function')",
      "assert.equal(typeof product.buildProductProof, 'function')",
      "assert.equal(typeof product.readProductAccessibilityVerdict, 'function')",
      "assert.equal(typeof product.createProductStaticDriver, 'function')",
      "console.log('smoke-journey: ok')",
      '',
    ].join('\n'),
  )
  const journeyOut = execFileSync('node', ['smoke-journey.mjs'], { cwd: consumer, encoding: 'utf8' })
  assert.ok(journeyOut.includes('smoke-journey: ok'))
  console.log('smoke-tarball: all packed entrypoints verified (peer-free and with Playwright/axe peers).')
} finally {
  rmSync(scratch, { recursive: true, force: true })
}
