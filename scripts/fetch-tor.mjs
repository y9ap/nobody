import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const VERSION = '16.0.4'
const SHA256 = 'a604c095282582fb7a466a47c945715f0ea148cbe8bbfe71a070970c702dbbd9'
const FILE = `tor-expert-bundle-windows-x86_64-${VERSION}.tar.gz`
const SOURCES = [
  `https://dist.torproject.org/torbrowser/${VERSION}/${FILE}`,
  `https://archive.torproject.org/tor-package-archive/torbrowser/${VERSION}/${FILE}`
]

const vendor = join(dirname(fileURLToPath(import.meta.url)), '..', 'vendor', 'tor')

async function download() {
  for (const url of SOURCES) {
    const res = await fetch(url).catch(() => null)
    if (res?.ok) return Buffer.from(await res.arrayBuffer())
    console.log(`skipped ${url}: ${res?.status ?? 'unreachable'}`)
  }
  throw new Error('tor bundle could not be downloaded')
}

const archive = await download()
const actual = createHash('sha256').update(archive).digest('hex')
if (actual !== SHA256) throw new Error(`tor bundle checksum mismatch: ${actual}`)

const work = mkdtempSync(join(tmpdir(), 'nobody-tor-'))
writeFileSync(join(work, 'bundle.tar.gz'), archive)
rmSync(vendor, { recursive: true, force: true })
mkdirSync(vendor, { recursive: true })
const tar = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe')
execFileSync(existsSync(tar) ? tar : 'tar', ['-xzf', 'bundle.tar.gz', '-C', vendor], { cwd: work })
rmSync(work, { recursive: true, force: true })
console.log(`tor ${VERSION} ready, sha256 verified`)
