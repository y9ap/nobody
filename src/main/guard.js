import { BRANDS, FULL_BRANDS, PLATFORM_VERSION } from './config.js'
import { filters, toRequest } from './filters.js'
import { cleanUrl, hostOf, isOnion, isPrivateHost, isThirdParty, siteOf } from './urls.js'

const WEB = /^(https?|wss?):/
const LIMIT = 1500
const structured = list => list.map(b => `"${b.brand}";v="${b.version}"`).join(', ')
const HINTS = {
  'sec-ch-ua': structured(BRANDS),
  'sec-ch-ua-mobile': '?0',
  'sec-ch-ua-platform': '"Windows"',
  'sec-ch-ua-platform-version': `"${PLATFORM_VERSION}"`,
  'sec-ch-ua-full-version-list': structured(FULL_BRANDS),
  'sec-ch-ua-full-version': `"${FULL_BRANDS[0].version}"`,
  'sec-ch-ua-arch': '"x86"',
  'sec-ch-ua-bitness': '"64"',
  'sec-ch-ua-model': '""'
}
const BEACONS = new Set(['report-to', 'nel', 'reporting-endpoints', 'content-security-policy-report-only'])

function frameUrls(details) {
  try {
    return { frame: details.frame?.url ?? '', top: details.frame?.top?.url ?? '' }
  } catch {
    return { frame: '', top: '' }
  }
}

export class Guard {
  constructor({ tabOf, isOpen, onTraffic, onBlock }) {
    this.tabOf = tabOf
    this.isOpen = isOpen
    this.onTraffic = onTraffic
    this.onBlock = onBlock
    this.reset()
  }

  reset() {
    this.trusted = new Set()
    this.unshielded = new Set()
    this.scriptless = new Set()
    this.plain = new Set()
    this.certs = new Set()
    this.log = new Map()
  }

  shielded(topUrl) {
    return !this.unshielded.has(siteOf(topUrl))
  }

  context(details) {
    const main = details.resourceType === 'mainFrame'
    const urls = frameUrls(details)
    const top = main ? details.url : urls.top || details.referrer || ''
    return { main, top, source: main ? details.url : urls.frame || top, shield: this.shielded(top || details.url) }
  }

  record(details, patch) {
    const entry = this.log.get(details.id) ?? {
      id: details.id, tab: this.tabOf(details.webContentsId)?.id ?? null, time: Date.now(), method: details.method, url: details.url, type: details.resourceType
    }
    Object.assign(entry, patch)
    this.log.set(details.id, entry)
    if (this.log.size > LIMIT) this.log.delete(this.log.keys().next().value)
    this.onTraffic(entry)
  }

  block(details, reason) {
    this.record(details, { blocked: reason, done: true })
    const tab = this.tabOf(details.webContentsId)
    if (tab && details.resourceType !== 'mainFrame') this.onBlock(tab, hostOf(details.url), reason)
    return { cancel: true }
  }

  decide(details) {
    if (!WEB.test(details.url)) return {}
    if (!this.isOpen()) return { cancel: true }
    if (this.trusted.has(details.url)) return {}
    const url = new URL(details.url)
    const { main, top, source, shield } = this.context(details)
    const local = isPrivateHost(url.hostname)
    const tab = this.tabOf(details.webContentsId)

    if (!main && local && (source || details.webContentsId) && !isPrivateHost(hostOf(source || top))) return this.block(details, 'local network probe')
    if (url.protocol === 'http:' && !local && !isOnion(url.hostname) && !this.plain.has(url.hostname)) {
      if (main && tab) tab.upgraded = details.url
      url.protocol = 'https:'
      return { redirectURL: url.href }
    }
    if (!shield) return {}
    if (details.method === 'GET' && (main || details.resourceType === 'subFrame')) {
      const clean = cleanUrl(details.url)
      if (clean !== details.url) return { redirectURL: clean }
    }
    if (main) return {}
    const request = toRequest(details, source)
    const { match, redirect } = filters.engine.match(request)
    if (redirect) {
      this.block(details, 'neutered')
      return { redirectURL: redirect.dataUrl }
    }
    return match ? this.block(details, 'filter list') : {}
  }

  install(identity) {
    const { webRequest } = identity.session
    webRequest.onBeforeRequest((details, done) => {
      let verdict
      try { verdict = this.decide(details) } catch { verdict = { cancel: true } }
      done(verdict)
    })

    webRequest.onBeforeSendHeaders((details, done) => {
      const headers = { ...details.requestHeaders }
      if (this.trusted.has(details.url)) return done({ requestHeaders: headers })
      for (const name of Object.keys(headers)) {
        const key = name.toLowerCase()
        if (HINTS[key]) headers[name] = HINTS[key]
        if (key === 'sec-ch-ua-wow64') headers[name] = '?0'
      }
      const { main, top, source, shield } = this.context(details)
      if (shield && Object.keys(headers).some(name => name.toLowerCase() === 'service-worker')) return done({ cancel: true })
      headers['Sec-GPC'] = '1'
      if (isOnion(hostOf(source)) && siteOf(source) !== siteOf(details.url)) {
        delete headers.Referer
        if (headers.Origin) headers.Origin = 'null'
      }
      if (shield && !main && isThirdParty(details.url, top)) delete headers.Cookie
      done({ requestHeaders: headers })
    })

    webRequest.onSendHeaders(details => {
      if (WEB.test(details.url)) this.record(details, { requestHeaders: details.requestHeaders })
    })

    webRequest.onHeadersReceived((details, done) => {
      if (this.trusted.has(details.url)) return done({})
      const headers = {}
      const { main, top, shield } = this.context(details)
      const third = shield && !main && isThirdParty(details.url, top)
      for (const [name, value] of Object.entries(details.responseHeaders ?? {})) {
        const key = name.toLowerCase()
        if (BEACONS.has(key) || (third && key === 'set-cookie')) continue
        headers[name] = value
      }
      const document = main || details.resourceType === 'subFrame'
      const policies = []
      if (document && this.scriptless.has(siteOf(top))) policies.push("script-src 'none'")
      if (document && shield) {
        const extra = filters.engine.getCSPDirectives(toRequest(details, top))
        if (extra) policies.push(extra)
      }
      if (policies.length) {
        const name = Object.keys(headers).find(key => key.toLowerCase() === 'content-security-policy') ?? 'Content-Security-Policy'
        headers[name] = [...(headers[name] ?? []), ...policies]
      }
      if (main) {
        const tab = this.tabOf(details.webContentsId)
        if (tab) tab.document = { url: details.url, status: details.statusCode, headers: details.responseHeaders ?? {} }
      }
      done({ responseHeaders: headers })
    })

    webRequest.onCompleted(details => {
      if (WEB.test(details.url)) this.record(details, { status: details.statusCode, responseHeaders: details.responseHeaders, cached: details.fromCache, took: Date.now() - (this.log.get(details.id)?.time ?? Date.now()), done: true })
    })
    webRequest.onErrorOccurred(details => {
      if (WEB.test(details.url) && !this.log.get(details.id)?.blocked) this.record(details, { error: details.error, done: true })
    })
  }

  pageStart({ url, top, topUrl }) {
    const shield = this.shielded(topUrl)
    const empty = { shield, scripts: [], styles: '', cosmetics: false }
    if (!shield || !WEB.test(url)) return empty
    const out = filters.engine.getCosmeticsFilters({
      url, hostname: hostOf(url), domain: siteOf(url), getBaseRules: true, getInjectionRules: true, getExtendedRules: false, getRulesFromDOM: false, getRulesFromHostname: true
    })
    return { shield, scripts: out.active === false ? [] : out.scripts, styles: out.active === false ? '' : out.styles, cosmetics: out.active !== false, top }
  }

  pageDom({ url, topUrl, ids, classes, hrefs }) {
    if (!this.shielded(topUrl) || !WEB.test(url)) return ''
    const out = filters.engine.getCosmeticsFilters({
      url, hostname: hostOf(url), domain: siteOf(url), ids, classes, hrefs, getBaseRules: false, getInjectionRules: false, getExtendedRules: false, getRulesFromDOM: true, getRulesFromHostname: false
    })
    return out.active === false ? '' : out.styles
  }
}
