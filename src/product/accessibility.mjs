// @ts-check

// Scoped product-view accessibility gate, compact scan validation, and
// verdict reader. Imports Playwright + axe only via ../journey/assertions.mjs.

import { assertExactFields, assertIntegerInRange, assertNonEmptyString, assertStringList, freezeRecord, isPlainRecord } from '../core/values.mjs'
import { THEME_NAMES } from '../host-contract/kinds.mjs'
import { AXE_RESULT_FIELDS, scanAxe, seriousViolations } from '../journey/assertions.mjs'
import { productA11yPointLabels, productA11yPointSections } from './proof.mjs'

export const PRODUCT_A11Y_POLICY = 'product-view-baseline-delta'
export const PRODUCT_A11Y_POINTS = freezeRecord(['initial', 'after-action'])
export const PRODUCT_A11Y_GATE_POINTS = freezeRecord(['before', 'after'])
export const PRODUCT_A11Y_GATE_POINT_SLOTS = Object.freeze({
  before: PRODUCT_A11Y_POINTS[0],
  after: PRODUCT_A11Y_POINTS[1],
})
export const PRODUCT_A11Y_GATE_RECEIPT_FIELDS = freezeRecord(['policy', 'point', 'observedSection', 'result', 'measured', 'baseline'])
export const PRODUCT_A11Y_RECORD_FIELDS = freezeRecord(['policy', 'gatedScope', 'scopeRoot', 'scopedBefore', 'scopedAfter', 'gate', 'pageWide'])
export const PRODUCT_A11Y_PAGE_WIDE_FIELDS = freezeRecord(['scope', 'root', 'informational', 'violations', 'blocking', 'blockingIds', 'incomplete', 'passes'])
export const PRODUCT_A11Y_SCOPES = Object.freeze({
  gated: 'product-view',
  page: 'page',
  pageRoot: 'document',
})

/** @type {Readonly<Record<string, number>>} */
const PRODUCT_A11Y_IMPACT_RANK = Object.freeze({
  minor: 1,
  moderate: 2,
  serious: 3,
  critical: 4,
})

/**
 * @typedef {object} CompactAxeScan
 * @property {string[]} tags
 * @property {{ id: string, impact: string | null, nodes: string[][] }[]} violations
 * @property {string[]} incomplete
 * @property {number} passes
 */

/**
 * @typedef {object} ProductA11yBaselineEntry
 * @property {string} id
 * @property {string} impact
 * @property {number} nodes
 * @property {readonly string[]} themes
 */

/**
 * @typedef {object} ProductA11yGateReceipt
 * @property {string} policy
 * @property {string} point
 * @property {string} observedSection
 * @property {'pass' | 'fail'} result
 * @property {number} measured
 * @property {number} baseline
 */

/**
 * @typedef {object} ProductScopedSummary
 * @property {number} violations
 * @property {string[]} ids
 * @property {string[]} incomplete
 * @property {number} passes
 */

/**
 * @typedef {object} ProductAccessibilityRecord
 * @property {string} policy
 * @property {string} gatedScope
 * @property {string} scopeRoot
 * @property {ProductScopedSummary} scopedBefore
 * @property {ProductScopedSummary} scopedAfter
 * @property {{ before: ProductA11yGateReceipt, after: ProductA11yGateReceipt }} gate
 * @property {{ scope: string, root: string, informational: boolean, violations: number, blocking: number, blockingIds: string[], incomplete: string[], passes: number }} pageWide
 */

/**
 * Assert a compact axe scan holds the shared AXE_RESULT_FIELDS shape.
 * @param {unknown} scan
 * @param {string} part
 * @param {string} path
 * @param {string} [label]
 * @returns {asserts scan is CompactAxeScan}
 */
export function assertProductAxeScanShape(scan, part, path, label = 'product producer') {
  assertExactFields(scan, [...AXE_RESULT_FIELDS], label, path)
  const report = /** @type {Record<string, unknown>} */ (scan)
  if (!Array.isArray(report.violations)) {
    throw new Error(
      `${label}: malformed accessibility scan for field "violations" at path ${path}; part ${JSON.stringify(part)}; ` +
      'repair: record the compact report produced by scanAxe without dropping violations.',
    )
  }
}

/**
 * Run a scoped product-view axe scan and verify its compact shape.
 * @param {import('@playwright/test').Page} page
 * @param {string} part
 * @param {string} root
 * @param {string} [label]
 * @returns {Promise<CompactAxeScan>}
 */
export async function scanProductViewAxe(page, part, root, label = 'product producer') {
  assertNonEmptyString(root, 'scopeRoot', 'evidence.axe.scopeRoot')
  const scan = await scanAxe(page, { root })
  assertProductAxeScanShape(scan, part, 'evidence.axe.scoped', label)
  return scan
}

/**
 * Summarize a compact axe scan for baseline-delta gating.
 * @param {CompactAxeScan} scan
 * @returns {{ id: string, impact: string | null, nodeCount: number }[]}
 */
export function summarizeAxeForGate(scan) {
  return scan.violations.map((entry) => ({
    id: entry.id,
    impact: entry.impact,
    nodeCount: entry.nodes.length,
  }))
}

/**
 * Validate one declared accessibility baseline entry.
 * @param {unknown} entry
 * @param {string} point
 * @param {string} label
 * @returns {ProductA11yBaselineEntry}
 */
function validateProductAxeBaselineEntry(entry, point, label) {
  assertExactFields(entry, ['id', 'impact', 'nodes', 'themes'], label, `a11y.baseline.${point}`)
  const candidate = /** @type {Record<string, unknown>} */ (entry)
  assertNonEmptyString(candidate.id, 'id', `a11y.baseline.${point}.id`)
  if (typeof candidate.impact !== 'string' || !Object.hasOwn(PRODUCT_A11Y_IMPACT_RANK, candidate.impact)) {
    throw new Error(
      `${label}: unknown impact ${JSON.stringify(candidate.impact)} for field "impact" at path a11y.baseline.${point}.impact; ` +
      `repair: use one of ${Object.keys(PRODUCT_A11Y_IMPACT_RANK).join(', ')}.`,
    )
  }
  assertIntegerInRange(candidate.nodes, 'nodes', `a11y.baseline.${point}.nodes`, { min: 0, max: Number.MAX_SAFE_INTEGER })
  if (
    !Array.isArray(candidate.themes)
    || candidate.themes.length === 0
    || candidate.themes.some((t) => typeof t !== 'string' || !/** @type {readonly string[]} */ (THEME_NAMES).includes(t))
  ) {
    throw new Error(
      `${label}: invalid themes ${JSON.stringify(candidate.themes)} at path a11y.baseline.${point}.themes; ` +
      `repair: list non-empty themes drawn from ${THEME_NAMES.join(', ')}.`,
    )
  }
  return /** @type {ProductA11yBaselineEntry} */ (candidate)
}

/**
 * Gate a scoped product-view scan against a declared per-point baseline.
 * Fails closed on any new violation rule ID, increased violating node count, or
 * escalated impact severity. Improvement never fails.
 * @param {object} input
 * @param {string} [label]
 * @returns {ProductA11yGateReceipt}
 */
export function assertProductAxeBaselineDelta(input, label = 'product producer') {
  const hasBaseline = isPlainRecord(input) && 'baseline' in input
  assertExactFields(
    input,
    hasBaseline ? ['point', 'measured', 'observedSection', 'artifactPath', 'baseline'] : ['point', 'measured', 'observedSection', 'artifactPath'],
    label,
    'a11y.gate',
  )
  const record = /** @type {Record<string, unknown>} */ (input)
  if (typeof record.point !== 'string' || !PRODUCT_A11Y_POINTS.includes(record.point)) {
    throw new Error(
      `${label}: unknown accessibility point ${JSON.stringify(record.point)} at path a11y.gate.point; ` +
      `repair: use one of ${PRODUCT_A11Y_POINTS.join(', ')}.`,
    )
  }
  const point = record.point
  assertNonEmptyString(record.observedSection, 'observedSection', 'a11y.gate.observedSection')
  assertNonEmptyString(record.artifactPath, 'artifactPath', 'a11y.gate.artifactPath')
  const declared = hasBaseline ? record.baseline : []
  if (!Array.isArray(declared)) {
    throw new Error(
      `${label}: invalid accessibility baseline at path a11y.gate.baseline; ` +
      'repair: pass an array of baseline entries.',
    )
  }
  const baseline = declared.map((entry) => validateProductAxeBaselineEntry(entry, point, label))
  if (!Array.isArray(record.measured)) {
    throw new Error(
      `${label}: invalid scoped measurement at path a11y.gate.measured; ` +
      'repair: pass the scoped violation summaries observed at this point.',
    )
  }
  const baselineById = new Map(baseline.map((entry) => [entry.id, entry]))
  for (const item of record.measured) {
    assertExactFields(item, ['id', 'impact', 'nodeCount'], label, 'a11y.gate.measured')
    const entry = /** @type {{ id: string, impact: string | null, nodeCount: number }} */ (item)
    assertNonEmptyString(entry.id, 'id', 'a11y.gate.measured.id')
    assertIntegerInRange(entry.nodeCount, 'nodeCount', 'a11y.gate.measured.nodeCount', { min: 0, max: Number.MAX_SAFE_INTEGER })
    const observedText = `id ${JSON.stringify(entry.id)} (impact ${JSON.stringify(entry.impact)}, ${entry.nodeCount} nodes)`
    const known = baselineById.get(entry.id)
    if (!known) {
      throw new Error(
        `${label}: accessibility regression at path a11y.gate.measured; observed ${observedText} at point ${JSON.stringify(point)}, absent from baseline (recorded at ${JSON.stringify(record.artifactPath)}); ` +
        'repair: fix the scoped product-view violation or update the reviewed baseline.',
      )
    }
    if (entry.nodeCount > known.nodes) {
      throw new Error(
        `${label}: accessibility regression at path a11y.gate.measured; observed ${observedText} at point ${JSON.stringify(point)}, exceeding baseline ${known.nodes} nodes (recorded at ${JSON.stringify(record.artifactPath)}); ` +
        'repair: fix the extra violating nodes or update the reviewed baseline.',
      )
    }
    const seenRank = entry.impact ? (PRODUCT_A11Y_IMPACT_RANK[entry.impact] ?? 0) : 0
    const allowedRank = PRODUCT_A11Y_IMPACT_RANK[known.impact] ?? 0
    if (seenRank > allowedRank) {
      throw new Error(
        `${label}: accessibility impact escalation at path a11y.gate.measured; observed ${observedText} at point ${JSON.stringify(point)}, exceeding baseline impact ${JSON.stringify(known.impact)} (recorded at ${JSON.stringify(record.artifactPath)}); ` +
        'repair: fix the escalated violation.',
      )
    }
  }
  return freezeRecord({
    policy: PRODUCT_A11Y_POLICY,
    point,
    observedSection: record.observedSection,
    result: /** @type {'pass'} */ ('pass'),
    measured: record.measured.length,
    baseline: baseline.length,
  })
}

/**
 * Summarize a compact scoped scan for `record.accessibility`.
 * @param {CompactAxeScan} scan
 * @returns {ProductScopedSummary}
 */
function summarizeScopedScan(scan) {
  return {
    violations: scan.violations.length,
    ids: scan.violations.map((entry) => entry.id),
    incomplete: [...scan.incomplete],
    passes: scan.passes,
  }
}

/**
 * Assemble the structured `record.json` accessibility evidence block keeping
 * the page-wide census nested and explicitly marked `informational: true`.
 * @param {{ scopeRoot: string, pageWide: CompactAxeScan, scopedBefore: CompactAxeScan, scopedAfter: CompactAxeScan, gateBefore: ProductA11yGateReceipt, gateAfter: ProductA11yGateReceipt }} input
 * @param {string} [label]
 * @returns {ProductAccessibilityRecord}
 */
export function buildProductAccessibilityEvidence(input, label = 'product producer') {
  assertExactFields(
    input,
    ['scopeRoot', 'pageWide', 'scopedBefore', 'scopedAfter', 'gateBefore', 'gateAfter'],
    label,
    'record.accessibility',
  )
  assertNonEmptyString(input.scopeRoot, 'scopeRoot', 'record.accessibility.scopeRoot')
  const blocking = /** @type {CompactAxeScan['violations']} */ (seriousViolations(input.pageWide))
  return {
    policy: PRODUCT_A11Y_POLICY,
    gatedScope: PRODUCT_A11Y_SCOPES.gated,
    scopeRoot: input.scopeRoot,
    scopedBefore: summarizeScopedScan(input.scopedBefore),
    scopedAfter: summarizeScopedScan(input.scopedAfter),
    gate: {
      before: { ...input.gateBefore },
      after: { ...input.gateAfter },
    },
    pageWide: {
      scope: PRODUCT_A11Y_SCOPES.page,
      root: PRODUCT_A11Y_SCOPES.pageRoot,
      informational: true,
      violations: input.pageWide.violations.length,
      blocking: blocking.length,
      blockingIds: blocking.map((entry) => entry.id),
      incomplete: [...input.pageWide.incomplete],
      passes: input.pageWide.passes,
    },
  }
}

/**
 * Verifier-facing reader for `record.accessibility`. Verdict comes exclusively
 * from the gated product-view baseline receipts (`gate.before` and `gate.after`),
 * never from the nested informational page-wide census. Refuses swapped before/after
 * scans or mismatched scoped-vs-gate counts.
 * @param {unknown} accessibility
 * @param {{ initialLabel: string, initialSection: string, action: { label: string, to: string }, selectors: { sectionView: string }, a11yScopeRoot?: string }} route
 * @param {{ label?: string, expectedScopeRoot?: string }} [options]
 * @returns {Readonly<{ policy: string, gatedScope: string, scopeRoot: string, result: 'pass' | 'fail', points: { before: ProductA11yGateReceipt, after: ProductA11yGateReceipt } }>}
 */
export function readProductAccessibilityVerdict(accessibility, route, options = {}) {
  const {
    label = 'product producer',
    expectedScopeRoot = route.a11yScopeRoot ?? route.selectors.sectionView,
  } = options
  const pointLabels = productA11yPointLabels(route)
  const pointSections = productA11yPointSections(route)
  assertExactFields(accessibility, [...PRODUCT_A11Y_RECORD_FIELDS], label, 'record.accessibility')
  const record = /** @type {Record<string, unknown>} */ (accessibility)
  if (record.policy !== PRODUCT_A11Y_POLICY) {
    throw new Error(
      `${label}: unknown accessibility policy ${JSON.stringify(record.policy)} at path record.accessibility.policy; ` +
      `repair: record ${JSON.stringify(PRODUCT_A11Y_POLICY)}.`,
    )
  }
  if (record.gatedScope !== PRODUCT_A11Y_SCOPES.gated) {
    throw new Error(
      `${label}: mislabeled gated scope ${JSON.stringify(record.gatedScope)} at path record.accessibility.gatedScope; ` +
      `repair: record ${JSON.stringify(PRODUCT_A11Y_SCOPES.gated)}.`,
    )
  }
  if (record.scopeRoot !== expectedScopeRoot) {
    throw new Error(
      `${label}: mislabeled scopeRoot ${JSON.stringify(record.scopeRoot)} at path record.accessibility.scopeRoot; ` +
      `expected ${JSON.stringify(expectedScopeRoot)}; repair: record the exact selector the gated scan covered.`,
    )
  }

  assertExactFields(record.gate, [...PRODUCT_A11Y_GATE_POINTS], label, 'record.accessibility.gate')
  const gate = /** @type {Record<string, Record<string, unknown>>} */ (record.gate)
  for (const point of /** @type {('before' | 'after')[]} */ (['before', 'after'])) {
    const receipt = gate[point]
    const slot = `record.accessibility.gate.${point}`
    assertExactFields(receipt, [...PRODUCT_A11Y_GATE_RECEIPT_FIELDS], label, slot)
    if (receipt.policy !== PRODUCT_A11Y_POLICY) {
      throw new Error(
        `${label}: foreign gate policy ${JSON.stringify(receipt.policy)} at path ${slot}.policy; ` +
        `repair: run under ${JSON.stringify(PRODUCT_A11Y_POLICY)}.`,
      )
    }
    const declaredPoint = PRODUCT_A11Y_GATE_POINT_SLOTS[point]
    if (typeof receipt.point !== 'string' || !PRODUCT_A11Y_POINTS.includes(receipt.point)) {
      throw new Error(
        `${label}: unknown gate point ${JSON.stringify(receipt.point)} at path ${slot}.point; ` +
        `repair: use one of ${PRODUCT_A11Y_POINTS.join(', ')}.`,
      )
    }
    const declaredLabel = pointLabels[/** @type {'initial' | 'after-action'} */ (declaredPoint)]
    if (receipt.point !== declaredPoint || receipt.observedSection !== declaredLabel) {
      throw new Error(
        `${label}: mismatched gate observation at path ${slot}.observedSection; expected point ${JSON.stringify(declaredPoint)} (${JSON.stringify(pointSections[/** @type {'initial' | 'after-action'} */ (declaredPoint)])} -> ${JSON.stringify(declaredLabel)}) but got ${JSON.stringify(receipt.point)} (${JSON.stringify(receipt.observedSection)}); ` +
        'repair: capture each scan at its own observation point beside the live active section label.',
      )
    }
    if (receipt.result !== 'pass' && receipt.result !== 'fail') {
      throw new Error(
        `${label}: unknown gate result ${JSON.stringify(receipt.result)} at path ${slot}.result; repair: record "pass" or "fail".`,
      )
    }
    assertIntegerInRange(receipt.measured, 'measured', `${slot}.measured`, { min: 0, max: Number.MAX_SAFE_INTEGER })
    assertIntegerInRange(receipt.baseline, 'baseline', `${slot}.baseline`, { min: 0, max: Number.MAX_SAFE_INTEGER })

    const scopedName = point === 'before' ? 'scopedBefore' : 'scopedAfter'
    const scopedPath = `record.accessibility.${scopedName}`
    const scoped = /** @type {Record<string, unknown>} */ (record[scopedName])
    assertExactFields(scoped, ['violations', 'ids', 'incomplete', 'passes'], label, scopedPath)
    assertIntegerInRange(scoped.violations, 'violations', `${scopedPath}.violations`, { min: 0, max: Number.MAX_SAFE_INTEGER })
    if (scoped.violations !== receipt.measured) {
      throw new Error(
        `${label}: ${scopedPath}.violations (${scoped.violations}) contradicts ${slot}.measured (${receipt.measured}); ` +
        'repair: record the exact scoped scan count paired with the gate receipt.',
      )
    }
  }

  const pageWide = /** @type {Record<string, unknown>} */ (record.pageWide)
  assertExactFields(pageWide, [...PRODUCT_A11Y_PAGE_WIDE_FIELDS], label, 'record.accessibility.pageWide')
  if (pageWide.informational !== true) {
    throw new Error(
      `${label}: pageWide census must mark informational: true at path record.accessibility.pageWide.informational; ` +
      'repair: keep page-wide census informational so gated verdict stays authoritative.',
    )
  }
  assertNonEmptyString(pageWide.scope, 'scope', 'record.accessibility.pageWide.scope')
  assertNonEmptyString(pageWide.root, 'root', 'record.accessibility.pageWide.root')
  for (const field of ['violations', 'blocking', 'passes']) {
    assertIntegerInRange(pageWide[field], field, `record.accessibility.pageWide.${field}`, { min: 0, max: Number.MAX_SAFE_INTEGER })
  }
  assertStringList(pageWide.blockingIds, 'blockingIds', 'record.accessibility.pageWide.blockingIds')
  assertStringList(pageWide.incomplete, 'incomplete', 'record.accessibility.pageWide.incomplete')

  const pass = gate.before.result === 'pass' && gate.after.result === 'pass'
  return freezeRecord({
    policy: /** @type {string} */ (record.policy),
    gatedScope: /** @type {string} */ (record.gatedScope),
    scopeRoot: /** @type {string} */ (record.scopeRoot),
    result: /** @type {'pass' | 'fail'} */ (pass ? 'pass' : 'fail'),
    points: {
      before: /** @type {ProductA11yGateReceipt} */ ({ ...gate.before }),
      after: /** @type {ProductA11yGateReceipt} */ ({ ...gate.after }),
    },
  })
}
