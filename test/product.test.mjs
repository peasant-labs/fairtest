// @ts-check

// Fixture-backed unit & integration tests for @peasant-labs/fairtest/product:
// rendered active-view geometry guards, theme/proof contracts, observation
// clock ordering, scoped accessibility baseline-delta verdict reader, row
// directory freshness ordering, worktree identity resolution, and loopback HTTP
// static driver + served-vs-dist provenance checks.

import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { checkRequiredNames, loadSingleDocument } from '../src/core/index.mjs'
import {
  PRODUCT_ARTIFACT_CLASSES,
  assertProductActiveViewMounted,
  assertProductAxeBaselineDelta,
  assertProductObservationTimes,
  assertProductRecordedActiveView,
  assertServedDigestsMatchRunRoot,
  buildProductAccessibilityEvidence,
  buildProductBodyRecord,
  buildProductProof,
  buildProductViewRecord,
  collectServedProvenance,
  createProductStaticDriver,
  defineProductRoute,
  normalizeRenderedTheme,
  observeProductTheme,
  prepareProductRowDir,
  readProductAccessibilityVerdict,
  readWorktreeState,
} from '../src/product/index.mjs'

const TESTDATA = new URL('../testdata/', import.meta.url)
const fixture = /** @type {any} */ (loadSingleDocument(readFileSync(new URL('product-producer.yaml', TESTDATA), 'utf8'), 'product-producer.yaml'))
const manifest = /** @type {any} */ (loadSingleDocument(readFileSync(new URL('product-producer.manifest.yaml', TESTDATA), 'utf8'), 'product-producer.manifest.yaml'))

const GUARD_CONTEXT = Object.freeze({
  label: 'unrendered active view',
  part: 'body',
  path: 'proof.body',
  repair: 'render non-trivial active section content',
})

const SAMPLE_ROUTE = defineProductRoute({
  key: 'product',
  route: '/?theme=dark',
  selectors: {
    shell: '[data-shell]',
    chrome: '[data-chrome]',
    body: '[data-body]',
    activeView: '[data-body] > :not([hidden])',
    sectionNav: 'nav[aria-label="sections"]',
    sectionItem: '.nav-item',
    activeSectionItem: '.nav-item.active',
    activeSection: 'nav[aria-label="sections"] .nav-item[aria-current="page"]',
    sectionView: '[data-stage][role="tabpanel"]',
  },
  sections: ['home', 'settings'],
  initialSection: 'home',
  initialLabel: 'Home',
  action: {
    name: 'select-settings',
    from: 'home',
    to: 'settings',
    label: 'Settings',
  },
})

describe('product-producer fixture inventory and mutations', () => {
  it('enforces exact manifest case parity and executable negative mutations', () => {
    checkRequiredNames(fixture.viewCases.map((/** @type {any} */ c) => c.name), manifest.requiredViewCases, 'viewCases')
    checkRequiredNames(fixture.proofCases.map((/** @type {any} */ c) => c.name), manifest.requiredProofCases, 'proofCases')
    checkRequiredNames(fixture.observationTimeCases.map((/** @type {any} */ c) => c.name), manifest.requiredObservationTimeCases, 'observationTimeCases')
    checkRequiredNames(fixture.worktreeCases.map((/** @type {any} */ c) => c.name), manifest.requiredWorktreeCases, 'worktreeCases')
    assert.equal(manifest.mutations.length, manifest.expectedMutationCount)
    checkRequiredNames(manifest.mutations.map((/** @type {any} */ m) => m.name), manifest.requiredMutationNames, 'mutations')

    for (const mut of manifest.mutations) {
      if (mut.kind === 'delete-record') {
        const remaining = fixture[mut.group].filter((/** @type {any} */ c) => c.name !== mut.target)
        assert.throws(() => checkRequiredNames(remaining.map((/** @type {any} */ c) => c.name), manifest[mut.requiredKey], mut.group), new RegExp(mut.expectedDiagnostic))
      } else if (mut.kind === 'bad-value') {
        const target = fixture[mut.group].find((/** @type {any} */ c) => c.name === mut.target)
        assert.ok(target)
        assert.throws(() => assertProductActiveViewMounted(target.observation, GUARD_CONTEXT), new RegExp(mut.expectedDiagnostic))
      }
    }
  })
})

describe('product view measurement guard and body/view builders', () => {
  for (const c of fixture.viewCases) {
    it(c.name, () => {
      if (c.expectPass) {
        const accepted = assertProductActiveViewMounted(c.observation, GUARD_CONTEXT)
        assert.equal(Object.isFrozen(accepted), true)
        assert.equal(accepted.descendants, c.observation.activeView.descendants)
        const body = buildProductBodyRecord({
          accepted,
          observation: c.observation,
          box: { width: 800, height: 600 },
          selector: SAMPLE_ROUTE.selectors.body,
          activeViewSelector: SAMPLE_ROUTE.selectors.activeView,
        })
        assert.equal(body.descendants, 25)
        assert.equal(body.containerDescendants, 200)
        const view = buildProductViewRecord({
          accepted,
          observation: c.observation,
          stageDescendantsAfter: 30,
          selector: SAMPLE_ROUTE.selectors.sectionView,
          activeViewSelector: SAMPLE_ROUTE.selectors.activeView,
        })
        assert.equal(view.viewDescendantsAfter, 25)
      } else {
        assert.throws(() => assertProductActiveViewMounted(c.observation, GUARD_CONTEXT), (err) => {
          assert.ok(err instanceof Error)
          for (const frag of c.expectedErrorContains) assert.ok(err.message.includes(frag), `missing ${frag} in ${err.message}`)
          return true
        })
      }
    })
  }

  it('refuses swapping rendered descendants back to container totals', () => {
    const healthy = fixture.viewCases[0].observation
    const accepted = assertProductActiveViewMounted(healthy, GUARD_CONTEXT)
    assert.throws(
      () => assertProductRecordedActiveView({
        record: { activeRoots: 1, renderedRoots: 1, descendants: 200, textLength: 250 },
        accepted,
        observation: healthy,
        part: 'body',
        path: 'record.body',
        rootField: 'activeRoots',
        renderedField: 'renderedRoots',
        descendantsField: 'descendants',
        textField: 'textLength',
      }),
      /contradicts the rendered guard/,
    )
  })
})

describe('product theme, proof, and observation clock contracts', () => {
  it('normalizes themes and rejects contradictions', () => {
    assert.equal(normalizeRenderedTheme(null), 'dark')
    assert.equal(normalizeRenderedTheme('light'), 'light')
    assert.throws(() => normalizeRenderedTheme(null, { allowAbsentAs: null }), /unexpected rendered theme/)
    const obs = observeProductTheme({ expected: 'dark', renderedAttribute: '', source: 'dom', observedAtMs: 1020 })
    assert.equal(obs.observed, 'dark')
    assert.throws(
      () => observeProductTheme({ expected: 'dark', renderedAttribute: 'light', source: 'dom', observedAtMs: 1020 }),
      /contradictory theme observation/,
    )
  })

  for (const c of fixture.proofCases) {
    it(c.name, () => {
      if (c.expectPass) {
        const res = buildProductProof(c.input)
        assert.equal(Object.isFrozen(res), true)
        assert.equal(res.kind, 'product')
        assert.equal(res.action?.name, 'select-settings')
      } else {
        assert.throws(() => buildProductProof(c.input), (err) => {
          assert.ok(err instanceof Error)
          for (const frag of c.expectedErrorContains) assert.ok(err.message.includes(frag), `missing ${frag} in ${err.message}`)
          return true
        })
      }
    })
  }

  for (const c of fixture.observationTimeCases) {
    it(c.name, () => {
      if (c.expectPass) {
        assert.doesNotThrow(() => assertProductObservationTimes(c.times))
      } else {
        assert.throws(() => assertProductObservationTimes(c.times), (err) => {
          assert.ok(err instanceof Error)
          for (const frag of c.expectedErrorContains) assert.ok(err.message.includes(frag), `missing ${frag} in ${err.message}`)
          return true
        })
      }
    })
  }
})

describe('product scoped accessibility baseline gate and verdict reader', () => {
  it('gates scoped deltas independently of informational pageWide census and detects swapped points', () => {
    const gateBefore = assertProductAxeBaselineDelta({
      point: 'initial',
      observedSection: 'Home',
      measured: [],
      baseline: [{ id: 'heading-order', impact: 'moderate', nodes: 1, themes: ['dark', 'light'] }],
      artifactPath: '/tmp/axe.json',
    })
    const gateAfter = assertProductAxeBaselineDelta({
      point: 'after-action',
      observedSection: 'Settings',
      measured: [],
      baseline: [],
      artifactPath: '/tmp/axe.json',
    })
    const evidence = buildProductAccessibilityEvidence({
      scopeRoot: SAMPLE_ROUTE.a11yScopeRoot,
      pageWide: {
        tags: ['wcag2a'],
        violations: [{ id: 'color-contrast', impact: 'serious', nodes: [['body']] }],
        incomplete: [],
        passes: 10,
      },
      scopedBefore: { tags: ['wcag2a'], violations: [], incomplete: [], passes: 5 },
      scopedAfter: { tags: ['wcag2a'], violations: [], incomplete: [], passes: 6 },
      gateBefore,
      gateAfter,
    })
    const verdict = readProductAccessibilityVerdict(evidence, SAMPLE_ROUTE)
    assert.equal(verdict.result, 'pass')
    assert.equal(evidence.pageWide.blocking, 1)

    assert.throws(
      () => assertProductAxeBaselineDelta({
        point: 'after-action',
        observedSection: 'Settings',
        measured: [{ id: 'color-contrast', impact: 'serious', nodeCount: 1 }],
        baseline: [],
        artifactPath: '/tmp/axe.json',
      }),
      /accessibility regression/,
    )

    const swapped = {
      ...evidence,
      gate: { before: gateAfter, after: gateBefore },
    }
    assert.throws(() => readProductAccessibilityVerdict(swapped, SAMPLE_ROUTE), /mismatched gate observation/)

    const nonInformational = {
      ...evidence,
      pageWide: { ...evidence.pageWide, informational: false },
    }
    assert.throws(() => readProductAccessibilityVerdict(nonInformational, SAMPLE_ROUTE), /informational: true/)
  })
})

describe('product worktree identity, row directory freshness, static driver, and provenance', () => {
  for (const c of fixture.worktreeCases) {
    it(c.name, () => {
      /** @type {(file: string, args: string[]) => string} */
      const exec = (_file, args) => {
        if (c.failGit) throw new Error(c.failGit)
        if (args[0] === 'rev-parse') return c.revParse
        if (args[0] === 'status') return c.status
        throw new Error(`unexpected ${args.join(' ')}`)
      }
      if (c.expectPass) {
        assert.deepEqual(readWorktreeState({ env: c.env, exec }), c.want)
      } else {
        assert.throws(() => readWorktreeState({ env: c.env, exec }), (err) => {
          assert.ok(err instanceof Error)
          for (const frag of c.expectedErrorContains) assert.ok(err.message.includes(frag), `missing ${frag} in ${err.message}`)
          return true
        })
      }
    })
  }

  it('orders validation before row directory creation and refuses stale artifacts', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'fairtest-product-rowdir-'))
    try {
      const steps = /** @type {string[]} */ ([])
      const { rowDir } = prepareProductRowDir({
        runRoot: tmp,
        theme: 'dark',
        routeKey: 'product',
        observe: (step) => steps.push(step),
      })
      assert.deepEqual(steps, ['validated', 'created'])
      writeFileSync(join(rowDir, PRODUCT_ARTIFACT_CLASSES[0]), '{}\n')
      const rerunSteps = /** @type {string[]} */ ([])
      assert.throws(
        () => prepareProductRowDir({ runRoot: tmp, theme: 'dark', routeKey: 'product', observe: (step) => rerunSteps.push(step) }),
        /stale artifact/,
      )
      assert.deepEqual(rerunSteps, [])
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })

  it('serves built files over loopback, blocks path traversal, and verifies digests against disk', async () => {
    const tmp = mkdtempSync(join(tmpdir(), 'fairtest-product-driver-'))
    const distDir = join(tmp, 'dist')
    mkdirSync(join(distDir, 'assets'), { recursive: true })
    const html = '<!doctype html><html><body><div id="root"></div><script src="/assets/app.js"></script></body></html>'
    writeFileSync(join(distDir, 'index.html'), html)
    writeFileSync(join(distDir, 'assets', 'app.js'), 'console.log("ok")\n')
    writeFileSync(join(tmp, 'secret.txt'), 'outside-secret')

    assert.throws(() => createProductStaticDriver({ distRoot: distDir, host: '0.0.0.0' }), /non-loopback host/)

    const driver = createProductStaticDriver({ distRoot: distDir, port: 0 })
    await driver.start()
    try {
      const ready = await driver.readiness()
      assert.equal(ready.ready, true)

      /** @param {string} rawPath @returns {Promise<number | undefined>} */
      const rawStatus = (rawPath) => new Promise((resPromise, rejPromise) => {
        http.get({ hostname: driver.host, port: driver.port, path: rawPath }, (res) => {
          res.resume()
          resPromise(res.statusCode)
        }).on('error', rejPromise)
      })
      assert.equal(await rawStatus('/../secret.txt'), 403)
      assert.equal(await rawStatus('/%2e%2e/secret.txt'), 403)
      assert.equal(await rawStatus('/..%2fsecret.txt'), 403)
      const servedHtml = await (await fetch(`${driver.baseUrl}/index.html`)).text()

      const provenance = await collectServedProvenance({
        baseUrl: driver.baseUrl,
        servedHtml,
        distRoot: distDir,
        env: { GITHUB_ACTIONS: 'true', GITHUB_SHA: 'c'.repeat(40) },
        exec: () => { throw new Error('no git') },
        viewport: { width: 1280, height: 720 },
        targetIdentity: { kind: 'product', id: 'demo-app', createdAtMs: 1000 },
        themeObservations: [{ expected: 'dark', observed: 'dark', source: 'dom', observedAtMs: 1020 }],
      })
      assert.equal(provenance.commit, 'c'.repeat(40))

      // Mutating dist/assets/app.js on disk after serving must break digest match.
      writeFileSync(join(distDir, 'assets', 'app.js'), 'console.log("tampered")\n')
      assert.throws(
        () => assertServedDigestsMatchRunRoot({ assetDigests: /** @type {Record<string, string>} */ (provenance.assetDigests), distRoot: distDir }),
        /served bytes differ/,
      )
    } finally {
      await driver.stop()
      rmSync(tmp, { recursive: true, force: true })
    }
  })
})
