#!/usr/bin/env node
// @ts-check
import { readFileSync } from 'node:fs'
import { assertPackageProvenanceMetadata } from './package-provenance.mjs'

const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
assertPackageProvenanceMetadata(manifest)

console.log('Package provenance metadata check passed for peasant-labs/fairtest.')
