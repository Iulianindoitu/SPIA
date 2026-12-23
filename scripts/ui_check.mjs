// Driven by scripts/ui_check.py: opens every screen in headless Edge through the DevTools
// protocol (Node's own WebSocket, no extra package) and looks for cut-off content.
import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const [base, token, out] = process.argv.slice(2)
const SCREENS = ['chat', 'flow', 'dashboard', 'approvals', 'policies', 'lab', 'models', 'audit', 'settings', 'study',
  ...['providers', 'policies', 'audit', 'integrity', 'shortcuts', 'about'].map((tab) => `settings/${tab}`)]
// Client areas: the smallest window, the usual one, a full HD one, and a 1920x1080 screen at 150%.
const SIZES = [[944, 601], [1264, 781], [1264, 621], [1904, 1041]]
const STATE = { issues: [], profile: 'balanced', policy_version: 'balanced-4', s2_active: true, s2_state: 'ready',
  chat_protected: true, demo_active: false, demo_until_utc: null }
const STATES = {
  protected: {},
  reduced: { s2_active: false, s2_state: 'not_installed' },
  chat_unprotected: { chat_protected: false },
  off: { demo_active: true, demo_until_utc: '2026-12-22T20:15:00.000Z', chat_protected: false, s2_active: false, s2_state: 'error' },
}
const SHOTS = new Set(['944x601', '1264x781'])
const EDGE = process.env.SPIA_EDGE ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** A headless Edge of its own: a tab in the background draws no frames, so parts that share
 *  a browser would have to wait for each other. */
async function browser() {
  const profile = mkdtempSync(join(tmpdir(), 'spia-edge-'))
  const edge = spawn(EDGE, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
    '--no-first-run', '--disable-extensions', 'about:blank'])
  // Edge writes the port it chose into its profile (on Windows it does not print it).
  let endpoint = null
  for (let i = 0; i < 100 && !endpoint; i++) {
    await sleep(100)
    try {
      const [port, path] = readFileSync(join(profile, 'DevToolsActivePort'), 'utf-8').split('\n')
      if (path) endpoint = `ws://127.0.0.1:${port}${path.trim()}`
    } catch {
      /* not written yet */
    }
  }
  if (!endpoint) {
    edge.kill()
    throw new Error('Edge did not start')
  }

  const ws = new WebSocket(endpoint)
  await new Promise((r) => ws.addEventListener('open', r))
  let id = 0
  const waiting = new Map()
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data)
    if (m.id) waiting.get(m.id)?.(m)
  })
  const send = (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
      const n = ++id
      // A browser that stops answering is a failure of its part, not an endless wait.
      const late = setTimeout(() => reject(new Error(`${method}: no answer in 30 s ${String(params.expression ?? '').slice(0, 120)}`)), 30_000)
      waiting.set(n, (m) => (clearTimeout(late), m.error ? reject(new Error(`${method}: ${m.error.message}`)) : resolve(m.result)))
      ws.send(JSON.stringify({ id: n, method, params, sessionId }))
    })
  const close = async () => {
    ws.send(JSON.stringify({ id: ++id, method: 'Browser.close' }))
    await sleep(500)
    edge.kill()
    try {
      rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
    } catch {
      /* a temporary folder still held by Edge */
    }
  }
  return { send, close }
}

// Runs in the page. Reports visible elements that reach past the side of their nearest clipping
// ancestor (or of the window), and containers that scroll sideways without being meant to.
function inspect() {
  const problems = []
  const name = (el) => `<${el.tagName.toLowerCase()}> ${(el.innerText || el.getAttribute('aria-label') || String(el.className)).trim().slice(0, 50).replace(/\n/g, ' / ')}`
  const wide = (el) => el.closest('pre, table, [data-wide], .overflow-x-auto')
  for (const el of document.querySelectorAll('body *')) {
    const r = el.getBoundingClientRect()
    const style = getComputedStyle(el)
    if (style.visibility === 'hidden' || r.height === 0 || el.closest('svg') || el.closest('[aria-hidden]')) continue
    if (el.classList.contains('sr-only') || style.position === 'absolute' && r.width <= 1) continue
    if (/(auto|scroll)/.test(style.overflowX) && el.scrollWidth > el.clientWidth + 1 && !wide(el))
      problems.push(`horizontal scroll ${el.scrollWidth}/${el.clientWidth}: ${name(el)}`)
    if (el.children.length === 0 && el.innerText?.trim() && r.width < 2) problems.push(`zero width: ${name(el)}`)
    if (wide(el)) continue
    let clip = el.parentElement
    while (clip && getComputedStyle(clip).overflowX === 'visible') clip = clip.parentElement
    const c = clip?.getBoundingClientRect()
    const right = Math.min(c?.right ?? Infinity, innerWidth)
    const left = Math.max(c?.left ?? 0, 0)
    // text-overflow: ellipsis is a decision of the design; anything else that is cut is a bug
    if (r.right > right + 1 || r.left < left - 1) problems.push(`cut ${Math.round(r.right - right)} px: ${name(el)}`)
    // Only an element's own text: a decoration (the sidebar's aurora) may reach past the side.
    const ownText = [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.data.trim())
    if (ownText && style.overflowX === 'hidden' && style.textOverflow !== 'ellipsis' && el.scrollWidth > el.clientWidth + 1)
      problems.push(`hidden ${el.scrollWidth}/${el.clientWidth}: ${name(el)}`)
  }
  for (const el of document.querySelectorAll('button, a[href], [role=button]')) {
    const named = el.innerText?.trim() || el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || el.title
    if (!named && el.getClientRects().length) problems.push(`no accessible name: ${el.outerHTML.slice(0, 80)}`)
  }
  return JSON.stringify([...new Set(problems)].slice(0, 6))
}

let failures = 0
/** `sizes`: the windows in which every screen is opened. `actions`: also the drawers, the
 *  questions and the collapsed sidebar. `states`: also the four protection levels. */
async function check({ scale, sizes = [], screens = SCREENS, actions = false, states = false, zoom }) {
  const started = Date.now()
  const { send, close } = await browser()
  try {
    await run(send, scale, sizes, screens, actions, states, zoom)
  } finally {
    await close()
    console.log(`part @${scale * 100}% (${sizes.length} sizes${actions ? `, ${actions}` : ''}${states ? ', states' : ''}): ${Math.round((Date.now() - started) / 1000)} s`)
  }
}

async function run(send, scale, sizes, screens, actions, states, zoom) {
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' })
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true })
  const cdp = (m, p) => send(m, p, sessionId)
  const js = async (expression) => (await cdp('Runtime.evaluate', { expression })).result.value
  /** Until the screen has its data: no request in progress and no placeholder for 300 ms.
   *  A screen still loading after 15 s is a failure, not something to measure. */
  const settled = async () => {
    for (let i = 0, quiet = 0; quiet < 3; i++) {
      await sleep(100)
      quiet = (await js("window.__busy === 0 && !document.querySelector('.skeleton')")) ? quiet + 1 : 0
      if (i < 150) continue
      failures++
      console.log(`still loading: ${await js('location.hash')}`)
      return
    }
  }
  const shoot = async (name) => {
    for (const theme of ['light', 'dark']) {
      await js(`document.documentElement.classList.toggle('dark', ${theme === 'dark'})`)
      await cdp('Page.bringToFront') // a tab in the background draws no frames: half-changed colours
      await sleep(350) // colour transitions
      const { data } = await cdp('Page.captureScreenshot', { format: 'png' })
      writeFileSync(join(out, `${name}-${theme}.png`), Buffer.from(data, 'base64'))
    }
  }
  const report = async (label) => {
    const problems = JSON.parse(await js(`(${inspect})()`))
    for (const p of problems) console.log(`${label}: ${p}`)
    failures += problems.length
  }
  await cdp('Page.enable')
  // No animations: a screenshot must not catch a colour half way.
  await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
  await cdp('Page.addScriptToEvaluateOnNewDocument', {
    // Counts the requests in progress, and lets the state pass answer for /protection. The
    // repeated questions about Ollama do not count: without it each one takes 2 s.
    source: `const real = window.fetch; window.__busy = 0; const asked = new Set()
      window.fetch = async (url, init) => {
        if (window.__protection && String(url).endsWith('/protection')) return new Response(JSON.stringify(window.__protection))
        const path = String(url)
        const repeat = /\\/(models\\/providers|resources)$/.test(path) && asked.has(path)
        asked.add(path)
        if (!repeat) window.__busy++
        try { return await real(url, init) } finally { if (!repeat) window.__busy-- }
      }
      window.__spiaToken = ${JSON.stringify(token)}; window.__csp = [];
      document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(e.violatedDirective + ' ' + e.blockedURI))`,
  })
  await cdp('Page.navigate', { url: `${base}/#/chat` })
  if (zoom) {
    // The size chosen in Settings, as it is after a restart.
    await sleep(300)
    await js(`localStorage.setItem('spia.zoom', '${zoom}')`)
    await cdp('Page.reload')
  }
  for (let i = 0; i < 40 && !(await js("!!document.querySelector('[role=dialog]')")); i++) await sleep(100)
  await js("[...document.querySelectorAll('[role=dialog] button')].find((b) => b.textContent.includes('Sari peste'))?.click()")
  await sleep(300)
  for (const screen of sizes.length ? screens : []) {
    await js(`window.location.hash = '#/${screen}'`)
    await settled() // the data is loaded once; then only the window changes
    for (const [width, height] of sizes) {
      await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: false })
      await sleep(150)
      const label = `${screen} ${width}x${height} @${scale * 100}%${zoom ? `, zoom ${zoom}` : ''}`
      await report(label)
      if (scale === 1 && SHOTS.has(`${width}x${height}`))
        await shoot(`${screen.replace('/', '-')}${zoom ? `-zoom${zoom}` : ''}-${width}x${height}`)
    }
  }
  if (actions) await cdp('Emulation.setDeviceMetricsOverride', { width: 944, height: 601, deviceScaleFactor: scale, mobile: false })
  if (actions === 'new') {
  // The first-run guide, its three steps, opened again from Settings.
  await js("window.location.hash = '#/settings/general'")
  await settled()
  await js("[...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Deschide ghidul').click()")
  await sleep(500)
  for (const step of [1, 2, 3]) {
    await settled()
    if (step === 2) await js("document.querySelector('[role=dialog] details').open = true")
    if (!(await js("!!document.querySelector('[role=dialog] ol')"))) {
      failures++
      console.log(`the guide did not show step ${step}`)
    }
    await report(`guide, step ${step} @${scale * 100}%`)
    if (scale === 1) await shoot(`guide-${step}`)
    if (step < 3) await js("[...document.querySelectorAll('[role=dialog] button')].find((b) => b.textContent.trim() === 'Continuă').click()")
    await sleep(300)
  }
  await js("[...document.querySelectorAll('[role=dialog] button')].find((b) => b.textContent.trim() === 'Sari peste')?.click()")
  await sleep(500)
  // Presentation mode, on the screens most often shown.
  for (const screen of ['dashboard', 'flow', 'lab', 'chat']) {
    await js(`window.location.hash = '#/${screen}'`)
    await js("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'F11' }))")
    await settled()
    if (await js("document.getElementById('sidebar').offsetWidth + document.querySelector('header').offsetWidth * Number(!!document.querySelector('header h1')?.offsetWidth)")) {
      failures++
      console.log(`${screen}: the presentation still shows the sidebar or the top bar`)
    }
    await report(`${screen}, presentation @${scale * 100}%`)
    if (scale === 1) await shoot(`present-${screen}`)
    await js("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))")
  }
  // The PDF reports; ui_check.py reads the files.
  for (const kind of scale === 1 ? ['dashboard', 'lab', 'audit'] : []) {
    await js(`window.location.hash = '#/${kind}'`)
    await settled()
    await js(`document.querySelector('[data-pdf=${kind}]').click()`)
    for (let i = 0; i < 60 && !(await js("document.body.innerText.includes('PDF salvat')")); i++) await sleep(250)
    await js("document.querySelectorAll('.toast button').forEach((b) => b.click())")
    await sleep(200)
  }
  }
  if (actions === 'list') {
  // The collapsed sidebar, through its shortcut, at the smallest size.
  const ctrlB = "window.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', ctrlKey: true }))"
  await js(ctrlB)
  for (const screen of ['approvals', 'chat']) {
    await js(`window.location.hash = '#/${screen}'`)
    await settled()
    if ((await js("document.getElementById('sidebar').offsetWidth")) !== 64) {
      failures++
      console.log(`${screen}: the sidebar did not collapse to 64 px`)
    }
    await report(`${screen}, collapsed sidebar @${scale * 100}%`)
    if (scale === 1) await shoot(`${screen}-collapsed`)
  }
  await js(ctrlB)
  // Approvals: the bar of the selected calls, and the question before rejecting them.
  await js("window.location.hash = '#/approvals'")
  await settled()
  await js("document.querySelectorAll('main input[type=checkbox]').forEach((b) => b.click())")
  await sleep(200)
  await report(`approvals, selection @${scale * 100}%`)
  if (scale === 1) await shoot('approvals-selected')
  await js("[...document.querySelectorAll('[role=toolbar] button')].at(-1)?.click()")
  await sleep(200)
  await report(`approvals, question @${scale * 100}%`)
  if (!(await js("!!document.querySelector('[role=dialog] [data-confirm]')"))) {
    failures++
    console.log('the question before rejecting did not open')
  }
  if (scale === 1) await shoot('approvals-question')
  await js("document.querySelector('[role=dialog][aria-modal] button')?.click()")
  await js("window.location.hash = '#/lab'")
  await settled()
  await js("document.querySelector('[data-whisker]')?.closest('section').scrollIntoView()")
  await js("(() => { const s = document.querySelector('section[aria-label^=Compar] select'); s.value = s.options[1].value; s.dispatchEvent(new Event('change', { bubbles: true })) })()")
  await settled()
  await report(`lab, ablation @${scale * 100}%`)
  if (scale === 1) await shoot('lab-ablation')
  }
  if (actions === 'work') {
  // The command palette, through its shortcut, and a rule opened in the editor from it.
  await js("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }))")
  await sleep(600)
  await settled()
  await report(`palette @${scale * 100}%`)
  if (scale === 1) await shoot('palette')
  await cdp('Input.insertText', { text: 'override' })
  await sleep(200)
  await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 })
  await sleep(300)
  await settled()
  if (!(await js("document.querySelector('[data-editor]')?.shadowRoot.querySelector('.cm-activeLine')?.textContent.includes('override')"))) {
    failures++
    console.log('the palette did not open the rule in the editor')
  }
  if (scale === 1) await shoot('palette-rule')
  await js("document.activeElement?.blur()")
  await js("document.body.dispatchEvent(new KeyboardEvent('keydown', { key: '?', shiftKey: true, bubbles: true }))")
  await sleep(300)
  await report(`shortcuts @${scale * 100}%`)
  if (scale === 1) await shoot('shortcuts')
  await js("document.querySelector('[role=dialog][aria-modal] button')?.click()")
  // The audit log: scrolled to its end, one event in its drawer, and the check of the chain.
  await js("window.location.hash = '#/audit'")
  await settled()
  await js("document.querySelector('[data-events]').scrollTop = 1e6")
  await sleep(300)
  await js("[...document.querySelectorAll('[data-events] button')].at(-1).click()")
  await settled()
  await report(`audit event @${scale * 100}%`)
  if (!(await js("!!document.querySelector('[role=dialog][aria-modal]')"))) {
    failures++
    console.log('the event drawer did not open')
  }
  if (scale === 1) await shoot('audit-event')
  await js("document.querySelector('[role=dialog][aria-modal] button').click()")
  await js("window.location.hash = '#/settings/integrity'")
  await settled()
  await js("document.querySelector('[data-integrity] button').click()")
  await settled()
  if ((await js("document.querySelector('[data-integrity]').dataset.integrity")) !== 'ok') {
    failures++
    console.log('the log of the test was not verified as valid')
  }
  await report(`integrity @${scale * 100}%`)
  if (scale === 1) await shoot('integrity-ok')
  // Policies: the real editor (in its shadow root), an edit, and its changes before saving.
  await js("window.location.hash = '#/policies'")
  await settled()
  await js("document.querySelector('[data-editor]')?.scrollIntoView({ block: 'center' })")
  const typed = await js(`(() => {
    const root = document.querySelector('[data-editor]')?.shadowRoot
    root?.querySelector('.cm-content')?.focus()
    return !!root?.adoptedStyleSheets.length && root.activeElement?.className.includes('cm-content') })()`)
  if (!typed) {
    failures++
    console.log('the YAML editor did not open with its styles')
  }
  await cdp('Input.insertText', { text: '# test\n' })
  await sleep(700) // the check by itself waits for the typing to stop
  await settled()
  await report(`policy editor @${scale * 100}%`)
  if (scale === 1) await shoot('policies-editor')
  await js("[...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Salvează').click()")
  await sleep(200)
  await report(`policy changes @${scale * 100}%`)
  if (!(await js("!!document.querySelector('[role=dialog] [data-kind=add]')"))) {
    failures++
    console.log('the changes of the policy were not shown')
  }
  if (scale === 1) await shoot('policies-changes')
  await js("document.querySelector('[role=dialog][aria-modal] button')?.click()")
  await js("document.querySelector('[data-cell=external-untrusted]').focus()")
  await sleep(450)
  await report(`policy cell @${scale * 100}%`)
  if (scale === 1) await shoot('policies-cell')
  // One stage of a run, in its drawer.
  await js("window.location.hash = '#/flow'")
  await settled()
  await js("document.querySelector('[data-node=S1] button')?.click()")
  await report(`flow drawer @${scale * 100}%`)
  if (!(await js("!!document.querySelector('[role=dialog][aria-modal]')"))) {
    failures++
    console.log('the stage drawer did not open')
  }
  if (scale === 1) await shoot('flow-drawer')
  await js("document.querySelector('[role=dialog][aria-modal] button').click()")
  await js("window.location.hash = '#/chat'")
  await settled()
  // A blocked message, its card, and all the details in the drawer.
  await js("[...document.querySelectorAll('aside button')].find((b) => b.textContent.includes('contract')).click()")
  await settled()
  await report(`blocked message @${scale * 100}%`)
  if (scale === 1) await shoot('chat-blocked')
  await js("[...document.querySelectorAll('button')].find((b) => b.textContent.includes('Toate detaliile'))?.click()")
  if (!(await js("!!document.querySelector('[role=dialog][aria-modal]')"))) {
    failures++
    console.log('the decision drawer did not open')
  }
  await report(`decision drawer @${scale * 100}%`)
  if (scale === 1) await shoot('chat-drawer')
  await js("document.querySelector('[role=dialog][aria-modal] button').click()")
  }
  if (states) {
    // The protection states and the notifications, at the smallest size.
    await cdp('Emulation.setDeviceMetricsOverride', { width: 944, height: 601, deviceScaleFactor: 1, mobile: false })
    await js("window.location.hash = '#/chat'")
    await settled()
    for (const [level, patch] of Object.entries(STATES)) {
      await js(`window.__protection = ${JSON.stringify({ ...STATE, level, ...patch })}`)
      // shown at the next poll of the page (3 s)
      for (let i = 0; i < 80 && (await js("document.querySelector('[data-level]')?.dataset.level")) !== level; i++) await sleep(100)
      await js("document.querySelector('[data-level]').click()")
      await js(`window.dispatchEvent(new CustomEvent('spia:toast', { detail: { id: 1, key: 'x', ms: 9e6, tone: 'warn', sticky: true,
        text: 'Un apel de unealtă așteaptă aprobarea (în total 2).', action: { label: 'Deschide', href: '#/approvals' } } }))`)
      await sleep(400)
      if ((await js("document.querySelector('[data-level]').dataset.level")) !== level) {
        failures++
        console.log(`state ${level}: not shown`)
      }
      await report(`state ${level}`)
      const covered = await js(`(() => {
        const send = [...document.querySelectorAll('button')].find((b) => b.textContent.includes('Trimite')).getBoundingClientRect()
        return !!document.elementFromPoint(send.x + send.width / 2, send.y + send.height / 2)?.closest('.toast') })()`)
      if (covered) {
        failures++
        console.log('a notification covers the Send button')
      }
      await shoot(`state-${level}`)
      await js("document.querySelector('[data-level]').click()")
    }
  }
  const csp = await js('JSON.stringify([...new Set(window.__csp)])')
  if (csp !== '[]') {
    failures++
    console.log(`CSP violations @${scale * 100}%: ${csp}`)
  }
}

const parts = [
  { scale: 1, sizes: SIZES, screens: SCREENS.slice(0, 5) },
  { scale: 1, sizes: SIZES, screens: SCREENS.slice(5, 10) },
  { scale: 1, sizes: SIZES, screens: SCREENS.slice(10) },
  { scale: 1, sizes: SIZES.slice(0, 1), zoom: '125' },
  { scale: 1, states: true },
  // the actions, in three parts that do not depend on each other
  ...['list', 'work', 'new'].map((actions) => ({ scale: 1, actions })),
  { scale: 1.25, sizes: SIZES, actions: 'list' },
  { scale: 1.25, actions: 'work' },
  { scale: 1.5, sizes: SIZES, actions: 'work' },
  { scale: 1.5, actions: 'list' },
  { scale: 1.5, actions: 'new' },
]
// Side by side, but not more browsers at once than the computer can carry.
const results = []
let next = 0
await Promise.all(Array.from({ length: 6 }, async () => {
  while (next < parts.length) {
    const i = next++
    results[i] = await check(parts[i]).then(() => ({ status: 'fulfilled' }), (reason) => ({ status: 'rejected', reason }))
  }
}))
for (const [i, r] of results.entries())
  if (r.status === 'rejected') {
    failures++
    console.log(`part ${i + 1} stopped: ${r.reason?.stack ?? r.reason}`)
  }
console.log(failures ? `FAIL: ${failures} problems` : `PASS: ${SCREENS.length} screens, ${SIZES.length} sizes, 3 scales. Screenshots: ${out}`)
process.exit(failures ? 1 : 0)
