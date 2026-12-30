import { FiltersEngine, fullLists } from '@ghostery/adblocker'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const assets = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets')
mkdirSync(assets, { recursive: true })
const engine = await FiltersEngine.fromLists(fetch, fullLists, { enableCompression: true })
const data = engine.serialize()
writeFileSync(join(assets, 'engine.bin'), data)
const { networkFilters, cosmeticFilters } = engine.getFilters()
writeFileSync(join(assets, 'engine.json'), JSON.stringify({
  built: new Date().toISOString().slice(0, 10),
  lists: fullLists.length,
  network: networkFilters.length,
  cosmetic: cosmeticFilters.length
}))
console.log(`${networkFilters.length} network and ${cosmeticFilters.length} cosmetic filters, ${(data.length / 1e6).toFixed(1)} MB`)
