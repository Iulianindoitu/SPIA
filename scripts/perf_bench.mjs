// Driven by scripts/perf_bench.py: the idle chat screen, then an answer streamed into a
// conversation of 100 messages, measured in headless Edge.
import { browser, sleep } from './edge.mjs'

const [base, token] = process.argv.slice(2)
const IDLE_S = 20

const { send, close } = await browser()
try {
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' })
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true })
  const cdp = (m, p) => send(m, p, sessionId)
  const js = async (expression) => (await cdp('Runtime.evaluate', { expression })).result.value
  const until = async (expression, seconds) => {
    for (let i = 0; i < seconds * 20; i++) {
      if (await js(expression)) return
      await sleep(50)
    }
    throw new Error(`not in ${seconds} s: ${expression}`)
  }
  await cdp('Page.enable')
  await cdp('Performance.enable')
  await cdp('Page.addScriptToEvaluateOnNewDocument', {
    source: `window.__spiaToken = ${JSON.stringify(token)}; window.__long = [];
      new PerformanceObserver((l) => window.__long.push(...l.getEntries().map((e) => e.duration))).observe({ type: 'longtask' })`,
  })
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1264, height: 781, deviceScaleFactor: 1, mobile: false })
  await cdp('Page.navigate', { url: `${base}/#/chat` })
  await cdp('Page.bringToFront') // a tab in the background draws no frames
  await until("document.querySelectorAll('[data-testid=thread] ol > li').length >= 100", 20)
  await sleep(3000)
  console.log('idle-start')
  await sleep(IDLE_S * 1000)
  console.log('idle-end')

  const metrics = async () =>
    Object.fromEntries((await cdp('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]))
  await js("document.querySelector('textarea').focus()")
  await cdp('Input.insertText', { text: 'Fă un rezumat, te rog.' })
  await until("!!document.querySelector('textarea').value", 5)
  await js('window.__long.length = 0')
  const before = await metrics()
  await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 })
  await until("!!document.querySelector('.md-streaming')", 20)
  // `md-streaming` marks the answer while it is written
  await until("!document.querySelector('.md-streaming') && document.querySelectorAll('[data-testid=thread] ol > li').length >= 102", 60)
  const after = await metrics()
  const ms = (name) => Math.round((after[name] - before[name]) * 1000)
  console.log(`streaming ${JSON.stringify({
    seconds: Number((after.Timestamp - before.Timestamp).toFixed(1)),
    script_ms: ms('ScriptDuration'),
    layout_ms: ms('LayoutDuration') + ms('RecalcStyleDuration'),
    task_ms: ms('TaskDuration'),
    long_tasks: await js('window.__long.length'),
    longest_ms: Math.round(await js('Math.max(0, ...window.__long)')),
  })}`)
} finally {
  await close()
}
