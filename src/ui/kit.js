const utf8 = new TextEncoder()
const strict = new TextDecoder('utf-8', { fatal: true })
const loose = new TextDecoder()

const toBase64 = data => btoa(Array.from(data, b => String.fromCharCode(b)).join(''))
export function fromBase64(text) {
  const clean = text.replace(/\s+/g, '').replaceAll('-', '+').replaceAll('_', '/').replace(/=+$/, '')
  return Uint8Array.from(atob(clean + '='.repeat((4 - clean.length % 4) % 4)), c => c.charCodeAt(0))
}
const toHex = data => Array.from(data, b => b.toString(16).padStart(2, '0')).join('')
const fromHex = text => {
  const clean = text.replace(/0x|\\x|[\s:,]/gi, '')
  if (!clean || clean.length % 2 || /[^0-9a-f]/i.test(clean)) throw new Error('not valid hex')
  return Uint8Array.from(clean.match(/../g), pair => parseInt(pair, 16))
}
const show = data => {
  try { return strict.decode(data) } catch { return `${loose.decode(data)}\n\nnot utf-8, as hex:\n${toHex(data)}` }
}
const digest = name => async text => toHex(new Uint8Array(await crypto.subtle.digest(name, utf8.encode(text))))
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' }

export function readJwt(text) {
  const parts = text.trim().replace(/^bearer\s+/i, '').split('.')
  if (parts.length < 2) throw new Error('a jwt has at least two dot separated parts')
  const [head, body] = parts.slice(0, 2).map(part => JSON.parse(strict.decode(fromBase64(part))))
  const times = ['iat', 'nbf', 'exp'].filter(key => Number.isFinite(body[key])).map(key => `${key}  ${new Date(body[key] * 1000).toISOString()}`)
  if (Number.isFinite(body.exp)) times.push(body.exp * 1000 < Date.now() ? 'expired' : 'not expired')
  return [JSON.stringify(head, null, 2), JSON.stringify(body, null, 2), ...(times.length ? [times.join('\n')] : []), 'signature not verified'].join('\n\n')
}

export function readTime(text) {
  const value = text.trim()
  let date = new Date(value || Date.now())
  if (/^-?\d+(\.\d+)?$/.test(value)) {
    const n = Number(value)
    const size = Math.abs(n)
    date = new Date(size < 1e11 ? n * 1000 : size < 1e14 ? n : size < 1e17 ? n / 1e3 : n / 1e6)
  }
  if (Number.isNaN(date.getTime())) throw new Error('not a date')
  return `${date.toISOString()}\n${Math.floor(date / 1000)} seconds\n${date.getTime()} milliseconds`
}

export const TOOLS = {
  'base64 encode': text => toBase64(utf8.encode(text)),
  'base64 decode': text => show(fromBase64(text)),
  'url encode': text => encodeURIComponent(text),
  'url decode': text => decodeURIComponent(text.replaceAll('+', ' ')),
  'hex encode': text => toHex(utf8.encode(text)),
  'hex decode': text => show(fromHex(text)),
  'html encode': text => text.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`),
  'html decode': text => text.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name) => hex || dec ? String.fromCodePoint(parseInt(hex ?? dec, hex ? 16 : 10)) : NAMED[name] ?? all),
  'jwt': readJwt,
  'json format': text => JSON.stringify(JSON.parse(text), null, 2),
  'sha-1': digest('SHA-1'),
  'sha-256': digest('SHA-256'),
  'sha-512': digest('SHA-512'),
  'timestamp': readTime,
  'uuid': () => crypto.randomUUID()
}
