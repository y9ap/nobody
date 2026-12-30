import { app } from 'electron'
import { FiltersEngine, Request } from '@ghostery/adblocker'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Worker } from 'node:worker_threads'

const bundled = join(import.meta.dirname, '..', '..', 'assets')
const updated = () => app.getPath('userData')

const TYPES = {
  mainFrame: 'main_frame', subFrame: 'sub_frame', stylesheet: 'stylesheet', script: 'script', image: 'image', font: 'font',
  object: 'object', xhr: 'xmlhttprequest', ping: 'ping', cspReport: 'csp_report', media: 'media', webSocket: 'websocket', other: 'other'
}

export const filters = { engine: null, info: null }

function open(dir) {
  const engine = FiltersEngine.deserialize(readFileSync(join(dir, 'engine.bin')))
  const info = JSON.parse(readFileSync(join(dir, 'engine.json'), 'utf8'))
  return { engine, info }
}

export function loadFilters() {
  let best = open(bundled)
  if (existsSync(join(updated(), 'engine.bin'))) {
    try {
      const local = open(updated())
      if (local.info.built >= best.info.built) best = local
    } catch {}
  }
  Object.assign(filters, best)
}

export function updateFilters(fetchText) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(join(import.meta.dirname, 'filter-worker.js'))
    const fail = error => { worker.terminate(); reject(error) }
    worker.on('error', fail)
    worker.on('message', async message => {
      if (message.error) return fail(new Error(message.error))
      if (message.url) {
        try { worker.postMessage({ url: message.url, text: await fetchText(message.url) }) } catch (error) { worker.postMessage({ url: message.url, error: error.message }) }
        return
      }
      const dir = updated()
      writeFileSync(join(dir, 'engine.bin.tmp'), message.data)
      renameSync(join(dir, 'engine.bin.tmp'), join(dir, 'engine.bin'))
      writeFileSync(join(dir, 'engine.json'), JSON.stringify(message.info))
      Object.assign(filters, open(dir))
      worker.terminate()
      resolve(message.info)
    })
  })
}

export function toRequest(details, sourceUrl) {
  return Request.fromRawDetails({
    requestId: String(details.id), url: details.url, type: TYPES[details.resourceType] ?? 'other', sourceUrl: sourceUrl || details.url
  })
}
