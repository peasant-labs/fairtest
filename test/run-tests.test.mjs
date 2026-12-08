// @ts-check

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { buildTasks, computeWorkerCap, discoverTestFiles, runPool } from '../scripts/run-tests.mjs'

describe('parallel test runner', () => {
  it('caps workers at max(1, floor(cpus / 4))', () => {
    assert.equal(computeWorkerCap(1), 1)
    assert.equal(computeWorkerCap(3), 1)
    assert.equal(computeWorkerCap(4), 1)
    assert.equal(computeWorkerCap(8), 2)
    assert.equal(computeWorkerCap(32), 8)
    assert.equal(computeWorkerCap(0), 1)
    assert.equal(computeWorkerCap(Number.NaN), 1)
  })

  it('discovers all test/*.test.mjs files and excludes *.type-test.mjs', () => {
    const files = discoverTestFiles()
    assert.ok(files.length >= 13, `expected at least 13 test files, got ${files.length}`)
    assert.ok(files.every((file) => file.startsWith('test/') && file.endsWith('.test.mjs')))
    assert.ok(!files.some((file) => file.endsWith('.type-test.mjs')))
    assert.ok(files.includes('test/core.test.mjs'))
    assert.ok(files.includes('test/product.test.mjs'))
    assert.ok(files.includes('test/unstring-eslint-guard.test.mjs'))
  })

  it('builds the five independent verification tasks with bounded unit concurrency', () => {
    const testFiles = ['test/a.test.mjs', 'test/b.test.mjs']
    const tasks = buildTasks({ testFiles, workers: 4 })
    assert.deepEqual(tasks.map((task) => task.name), ['unit', 'typecheck', 'eslint', 'provenance', 'tarball'])
    assert.ok(tasks[0].steps[0].args.includes('--test-concurrency=4'))
    assert.ok(tasks[0].steps[0].args.includes('test/a.test.mjs'))
    assert.ok(tasks[0].steps[0].args.includes('test/b.test.mjs'))
  })

  it('executes tasks concurrently within the configured cap and honors failFast', async () => {
    let active = 0
    let peak = 0
    const results = await runPool([1, 2, 3, 4, 5], 2, async (item) => {
      active += 1
      peak = Math.max(peak, active)
      await new Promise((resolve) => setTimeout(resolve, 10))
      active -= 1
      return { item, ok: true }
    })
    assert.equal(peak, 2)
    assert.deepEqual(results.map((entry) => entry.item), [1, 2, 3, 4, 5])

    /** @type {number[]} */
    const started = []
    const fastResults = await runPool([1, 2, 3, 4], 1, async (item) => {
      started.push(item)
      return { item, ok: item !== 2 }
    }, { failFast: true })
    assert.deepEqual(started, [1, 2])
    assert.equal(fastResults.length, 2)
    assert.equal(fastResults[1].ok, false)
  })
})
