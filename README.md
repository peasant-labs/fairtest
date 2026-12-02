# @peasant-labs/fairtest

Shared UI contract, browser journey, capture, and evidence validation library for Peasant Labs repositories (`fairtrade-design-system`, `village`, `peasant`).

## Entry points

| Export | Purpose | Optional peer dependencies |
|---|---|---|
| `@peasant-labs/fairtest` | Re-exports `./core`, `./host-contract`, and `./evidence` | None (`yaml` only) |
| `@peasant-labs/fairtest/core` | Browser-neutral values, identities, YAML single-doc loader, measurement policy, duplicate sets | None |
| `@peasant-labs/fairtest/host-contract` | Closed `product` / `component` host kinds, themes (`dark` / `light`), target declarations, bridge & resolution validators | None |
| `@peasant-labs/fairtest/evidence` | Evidence run model, duplicate scope evaluation, artifact digest helpers, fail-closed verifier | None |
| `@peasant-labs/fairtest/bridge` | Local invocation (`./bridge/local`) and OS process supervisor receipt (`./bridge/process`) contracts | None |
| `@peasant-labs/fairtest/capture` | Capture case loading, row records, served-vs-dist build records, contact-sheet planning & rendering | None |
| `@peasant-labs/fairtest/journey` | Shared Playwright + axe journey assertions (`scanAxe`, `withAxeRetry`, `seriousViolations`, `expectTheme`, `expectComputedTokens`) plus determinism shims | `@playwright/test`, `@axe-core/playwright` |
| `@peasant-labs/fairtest/journey/determinism` | `installDeterminism` Playwright init script (re-exports pinned epoch and PRNG seed constants) | None |
| `@peasant-labs/fairtest/journey/determinism-constants` | `FROZEN_EPOCH_MS` and `PRNG_SEED` constants | None |
| `@peasant-labs/fairtest/product` | Parameterized mounted product row producer (`captureProductRow`), view geometry guards, proof builder, scoped a11y baseline gate, and static driver | `@playwright/test`, `@axe-core/playwright` |
| `@peasant-labs/fairtest/product/view` | Active-view geometry probe and rendered floor validators | None |
| `@peasant-labs/fairtest/product/proof` | Route descriptor validation, theme normalization, observation clock guard, and product proof builder | None |
| `@peasant-labs/fairtest/product/provenance` | Loopback static driver, row-directory preparation, git worktree identity, and served-vs-dist digest checks | None |

## Installation

Install `@peasant-labs/fairtest` cleanly without Playwright or axe if you only use contracts, capture models, or evidence verification:

```sh
pnpm add -D @peasant-labs/fairtest
```

Repositories running Playwright accessibility and theme journeys via `@peasant-labs/fairtest/journey` also provide the optional peer dependencies:

```sh
pnpm add -D @playwright/test @axe-core/playwright
```

## Verification

```sh
pnpm install
pnpm test
```
