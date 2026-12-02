// @ts-check

// Compatibility proof for @peasant-labs/fairtest/journey helpers.
// Verifies exported symbols, axe busy-retry bounding, pinned determinism constants,
// polling expectTheme semantics, canonical AXE_RESULT_FIELDS shape, and strict
// single-options-object call-shape enforcement with executable YAML mutations.

import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import YAML from 'yaml'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '..')
const JOURNEY_SRC = join(ROOT, 'src', 'journey')
const TESTDATA = join(ROOT, 'testdata')
const SHAPE_CORPUS_REL = 'testdata/journey-compat.testdata.yaml'
const SHAPE_MANIFEST_REL = 'testdata/journey-compat.testdata.manifest.yaml'

const journeyBarrel = await import('../src/journey/index.mjs')
const assertions = await import('../src/journey/assertions.mjs')
const constants = await import('../src/journey/determinism-constants.mjs')
const determinism = await import('../src/journey/determinism.mjs')

const JOURNEY_FILES = ['index.mjs', 'assertions.mjs', 'determinism.mjs', 'determinism-constants.mjs']
const SHAPE_FIELDS = ['name', 'shape', 'accepted', 'expected_tags', 'expected_root', 'expected_shape_phrase']

/**
 * @typedef {object} VendoredPoll
 * @property {string} name
 * @property {string} wanted
 */

/**
 * @typedef {object} VendoredAxeBuilder
 * @property {string[]} [tags]
 * @property {string} [root]
 */

/**
 * @typedef {object} AxeScanResult
 * @property {unknown} tags
 * @property {Array<Record<string, unknown>>} violations
 * @property {unknown[]} incomplete
 * @property {number} passes
 */

/**
 * @param {string} source
 * @param {string} label
 */
function loadSingleDocument(source, label) {
  const documents = YAML.parseAllDocuments(source, { strict: true, uniqueKeys: true })
  if (documents.length !== 1) throw new Error(`${label}: fixture must hold exactly one document`)
  const [parsed] = documents
  if (parsed.errors.length > 0) throw new Error(`${label}: invalid YAML`)
  const value = parsed.toJS()
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${label}: root must be a record`)
  return value
}

/**
 * @param {unknown} value
 * @param {string[]} fields
 * @param {string} tag
 * @param {string} label
 * @param {string} [path]
 */
function checkKeys(value, fields, tag, label, path) {
  const where = path ? ` at path ${path}` : ''
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${tag}: malformed record${where} in ${label}`)
  for (const field of fields) if (!(field in value)) throw new Error(`${tag}: missing "${field}"${where} in ${label}`)
  for (const key of Object.keys(value)) if (!fields.includes(key)) throw new Error(`${tag}: unknown "${key}"${where} in ${label}`)
}

/**
 * @param {unknown[]} actual
 * @param {string[]} required
 * @param {string} label
 */
function checkRequiredNames(actual, required, label) {
  assert.equal(new Set(actual).size, actual.length, `${label}: duplicate record name at path records`)
  for (const name of required) assert.ok(actual.includes(name), `${label}: missing required record "${name}"`)
  for (const name of actual) assert.ok(required.includes(/** @type {string} */ (name)), `${label}: unknown record "${name}"`)
}

/**
 * @param {Record<string, unknown>} row
 * @param {Function} scanAxe
 * @returns {Promise<AxeScanResult>}
 */
function callShape(row, scanAxe) {
  const page = {}
  switch (row.shape) {
    case 'no_options':
      return scanAxe(page)
    case 'empty_options':
      return scanAxe(page, {})
    case 'object_tags':
      return scanAxe(page, { tags: row.expected_tags })
    case 'object_root':
      return scanAxe(page, { root: row.expected_root })
    case 'array_tags':
      return scanAxe(page, row.expected_tags)
    case 'positional_root':
      return scanAxe(page, row.expected_root)
    case 'null_options':
      return scanAxe(page, null)
    default:
      throw new Error(`${SHAPE_CORPUS_REL}: unknown shape ${JSON.stringify(row.shape)}`)
  }
}

async function loadIsolatedJourneyCopy() {
  const scratch = mkdtempSync(join(tmpdir(), 'fairtest-journey-load-'))
  const lib = join(scratch, 'journey')
  const runnerModule = join(scratch, 'node_modules', '@playwright', 'test')
  const axeModule = join(scratch, 'node_modules', '@axe-core', 'playwright')
  mkdirSync(lib, { recursive: true })
  mkdirSync(runnerModule, { recursive: true })
  mkdirSync(axeModule, { recursive: true })
  for (const file of JOURNEY_FILES) {
    writeFileSync(join(lib, file), readFileSync(join(JOURNEY_SRC, file), 'utf8'))
  }
  writeFileSync(
    join(runnerModule, 'index.mjs'),
    [
      'export const polls = []',
      'export function expect(received) {',
      '  return {',
      '    toBe: (wanted) => { if (received !== wanted) throw new Error(`expected ${String(received)} to be ${String(wanted)}`) },',
      '    toHaveAttribute: async (name, wanted) => {',
      '      polls.push({ name, wanted })',
      '      let value',
      '      for (let attempt = 0; attempt < 5; attempt += 1) {',
      '        value = await received[name]()',
      '        if (value === wanted) return undefined',
      '        await new Promise((settle) => setTimeout(settle, 1))',
      '      }',
      '      throw new Error(`expected attribute ${name} to be ${String(wanted)}; got ${String(value)}`)',
      '    },',
      '  }',
      '}',
      '',
    ].join('\n'),
  )
  writeFileSync(join(runnerModule, 'package.json'), '{"name":"@playwright/test","type":"module","exports":"./index.mjs"}\n')
  writeFileSync(
    join(axeModule, 'index.mjs'),
    [
      'export const builders = []',
      'export class AxeBuilder {',
      '  constructor({ page }) { this.page = page; this.root = undefined; builders.push(this) }',
      '  withTags(tags) { this.tags = tags; return this }',
      '  include(root) { this.root = root; return this }',
      "  async analyze() { return { violations: [{ id: 'color-contrast', impact: 'serious', nodes: [{ target: ['#root'] }] }], incomplete: [{ id: 'color-contrast' }], passes: [{ id: 'region' }] } }",
      '}',
      '',
    ].join('\n'),
  )
  writeFileSync(join(axeModule, 'package.json'), '{"name":"@axe-core/playwright","type":"module","exports":"./index.mjs"}\n')
  const loaded = await import(pathToFileURL(join(lib, 'assertions.mjs')).href)
  const runner = await import(pathToFileURL(join(runnerModule, 'index.mjs')).href)
  const axe = await import(pathToFileURL(join(axeModule, 'index.mjs')).href)
  return { scratch, loaded, runner, axe }
}

describe('journey helper compatibility', () => {
  it('keeps every journey module loadable with its pinned exports and barrel identity', () => {
    assert.deepEqual(assertions.DEFAULT_AXE_TAGS, ['wcag2a', 'wcag2aa'])
    const assertionExports = /** @type {Record<string, unknown>} */ (assertions)
    const barrelExports = /** @type {Record<string, unknown>} */ (journeyBarrel)
    for (const symbol of ['scanAxe', 'withAxeRetry', 'seriousViolations', 'expectTheme', 'expectComputedTokens']) {
      assert.equal(typeof assertionExports[symbol], 'function')
      assert.equal(barrelExports[symbol], assertionExports[symbol], `journey barrel must re-export ${symbol}`)
    }
    assert.ok(Object.isFrozen(assertions.AXE_RESULT_FIELDS))
    assert.equal(typeof determinism.installDeterminism, 'function')
    assert.equal(journeyBarrel.installDeterminism, determinism.installDeterminism)
    assert.equal(constants.FROZEN_EPOCH_MS, Date.UTC(2024, 0, 1, 12, 0, 0))
    assert.equal(constants.PRNG_SEED, 0x9e3779b9)
    assert.equal(determinism.FROZEN_EPOCH_MS, constants.FROZEN_EPOCH_MS)
    assert.equal(determinism.PRNG_SEED, constants.PRNG_SEED)
    const serious = assertions.seriousViolations({ violations: [{ impact: 'critical' }, { impact: 'minor' }] })
    assert.deepEqual(serious.map((/** @type {{ impact: string }} */ entry) => entry.impact), ['critical'])
  })

  it('retries only the axe busy race and bounds retries', async () => {
    let calls = 0
    const value = await assertions.withAxeRetry(async () => {
      calls += 1
      if (calls === 1) throw new Error('Axe is already running. Use `await axe.run()`')
      return 'ok'
    }, { attempts: 2, delayMs: 1 })
    assert.equal(value, 'ok')
    assert.equal(calls, 2)

    await assert.rejects(() => assertions.withAxeRetry(async () => { throw new Error('different failure') }, { attempts: 2, delayMs: 1 }), /different failure/)
    let exhausted = 0
    await assert.rejects(() => assertions.withAxeRetry(async () => { exhausted += 1; throw new Error('Axe is already running.') }, { attempts: 2, delayMs: 1 }), /Axe is already running/)
    assert.equal(exhausted, 2)
  })

  it('keeps theme polling and compact axe report shape stable against peer doubles', async () => {
    const { scratch, loaded, runner, axe } = await loadIsolatedJourneyCopy()
    try {
      await loaded.expectTheme({ locator: () => ({ 'data-theme': async () => 'dark' }) }, 'dark')
      await loaded.expectTheme({ locator: () => ({ 'data-theme': async () => 'light' }) }, 'light')
      assert.deepEqual(runner.polls.map((/** @type {VendoredPoll} */ poll) => [poll.name, poll.wanted]), [['data-theme', 'dark'], ['data-theme', 'light']])
      await assert.rejects(() => loaded.expectTheme({ locator: () => ({ 'data-theme': async () => '' }) }, 'dark'), /expected attribute data-theme to be dark/)

      let reads = 0
      await loaded.expectTheme({ locator: () => ({ 'data-theme': async () => { reads += 1; return reads < 3 ? '' : 'light' } }) }, 'light')
      assert.ok(reads > 1)

      const pageWide = await loaded.scanAxe({})
      const scoped = await loaded.scanAxe({}, { root: '#view' })
      assert.deepEqual([...loaded.AXE_RESULT_FIELDS], ['tags', 'violations', 'incomplete', 'passes'])
      assert.deepEqual(Object.keys(pageWide), [...loaded.AXE_RESULT_FIELDS])
      assert.deepEqual(Object.keys(scoped), [...loaded.AXE_RESULT_FIELDS])
      assert.deepEqual(axe.builders.map((/** @type {VendoredAxeBuilder} */ b) => b.root), [undefined, '#view'])
    } finally {
      rmSync(scratch, { recursive: true, force: true })
    }
  })

  it('takes one accepted scanAxe call shape and refuses stale shapes before scanning', async () => {
    const manifest = loadSingleDocument(readFileSync(join(TESTDATA, 'journey-compat.testdata.manifest.yaml'), 'utf8'), SHAPE_MANIFEST_REL)
    const corpus = loadSingleDocument(readFileSync(join(TESTDATA, 'journey-compat.testdata.yaml'), 'utf8'), SHAPE_CORPUS_REL)
    checkKeys(manifest, ['expectedShapeCount', 'requiredShapeNames', 'expectedMutationCount', 'requiredMutationNames', 'mutations'], 'manifest record', SHAPE_MANIFEST_REL)
    checkKeys(corpus, ['expectedShapeCount', 'shapes'], 'corpus record', SHAPE_CORPUS_REL)
    const shapes = /** @type {Record<string, unknown>[]} */ (corpus.shapes)
    assert.equal(shapes.length, manifest.expectedShapeCount)
    assert.equal(corpus.expectedShapeCount, shapes.length)
    checkRequiredNames(shapes.map((row) => row.name), /** @type {string[]} */ (manifest.requiredShapeNames), SHAPE_CORPUS_REL)
    for (const row of shapes) checkKeys(row, SHAPE_FIELDS, 'shape row', SHAPE_CORPUS_REL, `shapes.${row.name}`)

    for (const row of shapes) {
      if (row.accepted) continue
      await assert.rejects(
        () => callShape(row, assertions.scanAxe),
        new RegExp(`${row.expected_shape_phrase}[\\s\\S]*field "options"[\\s\\S]*at path assertions\\.scanAxe\\.options[\\s\\S]*repair:`),
      )
    }

    const { scratch, loaded, axe } = await loadIsolatedJourneyCopy()
    try {
      for (const row of shapes) {
        const before = axe.builders.length
        if (row.accepted) {
          const scan = await callShape(row, loaded.scanAxe)
          assert.deepEqual(Object.keys(scan), [...loaded.AXE_RESULT_FIELDS])
          const builder = /** @type {VendoredAxeBuilder} */ (axe.builders[axe.builders.length - 1])
          assert.deepEqual(builder.tags, row.expected_tags)
          assert.equal(builder.root ?? null, row.expected_root)
          assert.equal(axe.builders.length, before + 1)
        } else {
          await assert.rejects(() => callShape(row, loaded.scanAxe), (error) => error instanceof TypeError && error.message.includes('at path assertions.scanAxe.options'))
          assert.equal(axe.builders.length, before)
        }
      }
    } finally {
      rmSync(scratch, { recursive: true, force: true })
    }
  })

  it('fails every call-shape mutation for its intended record', async () => {
    const manifest = loadSingleDocument(readFileSync(join(TESTDATA, 'journey-compat.testdata.manifest.yaml'), 'utf8'), SHAPE_MANIFEST_REL)
    const corpus = loadSingleDocument(readFileSync(join(TESTDATA, 'journey-compat.testdata.yaml'), 'utf8'), SHAPE_CORPUS_REL)
    const { scratch, loaded, axe } = await loadIsolatedJourneyCopy()
    try {
      const mutations = /** @type {Record<string, any>[]} */ (manifest.mutations)
      assert.equal(mutations.length, manifest.expectedMutationCount)
      checkRequiredNames(mutations.map((entry) => entry.name), /** @type {string[]} */ (manifest.requiredMutationNames), SHAPE_MANIFEST_REL)
      for (const mutation of mutations) {
        const rows = /** @type {Record<string, any>[]} */ (structuredClone(corpus.shapes))
        let message = null
        try {
          if (mutation.kind === 'delete-record') {
            const index = rows.findIndex((row) => row.name === mutation.target)
            assert.notEqual(index, -1)
            rows.splice(index, 1)
          } else {
            const target = rows.find((row) => row.name === mutation.target)
            assert.ok(target)
            target[mutation.field] = structuredClone(mutation.value)
          }
          checkRequiredNames(rows.map((row) => row.name), /** @type {string[]} */ (manifest.requiredShapeNames), SHAPE_CORPUS_REL)
          for (const row of rows) {
            const before = axe.builders.length
            let refusal = null
            try {
              await callShape(row, loaded.scanAxe)
            } catch (error) {
              refusal = error
            }
            if (row.accepted) {
              assert.equal(refusal, null, `mutation "${mutation.name}": row "${row.name}" is marked accepted but helper refused it; got ${refusal}`)
              continue
            }
            else {
              assert.ok(refusal instanceof TypeError)
              assert.equal(axe.builders.length, before)
            }
          }
        } catch (error) {
          message = error instanceof Error ? error.message : String(error)
        }
        assert.ok(message && message.includes(mutation.expectedDiagnostic))
      }
    } finally {
      rmSync(scratch, { recursive: true, force: true })
    }
  })
})
