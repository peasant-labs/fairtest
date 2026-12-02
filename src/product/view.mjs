// @ts-check

// Rendered active-view measurement guard and body/view record builders for
// mounted product targets. Browser-peer-free: validates observed view metrics
// and re-exports the self-contained in-page measureProductView probe.

import { assertExactFields, assertIntegerInRange, freezeRecord } from '../core/values.mjs'
import { measureProductView } from './dom-probes.mjs'

export { measureProductView }

/**
 * Closed set of modes in which an active view root is present in the DOM yet
 * fails to render visibly inside the mounted stage.
 * @type {readonly string[]}
 */
export const PRODUCT_UNRENDERED_MODES = freezeRecord([
  'display-none',
  'visibility-hidden',
  'opacity-zero',
  'zero-size',
  'clipped',
])

/**
 * Exact fields carried on each per-root unrendered refusal object.
 * @type {readonly string[]}
 */
export const PRODUCT_UNRENDERED_REFUSAL_FIELDS = freezeRecord([
  'mode',
  'display',
  'visibility',
  'opacity',
  'width',
  'height',
  'intersectsStage',
])

/**
 * Default minimum descendant element count inside the rendered active view.
 * @type {number}
 */
export const PRODUCT_MIN_BODY_DESCENDANTS = 20

/**
 * Default minimum trimmed character count inside the rendered active view.
 * @type {number}
 */
export const PRODUCT_MIN_BODY_TEXT_LENGTH = 200

/**
 * @typedef {object} ProductUnrenderedRefusal
 * @property {string} mode
 * @property {string} display
 * @property {string} visibility
 * @property {number} opacity
 * @property {number} width
 * @property {number} height
 * @property {boolean} intersectsStage
 */

/**
 * @typedef {object} ProductActiveViewMeasurement
 * @property {number} roots
 * @property {number} rendered
 * @property {number} descendants
 * @property {number} textLength
 */

/**
 * @typedef {object} ProductViewMeasurement
 * @property {ProductActiveViewMeasurement & { refusals: ProductUnrenderedRefusal[] }} activeView
 * @property {{ descendants: number, textLength: number }} container
 */

/**
 * @typedef {object} ProductActiveViewGuardContext
 * @property {string} label
 * @property {string} part
 * @property {string} path
 * @property {string} repair
 * @property {string} [activeViewSelector]
 * @property {string} [containerSelector]
 */

/**
 * Fail-closed guard for a mounted active view at any observation point.
 * Floors are evaluated strictly against rendered active-view roots, never
 * against hidden sibling views sitting inside the container.
 * @param {unknown} observed measurement returned by measureProductView
 * @param {ProductActiveViewGuardContext} [context] diagnostic context
 * @param {{ minDescendants?: number, minTextLength?: number }} [floors] optional custom floors
 * @returns {ProductActiveViewMeasurement} frozen accepted rendered triple + roots count
 */
export function assertProductActiveViewMounted(
  observed,
  context = /** @type {ProductActiveViewGuardContext} */ ({}),
  floors = {},
) {
  const hasSelectors = !!context && typeof context === 'object' && ('activeViewSelector' in context || 'containerSelector' in context)
  const expectedContextFields = ['label', 'part', 'path', 'repair']
  if (hasSelectors && context && typeof context === 'object') {
    if ('activeViewSelector' in context) expectedContextFields.push('activeViewSelector')
    if ('containerSelector' in context) expectedContextFields.push('containerSelector')
  }
  assertExactFields(context, expectedContextFields, 'product producer', 'producer.activeViewContext')
  const {
    label,
    part,
    path,
    repair,
    activeViewSelector = 'active view',
    containerSelector = 'view container',
  } = context

  const minDescendants = floors.minDescendants ?? PRODUCT_MIN_BODY_DESCENDANTS
  const minTextLength = floors.minTextLength ?? PRODUCT_MIN_BODY_TEXT_LENGTH
  assertIntegerInRange(minDescendants, 'minDescendants', 'producer.floors.minDescendants', { min: 1, max: Number.MAX_SAFE_INTEGER })
  assertIntegerInRange(minTextLength, 'minTextLength', 'producer.floors.minTextLength', { min: 1, max: Number.MAX_SAFE_INTEGER })

  assertExactFields(observed, ['activeView', 'container'], 'product producer', `producer.viewObservation.${part}`)
  const measurement = /** @type {ProductViewMeasurement} */ (observed)
  assertExactFields(
    measurement.activeView,
    ['roots', 'rendered', 'descendants', 'textLength', 'refusals'],
    'product producer',
    `producer.activeView.${part}`,
  )
  assertExactFields(
    measurement.container,
    ['descendants', 'textLength'],
    'product producer',
    `producer.viewContainer.${part}`,
  )

  const { roots, rendered, descendants, textLength, refusals } = measurement.activeView
  assertIntegerInRange(roots, 'roots', `producer.activeView.${part}.roots`, { min: 0, max: Number.MAX_SAFE_INTEGER })
  assertIntegerInRange(rendered, 'rendered', `producer.activeView.${part}.rendered`, { min: 0, max: Number.MAX_SAFE_INTEGER })
  assertIntegerInRange(descendants, 'descendants', `producer.activeView.${part}.descendants`, { min: 0, max: Number.MAX_SAFE_INTEGER })
  assertIntegerInRange(textLength, 'textLength', `producer.activeView.${part}.textLength`, { min: 0, max: Number.MAX_SAFE_INTEGER })
  if (!Array.isArray(refusals)) {
    throw new Error(
      `product producer: invalid refusals list at path producer.activeView.${part}.refusals; ` +
      'repair: record per-root unrendered refusals as an array.',
    )
  }

  for (const refusal of refusals) {
    assertExactFields(refusal, [...PRODUCT_UNRENDERED_REFUSAL_FIELDS], 'product producer', `producer.activeView.${part}.refusals`)
    if (typeof refusal.mode !== 'string' || !PRODUCT_UNRENDERED_MODES.includes(refusal.mode)) {
      throw new Error(
        `product producer: unknown unrendered mode ${JSON.stringify(refusal.mode)} for field "mode" at path producer.activeView.${part}.refusals.mode; ` +
        `repair: use one of ${PRODUCT_UNRENDERED_MODES.join(', ')} for "mode".`,
      )
    }
    for (const dimension of /** @type {const} */ (['width', 'height'])) {
      assertIntegerInRange(
        refusal[dimension],
        dimension,
        `producer.activeView.${part}.refusals.${dimension}`,
        { min: 0, max: Number.MAX_SAFE_INTEGER },
      )
    }
    if (typeof refusal.intersectsStage !== 'boolean') {
      throw new Error(
        `product producer: invalid stage intersection ${JSON.stringify(refusal.intersectsStage)} for field "intersectsStage" at path producer.activeView.${part}.refusals.intersectsStage; ` +
        'repair: record whether the refused root still intersects the mounted stage.',
      )
    }
  }

  if (rendered >= 1 && descendants >= minDescendants && textLength >= minTextLength) {
    return freezeRecord({ roots, rendered, descendants, textLength })
  }

  const refused = refusals.length > 0
    ? `${refusals.length} of them render nothing: ${refusals.map((r) => `${r.mode} (display ${r.display}, visibility ${r.visibility}, opacity ${r.opacity}, box ${r.width}x${r.height}, intersects the mounted stage ${r.intersectsStage})`).join('; ')}. `
    : ''
  throw new Error(
    `product producer: ${label} for field ${JSON.stringify(part)} at path ${path}; ` +
    `active view ${JSON.stringify(activeViewSelector)} has ${roots} roots of which ${rendered} render, with ${descendants} rendered descendants and ${textLength} rendered text characters; ` +
    `floor is one rendering root with ${minDescendants} descendants and ${minTextLength} characters; ` +
    `${refused}` +
    `the container ${JSON.stringify(containerSelector)} totals ${measurement.container.descendants} descendants and ${measurement.container.textLength} characters, ` +
    'which may include permanently mounted hidden siblings and are never read as the active view; ' +
    `repair: ${repair}.`,
  )
}

/**
 * Assert a recorded body or view block matches the guard-accepted rendered
 * measurement and has not been substituted with container totals.
 * @param {object} input
 * @returns {void}
 */
export function assertProductRecordedActiveView(input = {}) {
  assertExactFields(
    input,
    ['record', 'accepted', 'observation', 'part', 'path', 'rootField', 'renderedField', 'descendantsField', 'textField'],
    'product producer',
    'producer.recordedActiveView',
  )
  const typed = /** @type {{ record: Record<string, unknown>, accepted: ProductActiveViewMeasurement, observation: ProductViewMeasurement, part: string, path: string, rootField: string, renderedField: string, descendantsField: string, textField: string }} */ (input)
  const { record, accepted, observation, part, path } = typed
  const measured = observation.activeView
  /** @type {[keyof ProductActiveViewMeasurement, string][]} */
  const fields = [
    ['roots', typed.rootField],
    ['rendered', typed.renderedField],
    ['descendants', typed.descendantsField],
    ['textLength', typed.textField],
  ]
  for (const [measuredField, field] of fields) {
    const recorded = record[field]
    if (recorded !== measured[measuredField] || recorded !== accepted[measuredField]) {
      throw new Error(
        `product producer: recorded ${part} measurement contradicts the rendered guard for field ${JSON.stringify(field)} at path ${path}.${field}; ` +
        `recorded ${JSON.stringify(recorded)} but the ${measuredField} accepted on the rendered active view is ${JSON.stringify(accepted[measuredField])} and observed ${JSON.stringify(measured[measuredField])}; ` +
        `repair: record the rendered active-view ${measuredField} the guard returned for "${field}".`,
      )
    }
  }
  const containerTotal = observation.container.descendants
  if (accepted.descendants !== containerTotal && record[typed.descendantsField] === containerTotal) {
    throw new Error(
      `product producer: recorded ${part} descendants equal the container total for field ${JSON.stringify(typed.descendantsField)} at path ${path}.${typed.descendantsField}; ` +
      'repair: record the rendered active-view descendant count beside the container total.',
    )
  }
}

/**
 * Build and validate the frozen `record.body` block from the accepted rendered measurement.
 * @param {{ accepted: ProductActiveViewMeasurement, observation: ProductViewMeasurement, box: { width: number, height: number } | null, selector: string, activeViewSelector: string }} input
 * @returns {Readonly<Record<string, unknown>>}
 */
export function buildProductBodyRecord(input) {
  assertExactFields(input, ['accepted', 'observation', 'box', 'selector', 'activeViewSelector'], 'product producer', 'record.body')
  const { accepted, observation, box, selector, activeViewSelector } = input
  const record = {
    selector,
    activeViewSelector,
    activeRoots: observation.activeView.roots,
    renderedRoots: observation.activeView.rendered,
    descendants: observation.activeView.descendants,
    textLength: observation.activeView.textLength,
    box,
    containerDescendants: observation.container.descendants,
    containerTextLength: observation.container.textLength,
  }
  assertProductRecordedActiveView({
    record,
    accepted,
    observation,
    part: 'body',
    path: 'record.body',
    rootField: 'activeRoots',
    renderedField: 'renderedRoots',
    descendantsField: 'descendants',
    textField: 'textLength',
  })
  return freezeRecord(record)
}

/**
 * Build and validate the frozen `record.view` block from the post-action rendered measurement.
 * @param {{ accepted: ProductActiveViewMeasurement, observation: ProductViewMeasurement, stageDescendantsAfter: number, selector: string, activeViewSelector: string }} input
 * @returns {Readonly<Record<string, unknown>>}
 */
export function buildProductViewRecord(input) {
  assertExactFields(
    input,
    ['accepted', 'observation', 'stageDescendantsAfter', 'selector', 'activeViewSelector'],
    'product producer',
    'record.view',
  )
  const { accepted, observation, stageDescendantsAfter, selector, activeViewSelector } = input
  const record = {
    selector,
    activeViewSelector,
    stageDescendantsAfter,
    viewRootsAfter: observation.activeView.roots,
    renderedRootsAfter: observation.activeView.rendered,
    viewDescendantsAfter: observation.activeView.descendants,
    viewTextLengthAfter: observation.activeView.textLength,
    containerDescendantsAfter: observation.container.descendants,
    containerTextLengthAfter: observation.container.textLength,
  }
  assertProductRecordedActiveView({
    record,
    accepted,
    observation,
    part: 'view',
    path: 'record.view',
    rootField: 'viewRootsAfter',
    renderedField: 'renderedRootsAfter',
    descendantsField: 'viewDescendantsAfter',
    textField: 'viewTextLengthAfter',
  })
  return freezeRecord(record)
}
