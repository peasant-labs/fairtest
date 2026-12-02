// @ts-check

// Root browser-neutral barrel for @peasant-labs/fairtest.
// Re-exports core primitives, host-contract types/validators, and the evidence
// verifier without loading optional browser peers or capture/bridge subtrees
// unless imported directly via their subpath exports.

export * from './core/index.mjs'
export * from './host-contract/index.mjs'
export * from './evidence/index.mjs'
