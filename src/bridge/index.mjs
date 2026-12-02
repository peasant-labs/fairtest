// @ts-check

// Neutral bridge barrel: local invocation and OS process lifecycle contracts.
// Describes bridge identities, readiness, cleanup, and durable receipts only;
// starts no child process, opens no socket, and imports no browser runner.

export * from './local.mjs'
export * from './process.mjs'
