// @ts-check

import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { checkRequiredNames, loadSingleDocument } from '../src/core/index.mjs'
import { checkDirectory } from '../scripts/assert-unstring-eslint-enabled.mjs'

const fixture = /** @type {Record<string, any>} */ (loadSingleDocument(readFileSync(new URL('../testdata/unstring-eslint-guard.yaml', import.meta.url), 'utf8'), 'testdata/unstring-eslint-guard.yaml'))
const manifest = /** @type {Record<string, any>} */ (loadSingleDocument(readFileSync(new URL('../testdata/unstring-eslint-guard.manifest.yaml', import.meta.url), 'utf8'), 'testdata/unstring-eslint-guard.manifest.yaml'))

describe('unstring ESLint directive guard', () => {
  it('enforces exact manifest case parity', () => {
    checkRequiredNames(fixture.cases.map((/** @type {{ name: string }} */ entry) => entry.name), manifest.requiredCaseNames, 'unstring-eslint-guard cases')
  })

  it('rejects bypass directives and permits documented non-unstring exemptions', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'fairtest-unstring-eslint-guard-'))
    try {
      for (const entry of fixture.cases) {
        writeFileSync(join(directory, 'source.mjs'), entry.source)
        if (entry.rejected) {
          const diagnostic = entry.name.startsWith('bare-')
            ? /bare ESLint disable directives/
            : entry.name.startsWith('named-')
              ? /disabling unstring\/closed-set-literal is forbidden/
              : entry.name.includes('inline-rule-config')
                ? /inline ESLint rule configuration is forbidden/
                : /ESLint disable directives require a -- reason/
          await assert.rejects(checkDirectory(directory), diagnostic, entry.name)
        } else {
          await assert.doesNotReject(checkDirectory(directory), entry.name)
        }
      }
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })
})
