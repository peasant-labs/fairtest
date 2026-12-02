// @ts-check

// Route definition, theme normalization, observation clock ordering, and
// host-contract proof construction for mounted product targets.
// Browser-peer-free: consumes core/values and host-contract contracts only.

import { assertExactFields, assertIntegerInRange, assertNonEmptyString, assertStringList, freezeRecord, isPlainRecord } from '../core/values.mjs'
import { THEME_NAMES, validateThemeObservation } from '../host-contract/kinds.mjs'
import { validateTargetIdentity } from '../host-contract/targets.mjs'
import { PRODUCT_ONLY_FIELDS, validateNamedResult, validateObservedPart, validateProductResolution } from '../host-contract/resolution.mjs'

/**
 * Expected field sets for product resolution proof records.
 */
export const PRODUCT_PROOF_RECORD_SCHEMA = freezeRecord({
  kind: 'product',
  fields: ['kind', 'identity', 'chrome', 'body', 'route', 'activeSection', 'view', 'theme'],
  fieldsWithAction: ['kind', 'identity', 'chrome', 'body', 'route', 'activeSection', 'view', 'theme', 'action'],
  partFields: ['observed', 'observedAtMs'],
  themeFields: ['expected', 'observed', 'source', 'observedAtMs'],
  actionFields: ['name', 'completed', 'observedAtMs'],
  identityFields: ['kind', 'id', 'createdAtMs'],
})

/**
 * Parts measured during the single initial pre-action surface probe.
 * @type {readonly string[]}
 */
export const PRODUCT_PRE_ACTION_PARTS = freezeRecord(['chrome', 'body', 'route'])

const REQUIRED_SELECTOR_KEYS = [
  'shell',
  'chrome',
  'body',
  'activeView',
  'sectionNav',
  'sectionItem',
  'activeSectionItem',
  'activeSection',
  'sectionView',
]

/**
 * @typedef {object} ProductNoticeComputedProbe
 * @property {string} name
 * @property {string} selector
 * @property {string} property
 * @property {string} [equals]
 * @property {string} [token]
 */

/**
 * @typedef {object} ProductNoticeSpec
 * @property {string} name
 * @property {string} selector
 * @property {string} status
 * @property {readonly string[]} absent
 * @property {readonly ProductNoticeComputedProbe[]} computed
 */

/**
 * @typedef {object} ProductRouteSpec
 * @property {string} key
 * @property {string} route
 * @property {Record<'shell'|'chrome'|'body'|'activeView'|'sectionNav'|'sectionItem'|'activeSectionItem'|'activeSection'|'sectionView', string>} selectors
 * @property {readonly string[]} sections
 * @property {string} initialSection
 * @property {string} initialLabel
 * @property {{ name: string, from: string, to: string, label: string }} action
 * @property {ProductNoticeSpec | null} [notice]
 * @property {string} [a11yScopeRoot]
 */

/**
 * Normalize a rendered attribute value into a closed theme name (`dark` | `light`).
 * Applications that render a theme as an absent/empty attribute can specify
 * `allowAbsentAs` (defaulting to `'dark'`), or set `allowAbsentAs: null` to
 * require explicit `dark` or `light`.
 * @param {unknown} rawAttributeValue
 * @param {{ allowAbsentAs?: import('../host-contract/kinds.mjs').ThemeName | null, label?: string }} [options]
 * @returns {import('../host-contract/kinds.mjs').ThemeName}
 */
export function normalizeRenderedTheme(rawAttributeValue, { allowAbsentAs = 'dark', label = 'product target' } = {}) {
  if (rawAttributeValue === 'dark' || rawAttributeValue === 'light') {
    return rawAttributeValue
  }
  if (
    (rawAttributeValue === undefined || rawAttributeValue === null || rawAttributeValue === '')
    && allowAbsentAs !== null
    && /** @type {readonly string[]} */ (THEME_NAMES).includes(allowAbsentAs)
  ) {
    return allowAbsentAs
  }
  throw new Error(
    `${label}: unexpected rendered theme ${JSON.stringify(rawAttributeValue)} for field "renderedAttribute" at path theme.renderedAttribute; ` +
    `repair: render data-theme="dark" or data-theme="light"${allowAbsentAs ? ` (absent/empty defaults to ${JSON.stringify(allowAbsentAs)})` : ''}.`,
  )
}

/**
 * Validate a theme observation record and reject expected/observed contradictions.
 * @param {unknown} observation
 * @param {string} [label]
 * @returns {import('../host-contract/kinds.mjs').ThemeObservation}
 */
export function assertProductThemeObservation(observation, label = 'product target') {
  if (observation === null || observation === undefined) {
    throw new Error(
      `${label}: missing theme observation for field "themeObservation" at path proof.themeObservation; ` +
      'repair: read the rendered attribute after mount and before interaction, then validate it against the expected row theme.',
    )
  }
  const validated = validateThemeObservation(observation, label)
  if (validated.expected !== validated.observed) {
    throw new Error(
      `${label}: contradictory theme observation for field "observed" at path theme.observed; ` +
      `expected ${JSON.stringify(validated.expected)} but rendered ${JSON.stringify(validated.observed)}; ` +
      'repair: serve the route for the expected theme and verify the rendered root attribute.',
    )
  }
  return validated
}

/**
 * Normalize a raw rendered theme attribute, attach provenance/timestamp, and
 * assert it agrees with the requested theme.
 * @param {object} input
 * @param {string} [label]
 * @returns {import('../host-contract/kinds.mjs').ThemeObservation}
 */
export function observeProductTheme(input = {}, label = 'product target') {
  const hasDefault = isPlainRecord(input) && 'allowAbsentAs' in input
  assertExactFields(
    input,
    hasDefault
      ? ['expected', 'renderedAttribute', 'source', 'observedAtMs', 'allowAbsentAs']
      : ['expected', 'renderedAttribute', 'source', 'observedAtMs'],
    label,
    'theme',
  )
  const record = /** @type {Record<string, unknown>} */ (input)
  if (typeof record.expected !== 'string' || !/** @type {readonly string[]} */ (THEME_NAMES).includes(record.expected)) {
    throw new Error(
      `${label}: unknown row theme ${JSON.stringify(record.expected)} for field "expected" at path theme.expected; ` +
      `repair: use one of ${THEME_NAMES.join(', ')} for "expected".`,
    )
  }
  const allowAbsentAs = hasDefault
    ? /** @type {import('../host-contract/kinds.mjs').ThemeName | null | undefined} */ (record.allowAbsentAs)
    : 'dark'
  const observed = normalizeRenderedTheme(record.renderedAttribute, { allowAbsentAs, label })
  return assertProductThemeObservation({
    expected: record.expected,
    observed,
    source: record.source,
    observedAtMs: record.observedAtMs,
  }, label)
}

/**
 * Validate and freeze a consumer's product route descriptor.
 * @param {unknown} spec
 * @param {string} [label]
 * @returns {Readonly<ProductRouteSpec & { a11yScopeRoot: string, notice: ProductNoticeSpec | null }>}
 */
export function defineProductRoute(spec, label = 'product route') {
  if (!isPlainRecord(spec)) {
    throw new Error(`${label}: expected a plain route object at path route; repair: declare route key, route path, selectors, sections, initialSection, initialLabel, and action.`)
  }
  const allowed = ['key', 'route', 'selectors', 'sections', 'initialSection', 'initialLabel', 'action']
  if ('notice' in spec) allowed.push('notice')
  if ('a11yScopeRoot' in spec) allowed.push('a11yScopeRoot')
  assertExactFields(spec, allowed, label, 'route')

  assertNonEmptyString(spec.key, 'key', 'route.key')
  assertNonEmptyString(spec.route, 'route', 'route.route')
  assertExactFields(spec.selectors, REQUIRED_SELECTOR_KEYS, label, 'route.selectors')
  const selectors = /** @type {Record<string, unknown>} */ (spec.selectors)
  for (const key of REQUIRED_SELECTOR_KEYS) {
    assertNonEmptyString(selectors[key], key, `route.selectors.${key}`)
  }
  assertStringList(spec.sections, 'sections', 'route.sections')
  const sections = /** @type {string[]} */ (spec.sections)
  assertNonEmptyString(spec.initialSection, 'initialSection', 'route.initialSection')
  assertNonEmptyString(spec.initialLabel, 'initialLabel', 'route.initialLabel')
  assertExactFields(spec.action, ['name', 'from', 'to', 'label'], label, 'route.action')
  const action = /** @type {{ name: string, from: string, to: string, label: string }} */ (spec.action)
  assertNonEmptyString(action.name, 'name', 'route.action.name')
  assertNonEmptyString(action.from, 'from', 'route.action.from')
  assertNonEmptyString(action.to, 'to', 'route.action.to')
  assertNonEmptyString(action.label, 'label', 'route.action.label')

  if (action.from !== spec.initialSection || !sections.includes(/** @type {string} */ (spec.initialSection)) || !sections.includes(action.to)) {
    throw new Error(
      `${label}: route ${JSON.stringify(spec.key)} action transition ${JSON.stringify(action.from)} -> ${JSON.stringify(action.to)} disagrees with initialSection ${JSON.stringify(spec.initialSection)} and sections ${JSON.stringify(sections)} at path route.initialSection; ` +
      'repair: open the route on action.from and declare both sections in route.sections.',
    )
  }

  let a11yScopeRoot = /** @type {string} */ (selectors.sectionView)
  if ('a11yScopeRoot' in spec && spec.a11yScopeRoot !== undefined) {
    assertNonEmptyString(spec.a11yScopeRoot, 'a11yScopeRoot', 'route.a11yScopeRoot')
    a11yScopeRoot = spec.a11yScopeRoot
  }

  return freezeRecord(/** @type {ProductRouteSpec & { a11yScopeRoot: string, notice: ProductNoticeSpec | null }} */ ({
    key: spec.key,
    route: spec.route,
    selectors: /** @type {ProductRouteSpec['selectors']} */ (spec.selectors),
    sections: [...sections],
    initialSection: spec.initialSection,
    initialLabel: spec.initialLabel,
    action,
    notice: spec.notice ? /** @type {ProductNoticeSpec} */ (spec.notice) : null,
    a11yScopeRoot,
  }))
}

/**
 * Expected section id per scoped observation point on a route.
 * @param {{ initialSection: string, action: { to: string } }} route
 * @returns {Readonly<{ initial: string, 'after-action': string }>}
 */
export function productA11yPointSections(route) {
  return freezeRecord({ initial: route.initialSection, 'after-action': route.action.to })
}

/**
 * Expected rendered section label per scoped observation point on a route.
 * @param {{ initialLabel: string, action: { label: string } }} route
 * @returns {Readonly<{ initial: string, 'after-action': string }>}
 */
export function productA11yPointLabels(route) {
  return freezeRecord({ initial: route.initialLabel, 'after-action': route.action.label })
}

/**
 * Verify observation timestamps are genuine monotonic clock readings captured at
 * each measurement window rather than synthetic offsets.
 * @param {{ rowStartedAtMs: number, chrome: number, body: number, route: number, theme: number, action: number }} input
 * @param {string} [label]
 * @returns {void}
 */
export function assertProductObservationTimes(input, label = 'product producer') {
  const wanted = ['rowStartedAtMs', ...PRODUCT_PRE_ACTION_PARTS, 'theme', 'action']
  assertExactFields(input, wanted, label, 'producer.observationTimes')
  const times = /** @type {Record<string, unknown>} */ (input)
  for (const key of wanted) {
    assertIntegerInRange(times[key], key, `producer.observationTimes.${key}`, { min: 0, max: Number.MAX_SAFE_INTEGER })
  }
  const nums = /** @type {Record<string, number>} */ (input)
  for (const part of PRODUCT_PRE_ACTION_PARTS) {
    if (nums[part] !== nums.chrome) {
      throw new Error(
        `${label}: pre-action part ${JSON.stringify(part)} claims timestamp ${nums[part]} distinct from shared window ${nums.chrome} at path resolution.${part}.observedAtMs; ` +
        'repair: capture one clock reading immediately after the initial surface probe for chrome, body, and route.',
      )
    }
    if (nums[part] <= nums.rowStartedAtMs) {
      throw new Error(
        `${label}: part ${JSON.stringify(part)} timestamp ${nums[part]} is at or before rowStartedAtMs ${nums.rowStartedAtMs} at path resolution.${part}.observedAtMs; ` +
        'repair: capture the clock reading after the observation completes rather than deriving from row start.',
      )
    }
  }
  for (const [earlier, later] of /** @type {const} */ ([['chrome', 'theme'], ['theme', 'action']])) {
    if (nums[later] < nums[earlier]) {
      throw new Error(
        `${label}: ${JSON.stringify(later)} timestamp ${nums[later]} precedes ${JSON.stringify(earlier)} timestamp ${nums[earlier]} at path resolution.${later}.observedAtMs; ` +
        'repair: read the wall clock sequentially at each observation point.',
      )
    }
  }
}

/**
 * Assemble and validate a frozen ProductResolution proof record from separately
 * observed parts, theme observation, section states, and optional action.
 * @param {object} input
 * @param {{ label?: string, allowedInitialSections?: readonly string[], allowedSections?: readonly string[], allowedActions?: Readonly<Record<string, { name: string, from: string, to: string }>> }} [options]
 * @returns {import('../host-contract/resolution.mjs').ProductResolution}
 */
export function buildProductProof(input = {}, options = {}) {
  const {
    label = 'product proof',
    allowedInitialSections,
    allowedSections,
    allowedActions,
  } = options
  if (!isPlainRecord(input) || Object.keys(input).length === 0) {
    throw new Error(
      `${label}: missing product proof input at path proof; ` +
      'repair: observe chrome, body, route, activeSection, view, and theme before building the proof.',
    )
  }
  if ('mounted' in input) {
    throw new Error(
      `${label}: blanket mounted flag is not a valid proof field at path proof.mounted; ` +
      'repair: observe chrome, body, route, activeSection, and view separately.',
    )
  }
  const hasAction = 'action' in input
  const expected = hasAction
    ? ['rowTheme', 'identity', 'chrome', 'body', 'route', 'activeSection', 'view', 'themeObservation', 'initialSection', 'activeSectionId', 'action']
    : ['rowTheme', 'identity', 'chrome', 'body', 'route', 'activeSection', 'view', 'themeObservation', 'initialSection', 'activeSectionId']
  assertExactFields(input, expected, label, 'proof')
  const record = /** @type {Record<string, unknown>} */ (input)
  if (typeof record.rowTheme !== 'string' || !/** @type {readonly string[]} */ (THEME_NAMES).includes(record.rowTheme)) {
    throw new Error(
      `${label}: unknown row theme ${JSON.stringify(record.rowTheme)} for field "rowTheme" at path proof.rowTheme; ` +
      `repair: use one of ${THEME_NAMES.join(', ')} for "rowTheme".`,
    )
  }
  const identity = validateTargetIdentity(record.identity, 'product', label)
  const theme = assertProductThemeObservation(record.themeObservation, label)
  if (record.rowTheme !== theme.expected) {
    throw new Error(
      `${label}: rowTheme ${JSON.stringify(record.rowTheme)} disagrees with observed theme.expected ${JSON.stringify(theme.expected)} at path proof.rowTheme; ` +
      'repair: match rowTheme to the requested theme.',
    )
  }

  /** @type {Record<string, import('../host-contract/resolution.mjs').ObservedPart>} */
  const parts = {}
  for (const part of PRODUCT_ONLY_FIELDS) {
    parts[part] = validateObservedPart(record[part], label, `resolution.${part}`)
  }

  assertNonEmptyString(record.initialSection, 'initialSection', 'proof.initialSection')
  assertNonEmptyString(record.activeSectionId, 'activeSectionId', 'proof.activeSectionId')
  if (allowedInitialSections && !allowedInitialSections.includes(record.initialSection)) {
    throw new Error(
      `${label}: unexpected initialSection ${JSON.stringify(record.initialSection)} at path proof.initialSection; ` +
      `repair: start from one of ${allowedInitialSections.join(', ')}.`,
    )
  }
  if (allowedSections && !allowedSections.includes(record.activeSectionId)) {
    throw new Error(
      `${label}: unknown activeSectionId ${JSON.stringify(record.activeSectionId)} at path proof.activeSectionId; ` +
      `repair: select one of ${allowedSections.join(', ')}.`,
    )
  }

  let action = null
  if (hasAction) {
    action = validateNamedResult(record.action, label, 'resolution.action')
    if (allowedActions) {
      const reg = allowedActions[action.name]
      if (!reg) {
        throw new Error(
          `${label}: unregistered action ${JSON.stringify(action.name)} at path proof.action; ` +
          `repair: register the action or use one of ${Object.keys(allowedActions).join(', ')}.`,
        )
      }
      if (record.initialSection !== reg.from) {
        throw new Error(
          `${label}: action ${JSON.stringify(action.name)} starts from ${JSON.stringify(reg.from)} but proof.initialSection is ${JSON.stringify(record.initialSection)}; ` +
          'repair: start the row on the registered initial section.',
        )
      }
      if (record.activeSectionId !== reg.to) {
        throw new Error(
          `${label}: action ${JSON.stringify(action.name)} targets ${JSON.stringify(reg.to)} but proof.activeSectionId is ${JSON.stringify(record.activeSectionId)}; ` +
          'repair: complete the transition to the target section.',
        )
      }
    } else if (record.activeSectionId === record.initialSection) {
      throw new Error(
        `${label}: action ${JSON.stringify(action.name)} left activeSectionId unchanged at ${JSON.stringify(record.activeSectionId)} at path proof.activeSectionId; ` +
        'repair: verify the action moved the active section before recording completion.',
      )
    }
  } else if (record.activeSectionId !== record.initialSection) {
    throw new Error(
      `${label}: activeSectionId moved to ${JSON.stringify(record.activeSectionId)} from ${JSON.stringify(record.initialSection)} without a completed action at path proof.activeSectionId; ` +
      'repair: keep activeSectionId on initialSection until the action completes.',
    )
  }

  /** @type {Record<string, unknown>} */
  const candidate = { kind: 'product', identity, ...parts, theme }
  if (action) candidate.action = action
  return validateProductResolution(candidate, label)
}
