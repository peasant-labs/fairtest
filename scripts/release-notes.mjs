// @ts-check
import fs from 'node:fs'

/**
 * Extract the body of one `## <version>` (or `## [<prefix><version>]`) section from CHANGELOG text.
 * @param {string} changelog
 * @param {string} version
 * @param {string} [tagPrefix]
 * @returns {string}
 */
export function extractChangelogSection(changelog, version, tagPrefix = 'v') {
  if (typeof changelog !== 'string') throw new Error('Release notes extraction failed: changelog text must be a string. Called from release.yml with the changelog contents; pass the file text, not a path.')
  if (typeof version !== 'string' || version.length === 0) throw new Error('Release notes extraction failed: version must be a non-empty string, e.g. "0.0.1" or "0.1.0-rc1". Pass the tag-derived version (no leading v).')

  const lines = changelog.split('\n')
  /** @type {{ version: string, index: number }[]} */
  const headers = []
  lines.forEach((line, index) => {
    const match = /^## (\S+)/.exec(line)
    if (!match) return
    const raw = match[1]
    const token = raw.startsWith('[') && raw.endsWith(']') ? raw.slice(1, -1) : raw
    headers.push({ version: token, index })
  })

  const taggedVersion = typeof tagPrefix === 'string' && tagPrefix.length > 0 ? `${tagPrefix}${version}` : null
  const at = headers.findIndex((header) => header.version === version || (taggedVersion !== null && header.version === taggedVersion))
  if (at === -1) {
    throw new Error(`Release notes extraction failed: no "## ${version}" section found in the changelog. Fix: land a fix-forward release whose changelog carries its own section.`)
  }

  const start = headers[at].index + 1
  const end = at + 1 < headers.length ? headers[at + 1].index : lines.length
  const body = lines.slice(start, end).join('\n').trim()
  if (body.length === 0) {
    throw new Error(`Release notes extraction failed: the "## ${version}" section in the changelog is empty. Fix: land a fix-forward release whose changelog section carries notes.`)
  }
  return body
}

/** @param {string[]} argv */
async function cli(argv) {
  const [version, changelogPath, tagPrefix] = argv
  if (!version || !changelogPath) throw new Error('Release notes extraction failed in scripts/release-notes.mjs: a version and a changelog path are required. Usage: node scripts/release-notes.mjs <version> <changelogPath> [tagPrefix].')
  const changelog = fs.readFileSync(changelogPath, 'utf8')
  process.stdout.write(extractChangelogSection(changelog, version, tagPrefix) + '\n')
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  cli(process.argv.slice(2)).catch((error) => {
    console.error(`::error::${error.message}`)
    process.exitCode = 1
  })
}
