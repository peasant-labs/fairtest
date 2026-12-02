// @ts-check

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, it } from 'node:test'
import YAML from 'yaml'
import { checkRequiredNames, loadSingleDocument } from '../src/core/index.mjs'
import { assertPackageProvenanceMetadata } from '../scripts/package-provenance.mjs'
import { parseReleaseTag, tagOutputs } from '../scripts/release-guard.mjs'
import { extractChangelogSection } from '../scripts/release-notes.mjs'

const corpus = /** @type {Record<string, any>} */ (loadSingleDocument(readFileSync(new URL('../testdata/release-guard.yaml', import.meta.url), 'utf8'), 'testdata/release-guard.yaml'))
const manifest = /** @type {Record<string, any>} */ (loadSingleDocument(readFileSync(new URL('../testdata/release-guard.manifest.yaml', import.meta.url), 'utf8'), 'testdata/release-guard.manifest.yaml'))

describe('release guard, notes, and provenance fixtures', () => {
  it('enforces exact manifest membership', () => {
    checkRequiredNames(corpus.tagCases.map((/** @type {{ name: string }} */ c) => c.name), manifest.requiredTagCases, 'tagCases')
    checkRequiredNames(corpus.changelogCases.map((/** @type {{ name: string }} */ c) => c.name), manifest.requiredChangelogCases, 'changelogCases')
    checkRequiredNames(corpus.provenanceCases.map((/** @type {{ name: string }} */ c) => c.name), manifest.requiredProvenanceCases, 'provenanceCases')
  })

  it('validates release tags', () => {
    for (const entry of corpus.tagCases) {
      if (entry.expectValid) {
        const parsed = parseReleaseTag(entry.tag, entry.prefix)
        assert.deepEqual(tagOutputs(parsed), { version: entry.wantVersion, kind: entry.wantKind })
      } else {
        assert.throws(
          () => parseReleaseTag(entry.tag, entry.prefix),
          (err) => err instanceof Error && err.message.includes(entry.expectedErrorContains),
        )
      }
    }
  })

  it('extracts changelog sections safely', () => {
    for (const entry of corpus.changelogCases) {
      if (entry.expectValid) {
        assert.equal(extractChangelogSection(entry.changelog, entry.version), entry.want)
      } else {
        assert.throws(
          () => extractChangelogSection(entry.changelog, entry.version),
          (err) => err instanceof Error && err.message.includes(entry.expectedErrorContains),
        )
      }
    }
  })

  it('validates canonical package provenance metadata', () => {
    for (const entry of corpus.provenanceCases) {
      if (entry.expectValid) {
        assert.doesNotThrow(() => assertPackageProvenanceMetadata(entry.manifest))
      } else {
        assert.throws(
          () => assertPackageProvenanceMetadata(entry.manifest),
          (err) => err instanceof Error && err.message.includes(entry.expectedErrorContains),
        )
      }
    }
  })
})
