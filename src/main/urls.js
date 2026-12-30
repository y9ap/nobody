import { getDomain, parse } from 'tldts'

const TRACKING = new Set([
  'fbclid', 'gclid', 'gclsrc', 'dclid', 'gbraid', 'wbraid', 'msclkid', 'twclid', 'ttclid', 'yclid', 'li_fat_id',
  'igshid', 'igsh', 'mc_cid', 'mc_eid', '_hsenc', '_hsmi', '__hssc', '__hstc', '__hsfp', 'hsctatracking', 'mkt_tok',
  'vero_id', 'vero_conv', 'oly_anon_id', 'oly_enc_id', '_openstat', 'wickedid', 's_cid', 'epik', 'srsltid',
  'ml_subscriber', 'ml_subscriber_hash', 'rb_clickid', 'irclickid', '_kx', 'ref_src', 'ref_url', 'guccounter'
])

export function isTrackingParam(name) {
  const key = name.toLowerCase()
  return key.startsWith('utm_') || TRACKING.has(key)
}

export function cleanUrl(raw) {
  const cut = raw.indexOf('?')
  if (cut < 0) return raw
  const hashAt = raw.indexOf('#')
  if (hashAt >= 0 && hashAt < cut) return raw
  const hash = hashAt >= 0 ? raw.slice(hashAt) : ''
  const parts = raw.slice(cut + 1, hashAt >= 0 ? hashAt : undefined).split('&')
  const kept = parts.filter(part => {
    const name = part.split('=')[0]
    try { return !isTrackingParam(decodeURIComponent(name)) } catch { return true }
  })
  if (kept.length === parts.length) return raw
  return raw.slice(0, cut) + (kept.length ? `?${kept.join('&')}` : '') + hash
}

export function hostOf(url) {
  try { return new URL(url).hostname } catch { return '' }
}

export function siteOf(url) {
  const host = hostOf(url)
  return getDomain(host, { allowPrivateDomains: true }) ?? host
}

export function isPrivateHost(host) {
  const name = host.replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase()
  if (name === 'localhost' || name.endsWith('.localhost') || name.endsWith('.local') || name.endsWith('.internal')) return true
  if (name.includes(':')) {
    if (name === '::' || name === '::1' || /^f[cd]/.test(name) || /^fe[89ab]/.test(name)) return true
    const mapped = name.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/)
    if (!mapped) return false
    const hi = parseInt(mapped[1], 16)
    const lo = parseInt(mapped[2], 16)
    return isPrivateHost(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`)
  }
  const v4 = name.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/)
  if (!v4) return false
  const [a, b] = [Number(v4[1]), Number(v4[2])]
  return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127)
}

export const isOnion = host => host.endsWith('.onion')

export function isThirdParty(url, topUrl) {
  if (!topUrl || !/^(https?|wss?):/.test(topUrl)) return false
  return siteOf(url) !== siteOf(topUrl)
}

export function resolveInput(text, searchUrl) {
  const input = text.trim()
  if (!input) return null
  const search = () => searchUrl + encodeURIComponent(input)
  if (/^(https?|file|view-source):/i.test(input)) {
    try { return new URL(input).href } catch { return search() }
  }
  if (input === 'about:blank') return input
  if (/\s/.test(input)) return search()
  let url
  try { url = new URL(`https://${input}`) } catch { return search() }
  if (url.username && !input.includes('/')) return search()
  const host = url.hostname
  const typedHost = input.split(/[/?#]/)[0]
  const info = parse(host)
  if (info.isIp && !/^(\d+(\.\d+){3}|\[.+\])(:\d+)?$/.test(typedHost)) return search()
  if (info.isIp && !isPrivateHost(host)) return url.href
  if (isPrivateHost(host)) return new URL(`http://${input}`).href
  if (isOnion(host) || (!info.isIp && info.domain && (info.isIcann || info.isPrivate))) return url.href
  if (/^[a-z0-9-]+:\d+/i.test(input)) return new URL(`http://${input}`).href
  return search()
}
