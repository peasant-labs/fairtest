// @ts-check
/* closed-value — shared immutable closed-set member factory. */

/**
 * @template {string | number} W
 * @template {string} L
 * @typedef {{
 *   readonly wire: W,
 *   readonly label: L,
 *   String: () => string,
 *   toString: () => string,
 *   toJSON: () => W,
 * }} ClosedValue
 */

/**
 * Create one frozen closed-set member.
 *
 * @template {string | number} W
 * @template {string} L
 * @template {Record<string, unknown>} [M={}]
 * @param {W} wire
 * @param {L} label
 * @param {M} [metadata]
 * @returns {Readonly<ClosedValue<W, L> & Omit<M, keyof ClosedValue<W, L>>>}
 */
export function closed(wire, label, metadata) {
  assertWire(wire)
  assertLabel(label)
  if (metadata && Object.prototype.hasOwnProperty.call(metadata, '__proto__')) {
    throw new TypeError('closed(wire, label, metadata) in scripts/closed-value.mjs cannot accept a __proto__ metadata key; remove it before defining a member.')
  }

  const text = String(wire)
  return Object.freeze(Object.assign({}, metadata, {
    wire,
    label,
    String: () => text,
    toString: () => text,
    toJSON: () => wire,
  }))
}

/** @param {unknown} wire */
function assertWire(wire) {
  if (typeof wire === 'string' && wire.length > 0) return
  if (typeof wire === 'number' && Number.isFinite(wire)) return
  throw new TypeError(`closed(wire, label) failed in scripts/closed-value.mjs: wire must be a non-empty string or a finite number, received ${describe(wire)}. Pass a primitive at the member definition.`)
}

/** @param {unknown} label */
function assertLabel(label) {
  if (typeof label === 'string' && label.length > 0) return
  throw new TypeError(`closed(wire, label) failed in scripts/closed-value.mjs: label must be a non-empty string, received ${describe(label)}. Pass a label at the member definition.`)
}

/** @param {unknown} value @returns {string} */
function describe(value) {
  if (typeof value === 'string') return JSON.stringify(value)
  if (typeof value === 'number') return String(value)
  if (value === null) return 'null'
  if (Array.isArray(value)) return 'an array'
  return `a ${typeof value}`
}
