import { WebContentsView } from 'electron'
import { hostOf } from './urls.js'

export const PAGE_PREFS = {
  sandbox: true, contextIsolation: true, nodeIntegration: false, nodeIntegrationInSubFrames: true, webviewTag: false,
  spellcheck: false, safeDialogs: true, navigateOnDragDrop: false, autoplayPolicy: 'document-user-activation-required'
}

const SCREENS = [[1920, 1080], [2560, 1440], [3840, 2160], [7680, 4320]]
let serial = 0

export class Tab {
  constructor(browser, identity) {
    this.browser = browser
    this.identity = identity
    this.id = ++serial
    this.state = 'new'
    this.url = ''
    this.title = ''
    this.icon = ''
    this.loading = false
    this.muted = false
    this.touched = 0
    this.blocked = new Map()
    this.total = 0
  }

  mount(options) {
    const { browser } = this
    this.view = new WebContentsView(options ?? { webPreferences: { ...PAGE_PREFS, session: this.identity.session } })
    const wc = this.wc = this.view.webContents
    this.wcId = wc.id
    this.view.setVisible(false)
    wc.setWebRTCIPHandlingPolicy('disable_non_proxied_udp')
    this.guardWorkers(wc)
    const change = patch => { Object.assign(this, patch); browser.changed() }

    wc.on('did-start-loading', () => change({ loading: true }))
    wc.on('did-stop-loading', () => change({ loading: false }))
    wc.on('page-title-updated', (_, title) => change({ title }))
    wc.on('page-favicon-updated', (_, urls) => this.loadIcon(urls[0]))
    wc.on('did-start-navigation', details => {
      if (!details.isMainFrame || details.isSameDocument) return
      this.blocked.clear()
      this.total = 0
      this.wentTo = details.url
      this.armFrames()
    })
    wc.on('did-redirect-navigation', details => {
      if (!details.isMainFrame) return
      this.wentTo = details.url
      this.armFrames()
    })
    wc.on('did-navigate', (_, url) => {
      if (url.startsWith('chrome-error:')) return
      if (hostOf(url) !== hostOf(this.url)) this.icon = ''
      change({ url, title: wc.getTitle(), state: 'page', error: null })
      browser.visited(this)
      browser.arrange()
    })
    wc.on('did-navigate-in-page', (_, url, main) => main && change({ url }))
    wc.on('did-fail-load', (_, code, name, url, main) => {
      if (!main || code === -3) return
      this.fail(code, name, url)
    })
    wc.on('render-process-gone', (_, details) => {
      if (details.reason !== 'clean-exit') change({ state: 'error', error: { kind: 'crash', code: details.reason, url: this.url } })
      browser.arrange()
    })
    wc.on('will-prevent-unload', event => event.preventDefault())
    wc.on('will-navigate', details => {
      if (!/^(https?|about|blob|data|file):/.test(details.url) || (details.url.startsWith('file:') && !this.url.startsWith('file:'))) details.preventDefault()
    })
    wc.on('input-event', (_, input) => {
      if (['mouseDown', 'rawKeyDown', 'keyDown', 'touchStart', 'gestureTap', 'mouseUp'].includes(input.type)) this.touched = Date.now()
    })
    wc.on('before-input-event', (event, input) => browser.onKey(event, input))
    wc.on('before-mouse-event', (_, mouse) => { if (mouse.type === 'mouseDown' || mouse.type === 'mouseUp') this.touched = Date.now() })
    wc.on('context-menu', (_, params) => browser.contextMenu(this, params))
    wc.on('enter-html-full-screen', () => browser.setImmersive(this))
    wc.on('leave-html-full-screen', () => browser.setImmersive(null))
    wc.on('found-in-page', (_, result) => browser.emit('found', { at: result.activeMatchOrdinal, of: result.matches }))
    wc.on('login', (event, details, auth, done) => {
      event.preventDefault()
      browser.askLogin(this, auth, done)
    })
    wc.on('devtools-closed', () => this.closeTools())
    wc.on('destroyed', () => browser.dropped(this))
    wc.setWindowOpenHandler(details => browser.openFrom(this, details))
    return this.view
  }

  guardWorkers(wc) {
    const bug = wc.debugger
    const follow = { autoAttach: true, waitForDebuggerOnStart: true, flatten: true }
    const send = (method, params, session) => bug.sendCommand(method, params, session).catch(() => {})
    this.armFrames = this.fitScreen = () => {}
    try { bug.attach('1.3') } catch { return }
    const armed = new Map()
    const arm = async session => {
      const code = this.browser.workerCode(this)
      const old = armed.get(session)
      if (old?.code === code) return
      const entry = { code }
      armed.set(session, entry)
      if (code) entry.id = (await send('Page.addScriptToEvaluateOnNewDocument', { source: `if (self !== top && location.href === 'about:blank') ${code}` }, session))?.identifier
      if (old?.id) send('Page.removeScriptToEvaluateOnNewDocument', { identifier: old.id }, session)
    }
    this.armFrames = () => { for (const session of [undefined, ...armed.keys()]) arm(session) }
    send('Page.enable')
    this.fitScreen = (width, height) => {
      const [w, h] = SCREENS.find(([a, b]) => width <= a && height <= b) ?? SCREENS.at(-1)
      if (this.screen === w) return
      this.screen = w
      send('Emulation.setDeviceMetricsOverride', { width: 0, height: 0, deviceScaleFactor: 0, mobile: false, screenWidth: w, screenHeight: h })
    }
    send('Target.setAutoAttach', follow)
    bug.on('message', async (_, method, params) => {
      if (method === 'Target.detachedFromTarget') armed.delete(params.sessionId)
      if (method !== 'Target.attachedToTarget') return
      const { sessionId, targetInfo } = params
      if (/worker/.test(targetInfo.type)) {
        const expression = this.browser.workerCode(this)
        if (expression) await send('Runtime.evaluate', { expression }, sessionId)
      }
      if (targetInfo.type === 'iframe') {
        await send('Page.enable', {}, sessionId)
        await arm(sessionId)
      }
      await send('Target.setAutoAttach', follow, sessionId)
      await send('Runtime.runIfWaitingForDebugger', {}, sessionId)
    })
  }

  async loadIcon(url) {
    if (!url) return
    const page = this.url
    try {
      if (!/^https?:/.test(url)) {
        if (/^data:image\//.test(url) && url.length < 200000) this.icon = url
        return this.browser.changed()
      }
      const res = await this.identity.session.fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(20000) })
      const type = res.headers.get('content-type')?.split(';')[0] ?? ''
      const data = Buffer.from(await res.arrayBuffer())
      if (!res.ok || !/^image\/[\w.+-]+$/.test(type) || data.length > 200000 || hostOf(page) !== hostOf(this.url)) return
      this.icon = `data:${type};base64,${data.toString('base64')}`
      this.browser.changed()
    } catch {}
  }

  async load(url) {
    this.url = url
    this.error = null
    if (hostOf(url).endsWith('.onion') && this.browser.route.mode === 'direct') {
      Object.assign(this, { state: 'error', error: { kind: 'onion', code: 'needs tor', url } })
      this.browser.changed()
      return this.browser.arrange()
    }
    if (!this.browser.route.open) {
      this.pending = url
      this.state = 'waiting'
      this.browser.changed()
      return this.browser.arrange()
    }
    this.pending = null
    if (this.state !== 'page') this.state = 'opening'
    this.loading = true
    this.browser.changed()
    this.browser.arrange()
    await this.identity.ready
    if (this.gone) return
    if (!this.view) this.browser.host(this.mount())
    this.wc.loadURL(url).catch(() => {})
  }

  fail(code, name, url) {
    const plain = this.upgraded && hostOf(this.upgraded) === hostOf(url)
    const certificate = name.startsWith('ERR_CERT')
    const kind = plain && !this.browser.guard.plain.has(hostOf(url)) ? 'nohttps' : certificate ? 'certificate' : 'network'
    this.error = { kind, code: name || String(code), url: kind === 'nohttps' ? this.upgraded : url }
    this.upgraded = null
    this.state = 'error'
    this.loading = false
    this.url = url
    this.title = ''
    this.browser.changed()
    this.browser.arrange()
  }

  pub() {
    const wc = this.wc && !this.wc.isDestroyed() ? this.wc : null
    return {
      id: this.id, identity: this.identity.id, state: this.state, url: this.url, title: this.title, icon: this.icon, loading: this.loading,
      error: this.error, blocked: this.total, muted: this.muted, audible: wc?.isCurrentlyAudible() ?? false,
      back: wc?.navigationHistory.canGoBack() ?? false, forward: wc?.navigationHistory.canGoForward() ?? false
    }
  }

  openTools() {
    if (this.tools) return
    this.tools = new WebContentsView()
    this.tools.setBackgroundColor('#1c1c1c')
    this.tools.webContents.on('before-input-event', (event, input) => this.browser.onKey(event, input))
    this.wc.setDevToolsWebContents(this.tools.webContents)
    this.browser.addView(this.tools)
    this.wc.openDevTools({ mode: 'detach' })
    this.browser.arrange()
  }

  closeTools() {
    if (!this.tools) return
    const { tools, browser } = this
    this.tools = null
    if (!this.wc.isDestroyed()) this.wc.closeDevTools()
    if (!browser.win.isDestroyed()) browser.win.contentView.removeChildView(tools)
    if (!tools.webContents.isDestroyed()) tools.webContents.close()
    browser.arrange()
  }

  close() {
    this.gone = true
    this.closeTools()
    if (this.wc && !this.wc.isDestroyed()) this.wc.close()
  }
}

