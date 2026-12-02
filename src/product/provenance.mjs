// @ts-check

// Six-class durable artifact contract, git worktree identity, served-vs-dist
// SHA-256 verification, immutable row-directory preparation, and confined
// loopback HTTP static driver for product rows. Browser-peer-free.

import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs'
import http from 'node:http'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { assertExactFields, assertIntegerInRange, assertNonEmptyString, freezeRecord } from '../core/values.mjs'
import { THEME_NAMES } from '../host-contract/kinds.mjs'

/**
 * The six durable artifact classes every mounted row writes.
 * @type {readonly string[]}
 */
export const ARTIFACT_CLASSES = freezeRecord([
  'record.json',
  'aria.json',
  'axe.json',
  'screenshot.png',
  'provenance.json',
  'resolution.json',
])

export const PRODUCT_ARTIFACT_CLASSES = ARTIFACT_CLASSES

export const PRODUCT_PROVENANCE_FIELDS = freezeRecord([
  'source',
  'root',
  'commit',
  'dirty',
  'assetDigests',
  'servedFrom',
  'commitCorrespondence',
  'viewport',
  'targetIdentity',
  'themeObservations',
  'servedUrl',
  'producedAtMs',
])

const COMMIT_SHA_RE = /^[0-9a-f]{40}$/
const LOOPBACK_HOST = '127.0.0.1'

/** @type {Record<string, string>} */
const MIME_TYPES = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4',
  '.woff2': 'font/woff2',
})

/**
 * @param {Buffer | string} data
 * @returns {string}
 */
function sha256Hex(data) {
  return createHash('sha256').update(data).digest('hex')
}

/**
 * @param {string} root
 * @param {string} candidate
 * @returns {boolean}
 */
function withinRoot(root, candidate) {
  const rel = relative(root, candidate)
  return rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel)
}

/**
 * Resolve git integration commit and dirtiness for the worktree being tested,
 * falling back to full 40-char `GITHUB_SHA` under `GITHUB_ACTIONS=true` when
 * git metadata is absent. Refuses missing/malformed identities.
 * @param {{ label?: string, cwd?: string, env?: Record<string, string | undefined>, exec?: (file: string, args: string[], opts: { encoding: 'utf8', cwd: string }) => string }} [options]
 * @returns {{ commit: string, dirty: boolean, source: 'git' | 'github-sha' }}
 */
export function readWorktreeState({
  label = 'fairtest producer',
  cwd = process.cwd(),
  env = process.env,
  exec = (file, args, opts) => execFileSync(file, args, opts),
} = {}) {
  /** @type {string | null} */
  let commit = null
  /** @type {unknown} */
  let gitError = null
  try {
    commit = exec('git', ['rev-parse', 'HEAD'], { encoding: 'utf8', cwd }).trim()
  } catch (error) {
    commit = null
    gitError = error
  }

  if (commit !== null) {
    if (!COMMIT_SHA_RE.test(commit)) {
      throw new Error(
        `${label}: cannot read integration commit for field "commit" at path provenance.commit; ` +
        `git rev-parse HEAD returned ${JSON.stringify(commit)}; ` +
        'repair: run inside a healthy git worktree with a 40-character HEAD commit.',
      )
    }
    let dirty = true
    try {
      dirty = exec('git', ['status', '--porcelain'], { encoding: 'utf8', cwd }).trim().length > 0
    } catch {
      dirty = true
    }
    return { commit, dirty, source: 'git' }
  }

  const sha = env.GITHUB_SHA
  if (env.GITHUB_ACTIONS === 'true' && typeof sha === 'string' && COMMIT_SHA_RE.test(sha)) {
    return { commit: sha, dirty: false, source: 'github-sha' }
  }
  const cause = gitError instanceof Error ? gitError.message : String(gitError)
  throw new Error(
    `${label}: cannot read integration commit for field "commit" at path provenance.commit; caused by ${cause}; ` +
    'repair: run inside a git worktree so git rev-parse HEAD resolves, or in GitHub Actions with GITHUB_SHA set.',
  )
}

/**
 * Verify every HTTP-fetched asset digest equals the exact bytes present inside
 * `distRoot` on disk, failing closed if any served byte diverges from disk.
 * @param {{ assetDigests: Record<string, string>, distRoot: string, label?: string, against?: string }} input
 * @returns {Readonly<{ against: string, entries: readonly string[], commitCorrespondence: string }>}
 */
export function assertServedDigestsMatchRunRoot({
  assetDigests,
  distRoot,
  label = 'product producer',
  against = 'run-root-dist',
}) {
  assertNonEmptyString(against, 'servedFrom', 'provenance.servedFrom')
  assertNonEmptyString(distRoot, 'distRoot', 'provenance.distRoot')
  const compared = Object.keys(assetDigests ?? {}).sort()
  if (compared.length === 0) {
    throw new Error(
      `${label}: empty served digest set for field "assetDigests" at path provenance.assetDigests; ` +
      'repair: record at least the served index.html digest before verifying against disk.',
    )
  }
  const resolvedDist = resolve(distRoot)
  for (const rel of compared) {
    const target = resolve(resolvedDist, rel)
    if (!withinRoot(resolvedDist, target) || rel === '..' || isAbsolute(rel)) {
      throw new Error(
        `${label}: served asset key ${JSON.stringify(rel)} escapes distRoot ${JSON.stringify(resolvedDist)} at path provenance.assetDigests; ` +
        'repair: record strictly distRoot-relative asset keys.',
      )
    }
    let bytes
    try {
      bytes = readFileSync(target)
    } catch (error) {
      const cause = error instanceof Error ? error.message : String(error)
      throw new Error(
        `${label}: served asset ${JSON.stringify(rel)} is absent from ${JSON.stringify(target)} at path provenance.assetDigests; caused by ${cause}; ` +
        'repair: rebuild distRoot so the served bytes and on-disk build match.',
      )
    }
    const diskDigest = sha256Hex(bytes)
    if (diskDigest !== assetDigests[rel]) {
      throw new Error(
        `${label}: served bytes differ from ${JSON.stringify(target)} at path provenance.assetDigests; ` +
        `served ${JSON.stringify(assetDigests[rel])}, disk ${JSON.stringify(diskDigest)}; ` +
        'repair: serve the exact built tree without stale cached responses or port collisions.',
      )
    }
  }
  return freezeRecord({
    against,
    entries: compared,
    commitCorrespondence: 'verifier-owned',
  })
}

/**
 * Compute the producer row directory path inside an immutable run root.
 * @param {string} runRoot
 * @param {string} theme
 * @param {string} [routeKey]
 * @param {{ producerSubdir?: string, label?: string }} [options]
 * @returns {string}
 */
export function productRowDir(runRoot, theme, routeKey = 'product', { producerSubdir = 'producer', label = 'product producer' } = {}) {
  assertNonEmptyString(runRoot, 'runRoot', 'row.runRoot')
  if (!isAbsolute(runRoot)) {
    throw new Error(`${label}: runRoot must be an absolute path at path row.runRoot; got ${JSON.stringify(runRoot)}; repair: pass resolve(runRoot).`)
  }
  if (!/** @type {readonly string[]} */ (THEME_NAMES).includes(theme)) {
    throw new Error(`${label}: unknown row theme ${JSON.stringify(theme)} at path row.theme; repair: use one of ${THEME_NAMES.join(', ')}.`)
  }
  assertNonEmptyString(routeKey, 'routeKey', 'row.routeKey')
  assertNonEmptyString(producerSubdir, 'producerSubdir', 'row.producerSubdir')
  return join(resolve(runRoot), producerSubdir, `${routeKey}-${theme}`)
}

/**
 * Validate freshness FIRST (refusing any pre-existing artifact inside the target
 * row directory), then create the clean row directory. Optionally notifies an
 * observer at `'validated'` and `'created'` boundaries.
 * @param {{ runRoot: string, theme: string, routeKey?: string, producerSubdir?: string, label?: string, observe?: (step: 'validated' | 'created') => void }} input
 * @returns {Readonly<{ runRoot: string, rowDir: string }>}
 */
export function prepareProductRowDir(input) {
  const allowed = ['runRoot', 'theme']
  if ('routeKey' in input && input.routeKey !== undefined) allowed.push('routeKey')
  if ('producerSubdir' in input && input.producerSubdir !== undefined) allowed.push('producerSubdir')
  if ('label' in input && input.label !== undefined) allowed.push('label')
  if ('observe' in input && input.observe !== undefined) allowed.push('observe')
  assertExactFields(input, allowed, input.label ?? 'product producer', 'producer.rowPreparation')

  const label = input.label ?? 'product producer'
  if (input.observe !== undefined && typeof input.observe !== 'function') {
    throw new Error(`${label}: invalid step observer at path producer.rowPreparation.observe; repair: pass a callback or omit observe.`)
  }
  const observe = input.observe ?? (() => {})
  const rowDir = productRowDir(input.runRoot, input.theme, input.routeKey ?? 'product', {
    producerSubdir: input.producerSubdir ?? 'producer',
    label,
  })
  for (const name of PRODUCT_ARTIFACT_CLASSES) {
    if (existsSync(join(rowDir, name))) {
      throw new Error(
        `${label}: stale artifact ${JSON.stringify(name)} at path run.rowDir/${name} in ${JSON.stringify(rowDir)}; ` +
        'repair: use a fresh runRoot directory per run instead of reusing a previous run subtree.',
      )
    }
  }
  observe('validated')
  mkdirSync(rowDir, { recursive: true })
  observe('created')
  return freezeRecord({ runRoot: resolve(input.runRoot), rowDir })
}

/**
 * @param {string} url
 * @returns {Promise<string>}
 */
function fetchText(url) {
  return new Promise((resolvePromise, rejectPromise) => {
    http.get(url, (res) => {
      if (res.statusCode !== 200) {
        res.resume()
        rejectPromise(new Error(`unexpected status ${res.statusCode}`))
        return
      }
      let text = ''
      res.setEncoding('utf8')
      res.on('data', (chunk) => { text += chunk })
      res.on('end', () => resolvePromise(text))
    }).on('error', rejectPromise)
  })
}

/**
 * @param {string} url
 * @returns {Promise<Buffer>}
 */
function fetchBytes(url) {
  return new Promise((resolvePromise, rejectPromise) => {
    http.get(url, (res) => {
      if (res.statusCode !== 200) {
        res.resume()
        rejectPromise(new Error(`unexpected status ${res.statusCode}`))
        return
      }
      /** @type {Buffer[]} */
      const chunks = []
      res.on('data', (chunk) => chunks.push(chunk))
      res.on('end', () => resolvePromise(Buffer.concat(chunks)))
    }).on('error', rejectPromise)
  })
}

/**
 * Loopback-only static HTTP server serving a built `distRoot` directory with
 * strict root confinement (403 on parent traversal / prefix escape).
 * @param {{ distRoot: string, port?: number, host?: string, mountMarker?: string | null, label?: string }} options
 */
export function createProductStaticDriver(options) {
  const distRoot = options.distRoot
  const requestedPort = options.port ?? 0
  const host = options.host ?? LOOPBACK_HOST
  const mountMarker = 'mountMarker' in options ? options.mountMarker : 'id="root"'
  const label = options.label ?? 'product producer'

  assertNonEmptyString(distRoot, 'distRoot', 'driver.distRoot')
  assertIntegerInRange(requestedPort, 'port', 'driver.port', { min: 0, max: 65535 })
  if (host !== LOOPBACK_HOST) {
    throw new Error(
      `${label}: non-loopback host ${JSON.stringify(host)} for field "host" at path driver.host; ` +
      `repair: bind static driver to ${LOOPBACK_HOST}.`,
    )
  }

  const resolvedDist = resolve(distRoot)
  /** @type {import('node:http').Server | null} */
  let server = null
  let boundPort = requestedPort
  let running = false
  let stops = 0

  async function start() {
    if (running) {
      throw new Error(`${label}: duplicate driver start at path driver.lifecycle; repair: stop before restarting.`)
    }
    const indexPath = join(resolvedDist, 'index.html')
    if (!existsSync(indexPath)) {
      throw new Error(`${label}: missing built index.html at ${JSON.stringify(indexPath)} at path driver.distRoot; repair: build distRoot first.`)
    }
    server = http.createServer((req, res) => {
      try {
        const rawPath = decodeURIComponent((req.url || '/').split(/[?#]/)[0])
        const normalizedPath = rawPath === '/' ? '/index.html' : rawPath
        const candidate = resolve(resolvedDist, normalizedPath.replace(/^\/+/, ''))
        if (!withinRoot(resolvedDist, candidate) || candidate === resolvedDist) {
          res.writeHead(403)
          res.end('forbidden')
          return
        }
        const st = statSync(candidate)
        if (!st.isFile()) {
          res.writeHead(404)
          res.end('not found')
          return
        }
        const data = readFileSync(candidate)
        const dot = candidate.lastIndexOf('.')
        const ext = dot >= 0 ? candidate.slice(dot) : ''
        res.writeHead(200, { 'content-type': MIME_TYPES[ext] || 'application/octet-stream' })
        res.end(data)
      } catch {
        res.writeHead(404)
        res.end('not found')
      }
    })
    await new Promise((resolveListen, rejectListen) => {
      const s = /** @type {import('node:http').Server} */ (server)
      s.once('error', rejectListen)
      s.listen(requestedPort, host, () => {
        const addr = s.address()
        if (addr && typeof addr === 'object') boundPort = addr.port
        s.removeListener('error', rejectListen)
        resolveListen(undefined)
      })
    }).catch((error) => {
      server = null
      const cause = error instanceof Error ? error.message : String(error)
      throw new Error(`${label}: failed to bind ${host}:${requestedPort}: ${cause}; repair: free the port or use port 0.`)
    })
    running = true
  }

  async function stop() {
    if (!running || !server) return
    const current = server
    server = null
    running = false
    stops += 1
    current.closeAllConnections()
    await new Promise((resolveClose) => current.close(() => resolveClose(undefined)))
  }

  async function reset() {}

  function isRunning() {
    return running
  }

  async function readiness() {
    if (!running) {
      throw new Error(`${label}: readiness checked before start at path driver.readiness; repair: call start() first.`)
    }
    const body = await fetchText(`http://${host}:${boundPort}/index.html`)
    if (!body || (typeof mountMarker === 'string' && !body.includes(mountMarker))) {
      throw new Error(
        `${label}: readiness probe missing mount marker ${JSON.stringify(mountMarker)} at path driver.readiness; ` +
        'repair: verify built index.html includes the expected app mount point.',
      )
    }
    return { ready: true, host, port: boundPort }
  }

  return {
    start,
    stop,
    reset,
    isRunning,
    readiness,
    stats: () => ({ stops }),
    get baseUrl() { return `http://${host}:${boundPort}` },
    get port() { return boundPort },
    host,
    distRoot: resolvedDist,
  }
}

/**
 * Hash the served `index.html` and every referenced static asset fetched over
 * HTTP, assert exact byte correspondence with `distRoot`, attach worktree
 * commit metadata, and return a frozen provenance record.
 * @param {object} input
 * @returns {Promise<Readonly<Record<string, unknown>>>}
 */
export async function collectServedProvenance(input) {
  const {
    baseUrl,
    servedHtml,
    distRoot,
    cwd = distRoot,
    env = process.env,
    exec,
    provenanceSource = 'built-app',
    rootLabel = 'dist',
    against = 'run-root-dist',
    viewport,
    targetIdentity,
    themeObservations,
    assetPattern = /(?:src|href)="(\.?\/assets\/[^"]+)"/g,
    label = 'product producer',
  } = /** @type {any} */ (input)

  assertNonEmptyString(baseUrl, 'baseUrl', 'provenance.baseUrl')
  assertNonEmptyString(servedHtml, 'servedHtml', 'provenance.servedHtml')
  assertNonEmptyString(distRoot, 'distRoot', 'provenance.distRoot')

  /** @type {Record<string, string>} */
  const assetDigests = {
    'index.html': sha256Hex(servedHtml),
  }
  const refs = new Set()
  for (const match of servedHtml.matchAll(assetPattern)) {
    const rawRef = match[1]
    if (rawRef) refs.add(rawRef.replace(/^\.\//, '/'))
  }
  if (refs.size === 0) {
    throw new Error(
      `${label}: served index.html references no matching asset URLs at path provenance.assetDigests; ` +
      'repair: verify the built index.html links its hashed script/stylesheet assets.',
    )
  }
  for (const ref of [...refs].sort()) {
    const normalizedUrlPath = ref.startsWith('/') ? ref : `/${ref}`
    const bytes = await fetchText(`${baseUrl}${normalizedUrlPath}`).catch(() => fetchBytes(`${baseUrl}${normalizedUrlPath}`))
      .then((res) => (typeof res === 'string' ? Buffer.from(res, 'utf8') : res))
    assetDigests[normalizedUrlPath.replace(/^\//, '')] = sha256Hex(bytes)
  }
  const { commit, dirty } = readWorktreeState({ label, cwd, env, exec })
  const comparison = assertServedDigestsMatchRunRoot({ assetDigests, distRoot, label, against })

  return freezeRecord({
    source: provenanceSource,
    root: rootLabel,
    commit,
    dirty,
    assetDigests,
    servedFrom: comparison.against,
    commitCorrespondence: comparison.commitCorrespondence,
    viewport: { ...viewport },
    targetIdentity: { ...targetIdentity },
    themeObservations: themeObservations.map((/** @type {object} */ entry) => ({ ...entry })),
    servedUrl: baseUrl,
    producedAtMs: Date.now(),
  })
}
