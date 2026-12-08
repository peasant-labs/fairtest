# AGENTS.md - @peasant-labs/fairtest

Guidance for contributors and agents working in `peasant-labs/fairtest`.

## What this repository is

`@peasant-labs/fairtest` is the shared UI testing contract, browser journey helper, capture model, and fail-closed evidence verification package for Peasant Labs consumer repositories (`fairtrade-design-system`, `village`, `peasant`).

- Stack: Node >= 26 ESM (`"type": "module"`), JSDoc `@ts-check` verified with `tsc`, `yaml` as the single runtime dependency, and optional peer dependencies `@playwright/test` and `@axe-core/playwright` confined to `src/journey/assertions.mjs`.
- Package manager: **pnpm** (`11.24.0`). No build bundler step is required today; `src/` modules are shipped directly and verified against an actual packed tarball (`pnpm pack:check` and `pnpm smoke:tarball`).

## Module boundaries (enforced by tests)

- **`src/core/`, `src/host-contract/`, `src/evidence/`, `src/bridge/`, `src/capture/`, and `src/index.mjs` are strictly browser-free and app-free.** They may depend only on `node:*` built-ins and `yaml`, and must never name `window`, `navigator`, `globalThis`, `document.*`, Playwright, Puppeteer, jsdom, Storybook, `localhost`, or app-specific selectors/routes.
- **`src/journey/`** holds shared browser helpers (`determinism-constants.mjs`, `determinism.mjs`, and `assertions.mjs`). Only `assertions.mjs` imports `@playwright/test` and `@axe-core/playwright` (declared as optional peers).
- **`src/product/`** holds the parameterized mounted product producer (`dom-probes.mjs`, `view.mjs`, `proof.mjs`, `provenance.mjs`, `accessibility.mjs`, `producer.mjs`). `view.mjs`, `proof.mjs`, and `provenance.mjs` remain browser-peer-free; `accessibility.mjs` and `producer.mjs` share the optional peer boundary via `src/journey/assertions.mjs`. Neither directory may contain app-specific selectors, routes, or target IDs.
- **Fixtures and manifests:** Combinatorial behavior cases live in `testdata/*.yaml` paired with `testdata/*.manifest.yaml` (exact required-name membership + executable mutations). Keep tests importing real `src/` modules.
- **No TypeScript syntax in source files:** Keep `.mjs` files with JSDoc type annotations and `// @ts-check` on type-checked modules.

## Commands

- `pnpm test` — runs the typed ESLint guard (`lint:eslint`), typechecking (`tsc -p tsconfig.json`), provenance validation, all unit/contract/journey compatibility tests (`node --test`), tarball pack verification (`pack:check`), and isolated tarball import smoke tests (`smoke:tarball`).
- `pnpm run lint:unstring` — runs the structural `unstring` guard (`@ast-grep/cli@0.51.2`) configured in `.unstring.yaml`.
- `pnpm run lint:eslint` — checks inline directive rules and runs `eslint-plugin-unstring` over `src/**/*.mjs` and `scripts/**/*.mjs`.
- `pnpm typecheck` — runs `tsc -p tsconfig.json`.
- `pnpm run test:package-provenance` / `pnpm run pack:check` / `pnpm run smoke:tarball` — validates `repository` URL, packed `exports` / `files`, and clean consumer installation of the `.tgz`.

## Releases & npm publication

- Releases are managed by `release-intent` configured in `.github/release-intent.yaml` (`tag_prefix: v`, `changelog: CHANGELOG.md`, `version_files: [{ path: package.json, field: version }]`).
- Pull request titles use `type(scope)[level]: subject` (`feat`, `fix`, `release`, or `refactor`/`perf`/`build`/`revert` with `[patch]`/`[minor]` when releasing; never `[major]` or `1.0.0` below 1.0). Never edit `CHANGELOG.md` headings or `package.json` `version` manually on normal PRs.
- Publishing to npm uses OIDC Trusted Publishing (`npm-publish.yml` + `npm-publish` GitHub environment on pushed `v*` tags). Before automated `v0.0.1` tagging/publishing can run, the maintainer performs one interactive `0.0.0` placeholder publish with 2FA and registers `peasant-labs/fairtest` + `npm-publish.yml` + `npm-publish` as the Trusted Publisher on npmjs.com.
