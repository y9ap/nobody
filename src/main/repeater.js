import { net } from 'electron'

const CAP = 2 * 1024 * 1024
const REFUSED = new Set(['host', 'content-length', 'connection', 'transfer-encoding', 'trailer', 'te', 'upgrade', 'keep-alive', 'accept-encoding'])

export function parseHeaders(text) {
  const headers = []
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue
    const at = line.indexOf(':', line.startsWith(':') ? 1 : 0)
    if (at < 1) throw new Error(`bad header line: ${line.slice(0, 60)}`)
    const name = line.slice(0, at).trim()
    if (!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(name)) throw new Error(`bad header name: ${name.slice(0, 60)}`)
    headers.push([name, line.slice(at + 1).trim()])
  }
  return headers
}

export function send(identity, guard, { method, url, headers, body }) {
  const target = new URL(url)
  if (!/^https?:$/.test(target.protocol)) throw new Error('only http and https can be sent')
  if (!/^[A-Z]{1,20}$/.test(method)) throw new Error('bad method')
  const pairs = parseHeaders(headers)
  return new Promise((resolve, reject) => {
    const started = Date.now()
    guard.trusted.add(target.href)
    const request = net.request({ method, url: target.href, session: identity.session, redirect: 'manual', useSessionCookies: false, credentials: 'omit' })
    const timer = setTimeout(() => finish(reject, new Error('no answer after 60 seconds')), 60000)
    let settled = false
    const finish = (settle, value) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      guard.trusted.delete(target.href)
      settle(value)
      request.abort()
    }
    const skipped = []
    for (const [name, value] of pairs) {
      if (REFUSED.has(name.toLowerCase())) { skipped.push(name); continue }
      try { request.setHeader(name, value) } catch { skipped.push(name) }
    }
    const meta = (status, text, head) => ({ status, text, headers: head, skipped, took: Date.now() - started })
    request.on('redirect', (status, _, location, head) => finish(resolve, { ...meta(status, 'redirect', head), body: '', size: 0, location }))
    request.on('response', response => {
      const chunks = []
      let size = 0
      const wrap = cut => finish(resolve, { ...meta(response.statusCode, response.statusMessage, response.headers), body: Buffer.concat(chunks).toString('utf8'), size, cut })
      response.on('data', chunk => {
        size += chunk.length
        chunks.push(chunk)
        if (size > CAP) wrap(true)
      })
      response.on('end', () => wrap(false))
      response.on('error', error => finish(reject, error))
    })
    request.on('error', error => finish(reject, error))
    if (body && method !== 'GET' && method !== 'HEAD') request.write(body)
    request.end()
  })
}
