/* Browser-evaluated DOM probe callbacks for @peasant-labs/fairtest/product.
 *
 * Plain, self-contained functions serialized by Playwright's page.evaluate /
 * waitForFunction calls. Hold no Node built-ins, no test-runner imports, and
 * no application-specific selectors or labels. */

/**
 * Measure the mounted active view and its enclosing container inside the live
 * page. Excluded (unrendered) active roots are reported by mode in `refusals`
 * and excluded from the rendered descendants and textLength counts.
 * @param {{ container: string, activeView: string, stage: string }} selectors
 */
export function measureProductView(selectors) {
  const container = document.querySelector(selectors.container)
  const stage = document.querySelector(selectors.stage)
  const roots = [...document.querySelectorAll(selectors.activeView)]
  const stageRect = stage ? stage.getBoundingClientRect() : null
  const refusals = []
  let rendered = 0
  let descendants = 0
  let textLength = 0
  for (const root of roots) {
    const rect = root.getBoundingClientRect()
    const style = getComputedStyle(root)
    let opacity = 1
    for (let node = root; node; node = node.parentElement) {
      opacity *= Number.parseFloat(getComputedStyle(node).opacity || '1')
      if (node === container) break
    }
    const clips = []
    for (let node = root.parentElement; node; node = node.parentElement) {
      const parent = getComputedStyle(node)
      if (parent.overflowX !== 'visible' || parent.overflowY !== 'visible') {
        clips.push(node.getBoundingClientRect())
      }
      if (node === container) break
    }
    const left = clips.reduce((edge, box) => Math.max(edge, box.left), rect.left)
    const top = clips.reduce((edge, box) => Math.max(edge, box.top), rect.top)
    const right = clips.reduce((edge, box) => Math.min(edge, box.right), rect.right)
    const bottom = clips.reduce((edge, box) => Math.min(edge, box.bottom), rect.bottom)
    const intersectsStage = !!stageRect
      && left < stageRect.right && right > stageRect.left
      && top < stageRect.bottom && bottom > stageRect.top
    const width = Math.round(rect.width)
    const height = Math.round(rect.height)
    const visibleWidth = intersectsStage ? Math.max(0, Math.min(right, stageRect.right) - Math.max(left, stageRect.left)) : 0
    const visibleHeight = intersectsStage ? Math.max(0, Math.min(bottom, stageRect.bottom) - Math.max(top, stageRect.top)) : 0
    let mode = ''
    if (style.display === 'none') mode = 'display-none'
    else if (style.visibility === 'hidden' || style.visibility === 'collapse') mode = 'visibility-hidden'
    else if (opacity <= 0) mode = 'opacity-zero'
    else if (width <= 0 || height <= 0) mode = 'zero-size'
    else if (!intersectsStage || visibleWidth <= 0 || visibleHeight <= 0) mode = 'clipped'
    if (mode) {
      refusals.push({
        mode,
        display: style.display,
        visibility: style.visibility,
        opacity: Math.round(opacity * 1000) / 1000,
        width,
        height,
        intersectsStage,
      })
      continue
    }
    rendered += 1
    descendants += root.querySelectorAll('*').length
    textLength += (root.textContent || '').trim().length
  }
  return {
    activeView: {
      roots: roots.length,
      rendered,
      descendants,
      textLength,
      refusals,
    },
    container: {
      descendants: container ? container.querySelectorAll('*').length : -1,
      textLength: ((container ? container.textContent : '') || '').trim().length,
    },
  }
}

/**
 * Read a route's page-level notice inside the live page.
 * @param {{ notice: { selector: string, status: string, absent: readonly string[], computed: readonly { name: string, selector: string, property: string, equals?: string, token?: string }[] }, body: string }} input
 */
export function readProductNotice({ notice, body }) {
  const root = document.querySelector(notice.selector)
  if (!root) return { present: false, insideBody: false, statusText: null, rendered: [], computed: {}, box: null }
  const status = root.querySelector(notice.status)
  const computed = {}
  for (const probe of notice.computed) {
    const element = root.querySelector(probe.selector)
    const style = element ? getComputedStyle(element) : null
    computed[probe.name] = {
      value: style ? String(style[probe.property]) : null,
      token: probe.token ? getComputedStyle(document.documentElement).getPropertyValue(probe.token).trim() : null,
    }
  }
  const rect = root.getBoundingClientRect()
  return {
    present: true,
    insideBody: !!root.closest(body),
    statusText: status ? (status.textContent || '').trim() : null,
    rendered: notice.absent.filter((selector) => !!root.querySelector(selector)),
    computed,
    box: { width: Math.round(rect.width), height: Math.round(rect.height) },
  }
}

/**
 * Read the pre-action chrome, body, route, active section, and theme tokens.
 * @param {{ selectors: Record<string, string>, tokenProperties: readonly string[], themeAttribute: string }} input
 */
export function probeProductInitialSurface({ selectors, tokenProperties, themeAttribute }) {
  const query = (name) => document.querySelector(selectors[name])
  const bar = query('chrome')
  const view = query('body')
  const stage = query('sectionView')
  const active = document.querySelector(selectors.activeSection)
  const barRect = bar ? bar.getBoundingClientRect() : null
  const viewRect = view ? view.getBoundingClientRect() : null
  const rootStyle = getComputedStyle(document.documentElement)
  const tokens = {}
  for (const prop of tokenProperties) {
    tokens[prop] = (rootStyle.getPropertyValue(prop) || '').trim()
  }
  return {
    rawTheme: document.documentElement.getAttribute(themeAttribute),
    chromeChildren: bar ? bar.childElementCount : -1,
    chromeTextLength: ((bar ? bar.textContent : '') || '').trim().length,
    chromeBox: barRect ? { width: Math.round(barRect.width), height: Math.round(barRect.height) } : null,
    bodyChildren: view ? view.childElementCount : -1,
    bodyBox: viewRect ? { width: Math.round(viewRect.width), height: Math.round(viewRect.height) } : null,
    stagePresent: !!stage,
    stageDescendants: stage ? stage.querySelectorAll('*').length : -1,
    activeText: active ? (active.textContent || '').trim() : null,
    activeHasClass: !!document.querySelector(selectors.activeSectionItem),
    location: location.pathname + location.search + location.hash,
    computed: {
      viewBackground: view ? getComputedStyle(view).backgroundColor : null,
      tokens,
    },
  }
}

/**
 * In-page predicate passed to page.waitForFunction after triggering a section switch.
 * @param {{ activeSection: string, actionLabel: string }} input
 */
export function waitForProductActiveSection({ activeSection, actionLabel }) {
  const el = document.querySelector(activeSection)
  return !!el && (el.textContent || '').trim().toLowerCase().includes(actionLabel)
}

/**
 * Read the post-action active section and mounted stage inside the live page.
 * @param {Record<string, string>} selectors
 */
export function probeProductAfterSurface(selectors) {
  const active = document.querySelector(selectors.activeSection)
  const stage = document.querySelector(selectors.sectionView)
  return {
    activeText: active ? (active.textContent || '').trim() : null,
    activeHasClass: !!document.querySelector(selectors.activeSectionItem),
    stageDescendants: stage ? stage.querySelectorAll('*').length : -1,
    location: location.pathname + location.search + location.hash,
  }
}
