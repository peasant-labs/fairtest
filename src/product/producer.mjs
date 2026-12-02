// @ts-check

// Parameterized Playwright mounted product row producer: drives a consumer's
// declared product route across dark/light themes, enforces view geometry and
// rendered floors, runs scoped accessibility baseline gates, checks clock order
// and served-vs-dist provenance, and writes the six durable row artifacts.

import { existsSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { assertNonEmptyString, freezeRecord } from '../core/values.mjs'
import { THEME_NAMES } from '../host-contract/kinds.mjs'
import { scanAxe } from '../journey/assertions.mjs'
import { probeProductAfterSurface, probeProductInitialSurface, readProductNotice, waitForProductActiveSection } from './dom-probes.mjs'
import { assertProductActiveViewMounted, buildProductBodyRecord, buildProductViewRecord, measureProductView } from './view.mjs'
import { assertProductObservationTimes, buildProductProof, defineProductRoute, observeProductTheme, productA11yPointSections } from './proof.mjs'
import {
  PRODUCT_A11Y_GATE_POINT_SLOTS,
  PRODUCT_A11Y_POINTS,
  PRODUCT_A11Y_POLICY,
  PRODUCT_A11Y_SCOPES,
  assertProductAxeBaselineDelta,
  assertProductAxeScanShape,
  buildProductAccessibilityEvidence,
  readProductAccessibilityVerdict,
  scanProductViewAxe,
  summarizeAxeForGate,
} from './accessibility.mjs'
import { PRODUCT_ARTIFACT_CLASSES, collectServedProvenance, prepareProductRowDir } from './provenance.mjs'

export { readProductNotice }

/** @param {unknown} value @returns {string} */
function normalizeStyleValue(value) {
  return String(value ?? '').replace(/'/g, '"').replace(/\s*,\s*/g, ', ').trim()
}

/**
 * Fail-closed guard for an optional page-level notice at one observation point.
 * @param {import('./proof.mjs').ProductNoticeSpec} notice
 * @param {ReturnType<typeof readProductNotice>} observed
 * @param {string} point
 * @param {string} [label]
 * @returns {Readonly<Record<string, unknown>>}
 */
export function assertProductNotice(notice, observed, point, label = 'product producer') {
  const path = `record.notice.${point}`
  /** @param {string} what @param {string} repair @returns {never} */
  const fail = (what, repair) => {
    throw new Error(`${label}: ${what} for field "notice" at path ${path}; notice ${JSON.stringify(notice.name)} at ${JSON.stringify(notice.selector)}; repair: ${repair}.`)
  }
  if (!observed.present || !observed.box || observed.box.width <= 0 || observed.box.height <= 0) {
    fail(`page-level notice is not rendered (box ${JSON.stringify(observed.box)})`, 'render the notice outside the view container')
  }
  if (observed.insideBody) {
    fail('page-level notice renders inside the view container', 'move the notice outside the section body')
  }
  if (!observed.statusText) {
    fail(`notice carries no live-region message at ${JSON.stringify(notice.status)}`, 'populate the notice status region')
  }
  if (observed.rendered.length > 0) {
    fail(`notice renders forbidden selectors ${JSON.stringify(observed.rendered)}`, 'remove forbidden elements from the notice')
  }
  /** @type {Record<string, string | null>} */
  const computedStyles = {}
  const computedMap = /** @type {Record<string, { value: string | null, token: string | null }>} */ (observed.computed)
  for (const probe of notice.computed) {
    const reading = computedMap[probe.name]
    const value = reading ? reading.value : null
    computedStyles[probe.name] = value
    if (probe.token !== undefined && (!reading || !reading.token || normalizeStyleValue(value) !== normalizeStyleValue(reading.token))) {
      fail(`computed ${probe.property} ${JSON.stringify(value)} does not match token ${probe.token} (${JSON.stringify(reading?.token ?? null)})`, `style ${probe.selector} with var(${probe.token})`)
    }
    if (probe.equals !== undefined && value !== probe.equals) {
      fail(`computed ${probe.property} ${JSON.stringify(value)} does not equal ${JSON.stringify(probe.equals)}`, `preserve ${probe.property} on ${probe.selector}`)
    }
  }
  return freezeRecord({
    statusText: observed.statusText,
    insideBody: observed.insideBody,
    forbiddenRendered: [...observed.rendered],
    computedStyles,
    box: observed.box,
  })
}

/**
 * Capture one mounted product theme row, enforce all rendered/theme/a11y/clock
 * invariants, verify served-vs-dist provenance, and write the 6 artifact classes.
 * @param {import('@playwright/test').Page} page
 * @param {object} config
 * @returns {Promise<Readonly<Record<string, unknown>>>}
 */
export async function captureProductRow(page, config) {
  const cfg = /** @type {any} */ (config)
  const label = cfg.label ?? 'product producer'
  const theme = cfg.theme
  if (typeof theme !== 'string' || !/** @type {readonly string[]} */ (THEME_NAMES).includes(theme)) {
    throw new Error(`${label}: unknown row theme ${JSON.stringify(theme)} at path row.theme; repair: use one of ${THEME_NAMES.join(', ')}.`)
  }
  if (cfg.assertActiveViewMounted !== undefined && typeof cfg.assertActiveViewMounted !== 'function') {
    throw new Error(`${label}: invalid assertActiveViewMounted callback at path row.assertActiveViewMounted; repair: omit or provide a function.`)
  }
  assertNonEmptyString(cfg.targetId, 'targetId', 'row.targetId')
  assertNonEmptyString(cfg.baseUrl, 'baseUrl', 'row.baseUrl')
  assertNonEmptyString(cfg.distRoot, 'distRoot', 'row.distRoot')
  assertNonEmptyString(cfg.runRoot, 'runRoot', 'row.runRoot')

  const route = defineProductRoute(cfg.route, label)
  const selectors = route.selectors
  const viewSelectors = freezeRecord({ container: selectors.body, activeView: selectors.activeView, stage: selectors.sectionView })
  const action = route.action
  const pointSections = productA11yPointSections(route)
  const scopeRoot = route.a11yScopeRoot
  const activeViewGuard = cfg.assertActiveViewMounted ?? assertProductActiveViewMounted
  const activeViewGuardCalls = []
  const runRoot = resolve(cfg.runRoot)
  const distRoot = resolve(cfg.distRoot)
  const createdAtMs = cfg.createdAtMs ?? Date.now()
  const viewport = cfg.viewport ?? { width: 1280, height: 720 }
  const mountTimeoutMs = cfg.mountTimeoutMs ?? 15000
  const actionTimeoutMs = cfg.actionTimeoutMs ?? 10000
  const tokenProperties = cfg.tokenProperties ?? ['--ink', '--canvas']
  const themeAttribute = cfg.themeAttribute ?? 'data-theme'
  const allowAbsentAs = 'allowAbsentThemeAs' in cfg ? cfg.allowAbsentThemeAs : 'dark'
  const minAriaLength = cfg.minAriaLength ?? 50
  const minScreenshotBytes = cfg.minScreenshotBytes ?? 8000
  const a11yBaseline = cfg.a11yBaseline ?? { initial: [], 'after-action': [] }
  const activeViewFloors = cfg.activeViewFloors ?? {}

  if (!existsSync(join(distRoot, 'index.html'))) {
    throw new Error(`${label}: missing built index.html at ${JSON.stringify(join(distRoot, 'index.html'))} at path row.dist; repair: build distRoot before capturing rows.`)
  }
  const { rowDir } = prepareProductRowDir({ runRoot, theme, routeKey: route.key, producerSubdir: cfg.producerSubdir, label })
  const rowStartedAtMs = Date.now()
  await page.setViewportSize({ ...viewport })
  const url = `${cfg.baseUrl}${route.route}`
  await page.goto(url, { waitUntil: 'networkidle' })

  /** @param {string} selector @param {string} part */
  async function requireMounted(selector, part) {
    try {
      await page.waitForSelector(selector, { timeout: mountTimeoutMs, state: 'attached' })
    } catch {
      throw new Error(`${label}: missing ${part} selector ${JSON.stringify(selector)} after ${mountTimeoutMs}ms at ${JSON.stringify(url)}; repair: ensure the ${part} element mounts.`)
    }
  }

  await requireMounted(selectors.chrome, 'chrome')
  await requireMounted(selectors.sectionNav, 'section')
  await requireMounted(selectors.sectionView, 'view')
  await requireMounted(selectors.body, 'body')

  const before = await page.evaluate(probeProductInitialSurface, { selectors, tokenProperties, themeAttribute })
  const activeBefore = await page.evaluate(measureProductView, viewSelectors)
  const noticeBefore = route.notice ? await page.evaluate(readProductNotice, { notice: route.notice, body: selectors.body }) : null
  const partsObservedAtMs = Date.now()

  if (!before.chromeBox || before.chromeBox.width <= 0 || before.chromeBox.height <= 0 || before.chromeChildren < 1) {
    throw new Error(`${label}: empty persistent chrome at ${JSON.stringify(selectors.chrome)} (children ${before.chromeChildren}, box ${JSON.stringify(before.chromeBox)}); repair: keep chrome rendered.`)
  }
  if (!before.bodyBox || before.bodyBox.width <= 0 || before.bodyBox.height <= 0) {
    throw new Error(`${label}: collapsed representative body box ${JSON.stringify(before.bodyBox)} at ${JSON.stringify(selectors.body)}; repair: lay out initial section ${JSON.stringify(route.initialSection)}.`)
  }
  const acceptedBefore = activeViewGuard(activeBefore, {
    label: 'blank representative body',
    part: 'body',
    path: 'proof.body',
    repair: `keep ${route.initialSection} mounted with non-trivial content`,
    activeViewSelector: selectors.activeView,
    containerSelector: selectors.body,
  }, activeViewFloors)
  activeViewGuardCalls.push('body@proof.body')

  if (before.location !== route.route) {
    throw new Error(`${label}: route mismatch observed ${JSON.stringify(before.location)}, expected ${JSON.stringify(route.route)} at path proof.route; repair: navigate to the declared route.`)
  }
  if (before.activeText !== route.initialLabel || !before.activeHasClass) {
    throw new Error(`${label}: unexpected initial section ${JSON.stringify(before.activeText)} at path proof.activeSection; repair: start with active section ${JSON.stringify(route.initialLabel)}.`)
  }
  const noticeRecordBefore = route.notice && noticeBefore ? assertProductNotice(route.notice, noticeBefore, 'before', label) : null
  if (!before.stagePresent || before.stageDescendants < 1) {
    throw new Error(`${label}: unmounted section view ${JSON.stringify(selectors.sectionView)} at path proof.view; repair: keep section stage mounted.`)
  }
  const computedTokens = /** @type {Record<string, string>} */ (before.computed.tokens)
  for (const prop of /** @type {string[]} */ (tokenProperties)) {
    if (!computedTokens[prop]) {
      throw new Error(`${label}: missing resolved token ${JSON.stringify(prop)} at path evidence.computedStyles; repair: apply theme tokens to documentElement.`)
    }
  }

  const themeObservation = observeProductTheme({
    expected: theme,
    renderedAttribute: before.rawTheme,
    source: cfg.themeSource ?? `${cfg.targetId}:documentElement:${themeAttribute}`,
    observedAtMs: Date.now(),
    allowAbsentAs,
  }, label)
  const themeObservedAtMs = themeObservation.observedAtMs

  const scopedBefore = await scanProductViewAxe(page, 'scopedBefore', scopeRoot, label)
  const sectionButton = page.locator(`${selectors.sectionNav} ${selectors.sectionItem}`, { hasText: action.label })
  await sectionButton.first().click({ timeout: actionTimeoutMs })
  await page.waitForFunction(
    waitForProductActiveSection,
    { activeSection: selectors.activeSection, actionLabel: action.label.toLowerCase() },
    { timeout: actionTimeoutMs },
  )

  const after = await page.evaluate(probeProductAfterSurface, selectors)
  const activeAfter = await page.evaluate(measureProductView, viewSelectors)
  const noticeAfter = route.notice ? await page.evaluate(readProductNotice, { notice: route.notice, body: selectors.body }) : null

  if (!after.activeText || !after.activeText.toLowerCase().includes(action.label.toLowerCase()) || !after.activeHasClass) {
    throw new Error(`${label}: section transition did not activate ${JSON.stringify(action.label)} at path proof.activeSection; repair: mark target section active.`)
  }
  const noticeRecordAfter = route.notice && noticeAfter ? assertProductNotice(route.notice, noticeAfter, 'after', label) : null
  const acceptedAfter = activeViewGuard(activeAfter, {
    label: 'blank mounted view after the action',
    part: 'view',
    path: 'proof.view',
    repair: `keep ${action.to} rendered with content after transition`,
    activeViewSelector: selectors.activeView,
    containerSelector: selectors.body,
  }, activeViewFloors)
  activeViewGuardCalls.push('view@proof.view')

  const actionObservedAtMs = Date.now()
  assertProductObservationTimes({
    rowStartedAtMs,
    chrome: partsObservedAtMs,
    body: partsObservedAtMs,
    route: partsObservedAtMs,
    theme: themeObservedAtMs,
    action: actionObservedAtMs,
  }, label)

  const proof = buildProductProof({
    rowTheme: theme,
    identity: { kind: 'product', id: cfg.targetId, createdAtMs },
    chrome: { observed: true, observedAtMs: partsObservedAtMs },
    body: { observed: true, observedAtMs: partsObservedAtMs },
    route: { observed: true, observedAtMs: partsObservedAtMs },
    activeSection: { observed: true, observedAtMs: actionObservedAtMs },
    view: { observed: true, observedAtMs: actionObservedAtMs },
    themeObservation: { ...themeObservation },
    initialSection: route.initialSection,
    activeSectionId: action.to,
    action: { name: action.name, completed: true, observedAtMs: actionObservedAtMs },
  }, {
    label,
    allowedInitialSections: [route.initialSection],
    allowedSections: route.sections,
    allowedActions: { [action.name]: action },
  })

  const pageWide = await scanAxe(page)
  assertProductAxeScanShape(pageWide, 'pageWide', 'evidence.axe.pageWide', label)
  const scopedAfter = await scanProductViewAxe(page, 'scopedAfter', scopeRoot, label)
  const axeRecord = {
    target: cfg.targetId,
    rowTheme: theme,
    policy: PRODUCT_A11Y_POLICY,
    scopeRoot,
    baseline: {
      policy: PRODUCT_A11Y_POLICY,
      scopeRoot,
      points: Object.fromEntries(PRODUCT_A11Y_POINTS.map((point) => [
        point,
        (a11yBaseline[point] ?? []).map((/** @type {any} */ entry) => ({ ...entry, themes: [...entry.themes] })),
      ])),
    },
    scoped: {
      scope: PRODUCT_A11Y_SCOPES.gated,
      root: scopeRoot,
      before: { declaredSection: pointSections[/** @type {'initial'} */ (PRODUCT_A11Y_GATE_POINT_SLOTS.before)], observedSection: before.activeText, ...scopedBefore },
      after: { declaredSection: pointSections[/** @type {'after-action'} */ (PRODUCT_A11Y_GATE_POINT_SLOTS.after)], observedSection: after.activeText, ...scopedAfter },
    },
    pageWide: { scope: PRODUCT_A11Y_SCOPES.page, root: PRODUCT_A11Y_SCOPES.pageRoot, ...pageWide },
  }
  const axePath = join(rowDir, 'axe.json')
  writeFileSync(axePath, `${JSON.stringify(axeRecord, null, 2)}\n`)

  const gateBefore = assertProductAxeBaselineDelta({
    point: PRODUCT_A11Y_GATE_POINT_SLOTS.before,
    observedSection: before.activeText,
    measured: summarizeAxeForGate(scopedBefore),
    baseline: (a11yBaseline[PRODUCT_A11Y_GATE_POINT_SLOTS.before] ?? []).map((/** @type {object} */ e) => ({ ...e })),
    artifactPath: axePath,
  }, label)
  const gateAfter = assertProductAxeBaselineDelta({
    point: PRODUCT_A11Y_GATE_POINT_SLOTS.after,
    observedSection: after.activeText,
    measured: summarizeAxeForGate(scopedAfter),
    baseline: (a11yBaseline[PRODUCT_A11Y_GATE_POINT_SLOTS.after] ?? []).map((/** @type {object} */ e) => ({ ...e })),
    artifactPath: axePath,
  }, label)

  const ariaSnapshot = await page.locator(selectors.shell).ariaSnapshot()
  if (!ariaSnapshot || ariaSnapshot.trim().length < minAriaLength) {
    throw new Error(`${label}: empty ARIA snapshot at path evidence.aria; repair: keep product shell mounted.`)
  }
  const screenshotPath = join(rowDir, 'screenshot.png')
  await page.screenshot({ path: screenshotPath })
  const screenshotBytes = statSync(screenshotPath).size
  if (screenshotBytes < minScreenshotBytes) {
    throw new Error(`${label}: blank screenshot (${screenshotBytes} bytes) at path evidence.screenshot; repair: ensure view paints non-trivial pixels.`)
  }

  const accessibility = buildProductAccessibilityEvidence({
    scopeRoot,
    pageWide,
    scopedBefore,
    scopedAfter,
    gateBefore,
    gateAfter,
  }, label)
  const accessibilityVerdict = readProductAccessibilityVerdict(accessibility, route, { label, expectedScopeRoot: scopeRoot })
  if (accessibilityVerdict.result !== 'pass') {
    throw new Error(`${label}: gated accessibility verdict failed at path record.accessibility.gate; repair: resolve gated violations.`)
  }

  const resHtml = await fetch(`${cfg.baseUrl}/index.html`)
  if (!resHtml.ok) {
    throw new Error(`${label}: HTTP ${resHtml.status} fetching served index.html from ${cfg.baseUrl}; repair: keep static driver serving index.html.`)
  }
  const servedHtml = await resHtml.text()
  const provenance = await collectServedProvenance({
    baseUrl: cfg.baseUrl,
    servedHtml,
    distRoot,
    cwd: cfg.cwd ?? distRoot,
    env: cfg.env ?? process.env,
    exec: cfg.exec,
    provenanceSource: cfg.provenanceSource,
    rootLabel: cfg.rootLabel,
    viewport,
    targetIdentity: { kind: 'product', id: cfg.targetId, createdAtMs },
    themeObservations: [{ ...themeObservation }],
    assetPattern: cfg.assetPattern,
    label,
  })

  const record = {
    target: cfg.targetId,
    kind: 'product',
    rowTheme: theme,
    routeKey: route.key,
    route: route.route,
    observedRoute: before.location,
    initialSection: route.initialSection,
    activeSectionBefore: before.activeText,
    activeSectionAfter: after.activeText,
    interaction: {
      name: action.name,
      from: action.from,
      to: action.to,
      completed: true,
      observedAtMs: actionObservedAtMs,
    },
    theme: { ...themeObservation },
    notice: route.notice && noticeRecordBefore && noticeRecordAfter
      ? { name: route.notice.name, selector: route.notice.selector, before: noticeRecordBefore, after: noticeRecordAfter }
      : null,
    chrome: {
      selector: selectors.chrome,
      children: before.chromeChildren,
      box: before.chromeBox,
    },
    body: buildProductBodyRecord({
      accepted: acceptedBefore,
      observation: activeBefore,
      box: before.bodyBox,
      selector: selectors.body,
      activeViewSelector: selectors.activeView,
    }),
    view: buildProductViewRecord({
      accepted: acceptedAfter,
      observation: activeAfter,
      stageDescendantsAfter: after.stageDescendants,
      selector: selectors.sectionView,
      activeViewSelector: selectors.activeView,
    }),
    computedStyles: { ...before.computed },
    viewport: { ...viewport },
    accessibility,
    producedAtMs: Date.now(),
  }

  writeFileSync(join(rowDir, 'record.json'), `${JSON.stringify(record, null, 2)}\n`)
  writeFileSync(join(rowDir, 'aria.json'), `${JSON.stringify({ target: cfg.targetId, rowTheme: theme, snapshot: ariaSnapshot }, null, 2)}\n`)
  writeFileSync(join(rowDir, 'provenance.json'), `${JSON.stringify(provenance, null, 2)}\n`)
  writeFileSync(join(rowDir, 'resolution.json'), `${JSON.stringify(proof, null, 2)}\n`)

  for (const name of PRODUCT_ARTIFACT_CLASSES) {
    if (!existsSync(join(rowDir, name))) {
      throw new Error(`${label}: missing output artifact ${JSON.stringify(name)} at path run.rowDir/${name}; repair: keep all six artifact writes intact.`)
    }
  }

  return freezeRecord({
    theme,
    rowDir,
    proof,
    provenance,
    accessibility,
    accessibilityVerdict,
    body: acceptedBefore,
    view: acceptedAfter,
    observationTimes: {
      rowStartedAtMs,
      parts: partsObservedAtMs,
      theme: themeObservedAtMs,
      action: actionObservedAtMs,
    },
    activeViewGuards: [...activeViewGuardCalls],
    artifacts: PRODUCT_ARTIFACT_CLASSES.map((name) => join(rowDir, name)),
  })
}
