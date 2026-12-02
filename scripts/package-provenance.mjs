// @ts-check
export const CANONICAL_REPOSITORY = Object.freeze({
  type: 'git',
  url: 'https://github.com/peasant-labs/fairtest',
})

/** @param {unknown} value @returns {string} */
export function normalizeRepositoryUrl(value) {
  if (typeof value !== 'string') return ''
  return value.replace(/^git\+/, '').replace(/\.git$/, '')
}

/** @param {Record<string, any>} manifest */
export function assertPackageProvenanceMetadata(manifest) {
  const repository = manifest?.repository
  if (
    repository?.type === CANONICAL_REPOSITORY.type
    && normalizeRepositoryUrl(repository.url) === CANONICAL_REPOSITORY.url
  ) return

  throw new Error([
    'package provenance metadata check failed.',
    'What went wrong: package.json does not identify the canonical peasant-labs/fairtest repository.',
    'Why it happened: the repository type or URL is missing or points somewhere other than the GitHub repository used by npm Trusted Publishing.',
    'Where it failed: package.json repository metadata.',
    'When it failed: before building or publishing the npm package.',
    'What it means: npm cannot bind SLSA provenance to peasant-labs/fairtest.',
    `How to fix: set package.json repository to ${JSON.stringify(CANONICAL_REPOSITORY)} and rerun pnpm run test:package-provenance.`,
  ].join('\n'))
}
