#!/usr/bin/env node
// @ts-check

// Parallel test and gate runner for @peasant-labs/fairtest.
//
// Runs independent verification tasks concurrently up to max(1, floor(cpus / 4))
// workers and executes every `test/*.test.mjs` file in one parallel `node --test`
// invocation instead of a sequential `&&` chain.

import { spawn } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

/**
 * Compute the bounded local worker cap: max(1, floor(cpus / 4)).
 * @param {number} [cpus]
 * @returns {number}
 */
export function computeWorkerCap(cpus = availableParallelism()) {
  if (!Number.isFinite(cpus) || cpus < 1) return 1
  return Math.max(1, Math.floor(cpus / 4))
}

/**
 * Discover every `*.test.mjs` file under `testDir`, sorted deterministically.
 * @param {string} [testDir]
 * @returns {string[]}
 */
export function discoverTestFiles(testDir = join(ROOT, 'test')) {
  const files = readdirSync(testDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.test.mjs'))
    .map((entry) => `test/${entry.name}`)
    .sort()
  if (files.length === 0) {
    throw new Error(`No *.test.mjs files found under ${testDir}.`)
  }
  return files
}

/**
 * @typedef {{ cmd: string, args: string[] }} StepSpec
 * @typedef {{ name: string, steps: StepSpec[] }} TaskSpec
 * @typedef {{ name: string, ok: boolean, durationMs: number, output: string }} TaskResult
 */

/**
 * Build the independent verification tasks for fairtest.
 * @param {{ root?: string, testFiles: string[], workers: number }} options
 * @returns {TaskSpec[]}
 */
export function buildTasks({ root = ROOT, testFiles, workers }) {
  /** @param {string} name */
  const bin = (name) => join(root, 'node_modules', '.bin', name)
  return [
    {
      name: 'unit',
      steps: [
        { cmd: process.execPath, args: ['--test', `--test-concurrency=${workers}`, ...testFiles] },
      ],
    },
    {
      name: 'typecheck',
      steps: [
        { cmd: bin('tsc'), args: ['-p', 'tsconfig.json'] },
      ],
    },
    {
      name: 'eslint',
      steps: [
        { cmd: process.execPath, args: ['scripts/assert-unstring-eslint-enabled.mjs'] },
        { cmd: bin('eslint'), args: ['src/**/*.mjs', 'scripts/**/*.mjs'] },
      ],
    },
    {
      name: 'provenance',
      steps: [
        { cmd: process.execPath, args: ['scripts/assert-package-provenance.mjs'] },
      ],
    },
    {
      name: 'tarball',
      steps: [
        { cmd: process.execPath, args: ['scripts/assert-pack-contents.mjs'] },
        { cmd: process.execPath, args: ['scripts/smoke-tarball.mjs'] },
      ],
    },
  ]
}

/**
 * Run items through an async worker pool with bounded concurrency.
 * @template T
 * @template {{ ok: boolean }} R
 * @param {readonly T[]} items
 * @param {number} concurrency
 * @param {(item: T) => Promise<R>} worker
 * @param {{ failFast?: boolean }} [options]
 * @returns {Promise<R[]>}
 */
export async function runPool(items, concurrency, worker, { failFast = false } = {}) {
  const limit = Math.max(1, Math.min(concurrency, items.length || 1))
  /** @type {(R | undefined)[]} */
  const results = new Array(items.length)
  let nextIndex = 0
  let stopped = false

  async function runWorker() {
    while (true) {
      if (stopped) return
      const index = nextIndex
      if (index >= items.length) return
      nextIndex += 1
      const result = await worker(items[index])
      results[index] = result
      if (failFast && !result.ok) stopped = true
    }
  }

  await Promise.all(Array.from({ length: limit }, () => runWorker()))
  return /** @type {R[]} */ (results.filter((entry) => entry !== undefined))
}

/**
 * Run one subprocess step and capture its combined stdout/stderr.
 * @param {StepSpec} step
 * @param {string} cwd
 * @returns {Promise<{ ok: boolean, output: string }>}
 */
function runStep(step, cwd) {
  return new Promise((resolvePromise) => {
    const child = spawn(step.cmd, step.args, {
      cwd,
      env: process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    /** @type {Buffer[]} */
    const chunks = []
    child.stdout.on('data', (chunk) => chunks.push(chunk))
    child.stderr.on('data', (chunk) => chunks.push(chunk))
    child.on('error', (err) => {
      resolvePromise({ ok: false, output: `${err instanceof Error ? err.message : String(err)}\n` })
    })
    child.on('close', (code, signal) => {
      const output = Buffer.concat(chunks).toString('utf8')
      if (code === 0) {
        resolvePromise({ ok: true, output })
      } else {
        const suffix = signal ? `terminated by signal ${signal}` : `exited with code ${code}`
        resolvePromise({ ok: false, output: `${output}\n[${step.cmd} ${step.args.join(' ')}] ${suffix}\n` })
      }
    })
  })
}

/**
 * Run all sequential steps of a single task.
 * @param {TaskSpec} task
 * @param {string} [cwd]
 * @returns {Promise<TaskResult>}
 */
async function runTask(task, cwd = ROOT) {
  const start = performance.now()
  let combined = ''
  for (const step of task.steps) {
    const stepResult = await runStep(step, cwd)
    combined += stepResult.output
    if (!stepResult.ok) {
      return { name: task.name, ok: false, durationMs: Math.round(performance.now() - start), output: combined }
    }
  }
  return { name: task.name, ok: true, durationMs: Math.round(performance.now() - start), output: combined }
}

/** @param {string[]} argv */
async function main(argv) {
  const defaultFailFast = process.env.CI === 'true' || process.env.CI === '1'
  const failFast = argv.includes('--no-fail-fast')
    ? false
    : argv.includes('--fail-fast')
      ? true
      : defaultFailFast

  const workers = computeWorkerCap()
  const testFiles = discoverTestFiles()
  const tasks = buildTasks({ testFiles, workers })
  const wallStart = performance.now()

  const results = await runPool(tasks, workers, (task) => runTask(task), { failFast })
  const wallMs = Math.round(performance.now() - wallStart)

  for (const result of results) {
    const badge = result.ok ? 'PASS' : 'FAIL'
    console.log(`[${badge}] ${result.name} (${result.durationMs}ms)`)
  }

  const failed = results.filter((result) => !result.ok)
  if (failed.length > 0) {
    for (const result of failed) {
      console.error(`\n--- ${result.name} output ---\n${result.output.trimEnd()}`)
    }
    console.error(`\nfairtest runner: ${failed.length}/${results.length} task(s) failed in ${wallMs}ms (workers=${workers}, unitFiles=${testFiles.length}).`)
    process.exitCode = 1
    return
  }

  console.log(`fairtest runner: all ${results.length} tasks passed in ${wallMs}ms (workers=${workers}, unitFiles=${testFiles.length}).`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main(process.argv.slice(2))
}
