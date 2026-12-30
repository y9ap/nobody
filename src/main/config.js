export const REPO = 'y9ap/nobody'
export const NAME = 'nobody'
export const CORES = 8
export const MEMORY = 8
export const GPU_VENDOR = 'Google Inc. (Intel)'
export const GPU_RENDERER = 'ANGLE (Intel, Intel(R) UHD Graphics 630 (0x00003E92) Direct3D11 vs_5_0 ps_5_0, D3D11)'
export const PLATFORM_VERSION = '19.0.0'
export const BLACKHOLE_DNS = 'https://127.0.0.1:1/dns-query'

export const ENGINES = {
  duckduckgo: { label: 'DuckDuckGo', url: 'https://duckduckgo.com/?q=' },
  startpage: { label: 'Startpage', url: 'https://www.startpage.com/do/search?q=' },
  brave: { label: 'Brave Search', url: 'https://search.brave.com/search?q=' },
  mojeek: { label: 'Mojeek', url: 'https://www.mojeek.com/search?q=' }
}

export const RESOLVERS = {
  quad9: { label: 'Quad9', url: 'https://9.9.9.9/dns-query' },
  cloudflare: { label: 'Cloudflare', url: 'https://1.1.1.1/dns-query' },
  mullvad: { label: 'Mullvad', url: 'https://dns.mullvad.net/dns-query' }
}

export const LAYOUT = { sidebar: 236, rail: 60, toolbar: 48, strip: 52, panel: 460, gap: 8, radius: 12 }

export const chromeMajor = process.versions.chrome?.split('.')[0] ?? '0'
export const USER_AGENT = `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chromeMajor}.0.0.0 Safari/537.36`
export const BRANDS = [
  { brand: 'Chromium', version: chromeMajor },
  { brand: 'Google Chrome', version: chromeMajor },
  { brand: 'Not_A Brand', version: '24' }
]
export const FULL_BRANDS = BRANDS.map(b => ({ brand: b.brand, version: `${b.version}.0.0.0` }))
