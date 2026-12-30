import { FiltersEngine, fullLists } from '@ghostery/adblocker'
import { parentPort } from 'node:worker_threads'

const waiting = new Map()
parentPort.on('message', ({ url, text, error }) => {
  const job = waiting.get(url)
  waiting.delete(url)
  if (error) job?.reject(new Error(error))
  else job?.resolve({ text: async () => text, json: async () => JSON.parse(text) })
})
const get = url => new Promise((resolve, reject) => {
  waiting.set(url, { resolve, reject })
  parentPort.postMessage({ url })
})

try {
  const engine = await FiltersEngine.fromLists(get, fullLists, { enableCompression: true })
  const { networkFilters, cosmeticFilters } = engine.getFilters()
  if (networkFilters.length < 20000) throw new Error('filter lists came back incomplete')
  parentPort.postMessage({
    data: engine.serialize(),
    info: { built: new Date().toISOString().slice(0, 10), lists: fullLists.length, network: networkFilters.length, cosmetic: cosmeticFilters.length }
  })
} catch (error) {
  parentPort.postMessage({ error: error.message })
}
