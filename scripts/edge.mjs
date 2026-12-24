// A headless Edge driven through the DevTools protocol (Node's own WebSocket, no extra
// package). Shared by ui_check.mjs and perf_bench.mjs.
import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const EDGE = process.env.SPIA_EDGE ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** A headless Edge of its own: a tab in the background draws no frames, so parts that share
 *  a browser would have to wait for each other. */
export async function browser() {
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
