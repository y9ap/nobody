import { app, BaseWindow, clipboard, Menu, shell, WebContentsView } from 'electron'
import { createHash, randomBytes } from 'node:crypto'
import { basename, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { BRANDS, CORES, ENGINES, FULL_BRANDS, GPU_RENDERER, GPU_VENDOR, LAYOUT, MEMORY, NAME, PLATFORM_VERSION, REPO, RESOLVERS } from './config.js'
import { filters, updateFilters } from './filters.js'
import { Guard } from './guard.js'
import { Identity } from './identity.js'
import { mask } from '../preload/mask.js'
import * as repeater from './repeater.js'
import { Route } from './route.js'
import { setSetting, settings } from './store.js'
import { PAGE_PREFS, Tab } from './tab.js'
import { hostOf, isThirdParty, resolveInput, siteOf } from './urls.js'

const uiDir = join(import.meta.dirname, '..', 'ui')
const maskSource = `(${mask})`

export class Browser {
  constructor(tor) {
    this.tor = tor
    this.route = new Route(tor)
    this.tabs = []
    this.byContents = new Map()
    this.active = null
    this.closed = []
    this.history = new Map()
    this.downloads = []
    this.asks = []
    this.panel = false
    this.overlay = null
    this.immersive = null
    this.askSerial = 0
    this.trafficQueue = new Map()
    this.guard = new Guard({
      tabOf: id => this.byContents.get(id),
      isOpen: () => this.route.open,
      onTraffic: entry => this.pushTraffic(entry),
      onBlock: (tab, host, reason) => {
        const key = `${host}|${reason}`
        tab.blocked.set(key, (tab.blocked.get(key) ?? 0) + 1)
        tab.total++
        this.changed()
      }
    })
    this.route.configureDns()
    tor.on('change', () => {
      this.changed()
      const ready = tor.state === 'ready'
      if (ready && !this.torReady) this.flushPending()
      this.torReady = ready
    })
    if (this.route.mode === 'tor') tor.start(settings.bridges)
    this.createWindow()
  }

  createWindow() {
    this.win = new BaseWindow({
      width: 1360, height: 860, minWidth: 820, minHeight: 540, backgroundColor: '#000000', title: NAME, show: false,
      icon: join(import.meta.dirname, '..', '..', 'assets', 'icon.png'),
      titleBarStyle: 'hidden', titleBarOverlay: { color: '#000000', symbolColor: '#8d8d88', height: LAYOUT.toolbar }
    })
    const webPreferences = { preload: join(import.meta.dirname, '..', 'preload', 'ui.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false, backgroundThrottling: false }
    this.shell = new WebContentsView({ webPreferences })
    this.over = new WebContentsView({ webPreferences: { ...webPreferences, transparent: true } })
    this.shell.setBackgroundColor('#000000')
    this.over.setBackgroundColor('#00000000')
    this.over.setVisible(false)
    this.win.contentView.addChildView(this.shell)
    this.win.contentView.addChildView(this.over)
    for (const [view, file] of [[this.shell, 'shell.html'], [this.over, 'overlay.html']]) {
      const wc = view.webContents
      wc.on('before-input-event', (event, input) => this.onKey(event, input))
      wc.on('will-navigate', event => event.preventDefault())
      wc.setWindowOpenHandler(() => ({ action: 'deny' }))
      wc.on('did-finish-load', () => this.changed(true))
      wc.loadURL(pathToFileURL(join(uiDir, file)).href)
    }
    this.shell.webContents.once('did-finish-load', () => { this.arrange(); this.win.show() })
    this.win.on('resize', () => this.arrange())
    this.win.on('closed', () => app.quit())
  }

  isUi(wc) {
    return wc === this.shell.webContents || wc === this.over.webContents
  }

  emit(name, data) {
    for (const view of [this.shell, this.over]) if (!view.webContents.isDestroyed()) view.webContents.send('ui:event', name, data)
  }

  changed(now) {
    if (now) return this.emit('state', this.snapshot())
    this.stateTimer ??= setTimeout(() => {
      this.stateTimer = null
      if (!this.win.isDestroyed()) this.emit('state', this.snapshot())
    }, 16)
  }

  snapshot() {
    const tab = this.active
    return {
      tabs: this.tabs.map(t => t.pub()), active: tab?.id ?? null, panel: this.panel, layout: LAYOUT, overlay: this.overlay,
      immersive: !!this.immersive, finding: !!this.finding,
      route: { mode: this.route.mode, open: this.route.open, state: this.tor.state, progress: this.tor.progress, summary: this.tor.summary },
      site: tab?.url ? { host: hostOf(tab.url), site: siteOf(tab.url), shield: this.guard.shielded(tab.url), scripts: !this.guard.scriptless.has(siteOf(tab.url)) } : null,
      settings, engines: label(ENGINES), resolvers: label(RESOLVERS), filters: filters.info,
      downloads: this.downloads.map(({ item, ...rest }) => rest), ask: this.asks[0]?.pub ?? null, version: app.getVersion(), chrome: process.versions.chrome
    }
  }

  pushTraffic(entry) {
    if (!this.panel) return
    this.trafficQueue.set(entry.id, entry)
    this.trafficTimer ??= setTimeout(() => {
      this.trafficTimer = null
      this.emit('traffic', [...this.trafficQueue.values()].map(slim))
      this.trafficQueue.clear()
    }, 120)
  }

  stage() {
    const [width, height] = this.win.getContentSize()
    if (this.immersive) return { x: 0, y: 0, width, height }
    const side = settings.compact ? LAYOUT.rail : LAYOUT.sidebar
    const top = LAYOUT.toolbar + (this.asks.length ? LAYOUT.strip : 0)
    const right = this.panel ? LAYOUT.panel : LAYOUT.gap
    return { x: side, y: top, width: Math.max(80, width - side - right), height: Math.max(80, height - top - LAYOUT.gap) }
  }

  arrange(animate) {
    if (this.win.isDestroyed()) return
    const [width, height] = this.win.getContentSize()
    this.shell.setBounds({ x: 0, y: 0, width, height })
    this.over.setBounds({ x: 0, y: 0, width, height })
    const stage = this.stage()
    for (const tab of this.tabs) {
      if (!tab.view || tab.wc.isDestroyed()) continue
      const visible = tab === this.active && tab.state === 'page'
      const docked = visible && tab.tools && !this.immersive
      if (tab.tools) tab.tools.setVisible(!!docked)
      const page = { ...stage }
      if (docked) {
        const width = Math.round(Math.min(stage.width * 0.6, Math.max(420, stage.width * 0.42)))
        page.width = stage.width - width - LAYOUT.gap
        tab.tools.setBorderRadius(LAYOUT.radius)
        tab.tools.setBounds({ ...stage, x: stage.x + page.width + LAYOUT.gap, width })
      }
      if (visible) {
        tab.fitScreen(page.width, page.height)
        tab.view.setBorderRadius(this.immersive ? 0 : LAYOUT.radius)
        tab.view.setBounds(page, animate ? { animate: { duration: 220, easing: 'ease-out' } } : undefined)
      }
      tab.view.setVisible(visible)
    }
  }

  newIdentity() {
    return new Identity({
      route: this.route, guard: this.guard,
      onPermission: (request, done) => {
        const tab = this.byContents.get(request.contents?.id)
        if (!tab) return done(false)
        const what = request.permission === 'media' ? (request.media.map(m => m === 'video' ? 'camera' : 'microphone').join(' and ') || 'camera or microphone') : request.permission
        this.ask({ kind: 'permission', origin: request.origin, what }, tab, value => done(value === true))
      },
      onDownload: item => this.trackDownload(item)
    })
  }

  adopt(tab, index = this.tabs.length) {
    this.tabs.splice(index, 0, tab)
    if (tab.wcId) this.byContents.set(tab.wcId, tab)
    return tab
  }

  open(url, { from, background, fresh } = {}) {
    const share = from ?? (settings.isolate || fresh ? null : this.tabs[0])
    const tab = new Tab(this, share?.identity ?? this.newIdentity())
    this.adopt(tab, from ? this.tabs.indexOf(from) + 1 : undefined)
    if (!background) this.select(tab)
    if (url) tab.load(url)
    else if (!background) this.focusShell()
    this.changed()
    return tab
  }

  addView(view) {
    this.win.contentView.addChildView(view)
    this.win.contentView.addChildView(this.over)
  }

  host(view) {
    this.addView(view)
    const tab = this.tabs.find(t => t.view === view)
    if (tab) this.byContents.set(tab.wcId, tab)
  }

  openFrom(tab, details) {
    if (!/^(https?|about|blob|data):/.test(details.url)) return { action: 'deny' }
    if (Date.now() - tab.touched > 2500) {
      this.toast(`popup from ${hostOf(tab.url)} blocked`)
      return { action: 'deny' }
    }
    return {
      action: 'allow',
      overrideBrowserWindowOptions: { webPreferences: { ...PAGE_PREFS } },
      createWindow: options => {
        const child = new Tab(this, tab.identity)
        child.mount({ webContents: options.webContents, webPreferences: options.webPreferences })
        child.state = 'opening'
        child.url = details.url
        this.adopt(child, this.tabs.indexOf(tab) + 1)
        this.host(child.view)
        if (!options.webContents) child.wc.loadURL(details.url).catch(() => {})
        if (details.disposition !== 'background-tab') this.select(child)
        this.changed()
        return child.wc
      }
    }
  }

  select(tab) {
    if (!tab) return
    if (this.active !== tab) this.stopFind()
    this.active = tab
    this.arrange()
    if (tab.state === 'page') tab.wc.focus()
    this.changed()
  }

  closeTab(tab) {
    const index = this.tabs.indexOf(tab)
    if (index < 0) return
    this.tabs.splice(index, 1)
    this.byContents.delete(tab.wcId)
    for (const ask of this.asks.filter(a => a.tab === tab)) this.answer(ask.pub.id, null)
    if (this.immersive === tab) this.immersive = null
    if (tab.url && tab.state === 'page') {
      this.closed.push(tab.url)
      if (this.closed.length > 25) this.closed.shift()
    }
    if (tab.view && !this.win.isDestroyed()) this.win.contentView.removeChildView(tab.view)
    tab.close()
    if (!this.tabs.some(t => t.identity === tab.identity)) tab.identity.destroy()
    if (this.active === tab) {
      this.active = null
      if (this.tabs.length) this.select(this.tabs[Math.min(index, this.tabs.length - 1)])
      else this.open()
    }
    this.changed()
  }

  dropped(tab) {
    if (!tab.gone && !this.win.isDestroyed()) this.closeTab(tab)
  }

  flushPending() {
    for (const identity of new Set(this.tabs.map(t => t.identity))) {
      identity.port = null
      identity.ready = this.route.apply(identity)
    }
    for (const tab of this.tabs) if (tab.pending) tab.load(tab.pending)
  }

  visited(tab) {
    if (!/^https?:/.test(tab.url)) return
    this.history.delete(tab.url)
    this.history.set(tab.url, { url: tab.url, title: tab.title })
    if (this.history.size > 500) this.history.delete(this.history.keys().next().value)
  }

  async reincarnate(tabs) {
    const fresh = new Map()
    const old = new Set(tabs.map(t => t.identity))
    for (const tab of tabs) {
      if (!fresh.has(tab.identity)) fresh.set(tab.identity, this.newIdentity())
      const url = tab.pending ?? tab.url
      if (tab.view) {
        tab.closeTools()
        this.byContents.delete(tab.wcId)
        this.win.contentView.removeChildView(tab.view)
        const wc = tab.wc
        tab.view = tab.wc = null
        wc.removeAllListeners('destroyed')
        wc.close()
      }
      Object.assign(tab, { identity: fresh.get(tab.identity), state: 'new', icon: '', total: 0, document: null, pending: null, wcId: null })
      tab.blocked.clear()
      if (url) tab.load(url)
    }
    for (const identity of old) if (!this.tabs.some(t => t.identity === identity)) await identity.destroy()
    this.changed()
  }

  async setRoute(mode) {
    if (!setSetting('route', mode)) return
    this.route.mode = mode
    this.route.configureDns()
    if (mode === 'tor') {
      this.tor.start(settings.bridges)
    } else this.tor.stop()
    await this.reincarnate([...this.tabs])
  }

  async burn() {
    const old = new Set(this.tabs.map(t => t.identity))
    for (const ask of [...this.asks]) this.answer(ask.pub.id, null)
    for (const tab of this.tabs) {
      if (tab.view) this.win.contentView.removeChildView(tab.view)
      tab.close()
    }
    for (const entry of this.downloads) if (entry.state === 'progressing') entry.item.cancel()
    this.tabs = []
    this.active = this.immersive = null
    this.byContents.clear()
    this.history.clear()
    this.closed = []
    this.downloads = []
    this.trafficQueue.clear()
    this.guard.reset()
    this.emit('burned', null)
    await Promise.allSettled([...old].map(identity => identity.destroy()))
    await this.tor.renew()
    this.open()
  }

  ask(pub, tab, done) {
    this.asks.push({ pub: { ...pub, id: ++this.askSerial }, tab, done })
    this.arrange(true)
    this.changed()
  }

  answer(id, value) {
    const index = this.asks.findIndex(a => a.pub.id === id)
    if (index < 0) return
    const [ask] = this.asks.splice(index, 1)
    ask.done(value)
    this.arrange(true)
    this.changed()
  }

  askLogin(tab, auth, done) {
    this.ask({ kind: 'login', origin: `${auth.host}:${auth.port}`, what: auth.isProxy ? 'proxy sign in' : auth.realm || 'sign in' }, tab, value => value ? done(String(value.user), String(value.pass)) : done())
  }

  trackDownload(item) {
    const name = basename(item.getFilename()) || 'download'
    item.setSaveDialogOptions({ defaultPath: join(app.getPath('downloads'), name) })
    const entry = { id: randomBytes(4).toString('hex'), item, name, received: 0, total: item.getTotalBytes(), state: 'progressing' }
    this.downloads.unshift(entry)
    const sync = state => {
      Object.assign(entry, { received: item.getReceivedBytes(), total: item.getTotalBytes(), state, path: item.getSavePath() })
      if (entry.path) entry.name = basename(entry.path)
      this.changed()
    }
    item.on('updated', (_, state) => sync(state))
    item.once('done', (_, state) => {
      sync(state)
      if (state === 'cancelled') this.downloads = this.downloads.filter(d => d !== entry)
      this.changed()
    })
  }

  toast(text) {
    this.emit('toast', text)
  }

  setImmersive(tab) {
    this.immersive = tab
    this.win.setFullScreen(!!tab)
    this.arrange()
    this.changed()
  }

  showOverlay(mode, data) {
    this.overlay = mode
    this.over.setVisible(true)
    this.win.contentView.addChildView(this.over)
    this.over.webContents.focus()
    this.emit('overlay', { mode, data })
    this.changed()
  }

  hideOverlay() {
    this.overlay = null
    this.over.setVisible(false)
    if (this.active?.state === 'page') this.active.wc.focus()
    else this.focusShell()
    this.changed()
  }

  focusShell() {
    if (this.overlay) return
    this.shell.webContents.focus()
    this.emit('focus', null)
  }

  setPanel(open) {
    this.panel = open
    this.arrange(true)
    this.changed()
  }

  stopFind() {
    if (!this.finding) return
    this.finding = null
    if (this.active?.wc && !this.active.wc.isDestroyed()) this.active.wc.stopFindInPage('clearSelection')
  }

  startCode(tab, url, topUrl) {
    if (!this.guard.shielded(topUrl)) return ''
    const seed = createHash('sha256').update(`${tab.identity.seed}|${siteOf(topUrl)}`).digest().readUInt32LE(0)
    return `${maskSource}(${JSON.stringify({
      seed, cores: CORES, memory: MEMORY, brands: BRANDS, fullBrands: FULL_BRANDS, platformVersion: PLATFORM_VERSION,
      gpuVendor: GPU_VENDOR, gpuRenderer: GPU_RENDERER, thirdParty: isThirdParty(url, topUrl)
    })})`
  }

  workerCode(tab) {
    const url = tab.wentTo ?? tab.url
    return this.startCode(tab, url, url)
  }

  onPageStart(event, { url, top }) {
    const tab = this.byContents.get(event.sender.id)
    if (!tab) return null
    const topUrl = top ? url : event.sender.mainFrame.url
    return { ...this.guard.pageStart({ url, top, topUrl }), code: !top && url === 'about:blank' ? '' : this.startCode(tab, url, topUrl) }
  }

  onPageDom(event, data) {
    if (!this.byContents.has(event.sender.id)) return ''
    const strings = list => Array.isArray(list) ? list.filter(v => typeof v === 'string').slice(0, 5000) : []
    return this.guard.pageDom({ url: String(data.url), topUrl: event.sender.mainFrame.url, ids: strings(data.ids), classes: strings(data.classes), hrefs: strings(data.hrefs) })
  }

  allowCertificate(wc, url, certificate) {
    const host = hostOf(url)
    const tab = this.byContents.get(wc.id)
    if (['localhost', '127.0.0.1', '[::1]'].includes(host)) return true
    if (tab) tab.certificate = `${host}|${certificate.fingerprint}`
    return this.guard.certs.has(`${host}|${certificate.fingerprint}`)
  }

  contextMenu(tab, p) {
    const { wc } = tab
    const items = []
    const add = (text, click, enabled = true) => items.push({ label: text, click, enabled })
    const line = () => items.length && items.at(-1).type !== 'separator' && items.push({ type: 'separator' })
    if (/^https?:/.test(p.linkURL)) {
      add('Open link in new tab', () => this.open(p.linkURL, { from: tab, background: true }))
      add('Open link as somebody else', () => this.open(p.linkURL, { fresh: true }))
      add('Copy link', () => clipboard.writeText(p.linkURL))
      line()
    }
    if (p.mediaType === 'image' && p.srcURL) {
      add('Save image', () => wc.downloadURL(p.srcURL))
      add('Copy image', () => wc.copyImageAt(p.x, p.y))
      add('Copy image address', () => clipboard.writeText(p.srcURL))
      line()
    }
    if (p.isEditable) items.push({ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' })
    else if (p.selectionText.trim()) {
      items.push({ role: 'copy' })
      add('Search for selection', () => this.open(ENGINES[settings.engine].url + encodeURIComponent(p.selectionText.trim().slice(0, 500)), { fresh: true }))
      add('Send selection to toolkit', () => { this.setPanel(true); this.emit('kit', p.selectionText) })
    }
    line()
    if (!p.linkURL && !p.isEditable) {
      add('Back', () => wc.navigationHistory.goBack(), wc.navigationHistory.canGoBack())
      add('Reload', () => wc.reload())
      add('View source', () => this.open(`view-source:${tab.url}`, { from: tab }))
    }
    add('Inspect element', () => { tab.openTools(); wc.inspectElement(p.x, p.y) })
    Menu.buildFromTemplate(items).popup({ window: this.win })
  }

  onKey(event, input) {
    if (input.type !== 'keyDown') return
    const mods = `${input.control ? 'c' : ''}${input.shift ? 's' : ''}${input.alt ? 'a' : ''}`
    const action = KEYS[`${mods}+${input.key.toLowerCase()}`] ?? (mods === 'c' && /^[1-9]$/.test(input.key) ? ['jump', Number(input.key)] : null)
    if (!action) return
    if (input.key === 'Escape' && (this.overlay || !this.active?.loading)) return
    event.preventDefault()
    this.run(...action).catch(() => {})
  }

  async asService(work) {  if (!this.route.open) throw new Error('route is not connected yet')
    const identity = this.newIdentity()
    await identity.ready
    try {
      const result = await work(identity)
      this.changed()
      return result
    } finally {
      identity.destroy()
    }
  }

  async run(name, data) {
    if (!Object.hasOwn(COMMANDS, name)) throw new Error('unknown command')
    return COMMANDS[name](this, data)
  }
}

const label = table => Object.fromEntries(Object.entries(table).map(([key, value]) => [key, value.label]))
const slim = ({ requestHeaders, responseHeaders, ...rest }) => rest

const KEYS = {
  'c+t': ['newTab'], 'c+w': ['closeTab'], 'cs+t': ['reopen'], 'c+tab': ['step', 1], 'cs+tab': ['step', -1],
  'c+l': ['palette', 'address'], 'c+k': ['palette', 'command'], '+f6': ['palette', 'address'], 'a+d': ['palette', 'address'],
  'c+r': ['reload'], '+f5': ['reload'], 'cs+r': ['reload', true], 'c+f': ['find'], '+f3': ['find'], 'c+b': ['toggleSidebar'], 'c+d': ['bookmark'],
  'c+j': ['togglePanel'], '+f12': ['devtools'], 'cs+i': ['devtools'], 'c+u': ['source'], 'cs+x': ['burnStart'], 'cs+delete': ['burnStart'],
  'a+s': ['toggleShield'], 'a+arrowleft': ['back'], 'a+arrowright': ['forward'], 'c+=': ['zoom', 1], 'cs++': ['zoom', 1], 'c+-': ['zoom', -1], 'c+0': ['zoom', 0],
  '+f11': ['fullscreen'], 'c+p': ['print'], '+escape': ['stop'], 'c+,': ['overlay', { mode: 'settings' }], 'cs+u': ['swapIdentity']
}

const live = browser => browser.active?.wc && !browser.active.wc.isDestroyed() ? browser.active.wc : null
const findTab = (browser, id) => browser.tabs.find(t => t.id === id)

const COMMANDS = {
  state: b => b.snapshot(),
  newTab: b => { b.open() },
  closeTab: (b, id) => b.closeTab(id ? findTab(b, id) : b.active),
  selectTab: (b, id) => b.select(findTab(b, id)),
  moveTab(b, { id, to }) {
    const from = b.tabs.findIndex(t => t.id === id)
    if (from < 0 || !Number.isInteger(to)) return
    const [tab] = b.tabs.splice(from, 1)
    b.tabs.splice(Math.max(0, Math.min(to, b.tabs.length)), 0, tab)
    b.changed()
  },
  jump: (b, n) => b.select(n === 9 ? b.tabs.at(-1) : b.tabs[n - 1]),
  step: (b, by) => b.select(b.tabs[(b.tabs.indexOf(b.active) + by + b.tabs.length) % b.tabs.length]),
  reopen(b) {
    const url = b.closed.pop()
    if (url) b.open(url)
  },
  go(b, { text, fresh }) {
    const url = resolveInput(String(text), ENGINES[settings.engine].url)
    if (!url) return
    if (fresh || !b.active) b.open(url)
    else b.active.load(url)
  },
  back: b => live(b)?.navigationHistory.goBack(),
  forward: b => live(b)?.navigationHistory.goForward(),
  reload(b, hard) {
    const tab = b.active
    if (!tab?.url) return
    if (tab.state !== 'page') return tab.load(tab.error?.url ?? tab.url)
    if (hard) tab.wc.reloadIgnoringCache()
    else tab.wc.reload()
  },
  stop: b => live(b)?.stop(),
  mute(b, id) {
    const tab = findTab(b, id)
    if (!tab?.wc) return
    tab.muted = !tab.muted
    tab.wc.setAudioMuted(tab.muted)
    b.changed()
  },
  zoom(b, by) {
    const wc = live(b)
    if (wc) wc.setZoomLevel(by ? Math.max(-4, Math.min(6, wc.getZoomLevel() + by * 0.5)) : 0)
  },
  print: b => live(b)?.print(),
  fullscreen: b => b.win.setFullScreen(!b.win.isFullScreen()),
  source: b => { if (/^https?:/.test(b.active?.url)) b.open(`view-source:${b.active.url}`, { from: b.active }) },
  devtools(b) {
    const wc = live(b)
    if (!wc) return
    if (b.active.tools) b.active.closeTools()
    else b.active.openTools()
  },
  find(b) {
    if (b.active?.state !== 'page') return
    b.finding = b.active
    b.changed()
    b.shell.webContents.focus()
    b.emit('findFocus', null)
  },
  findText(b, { text, back, next }) {
    if (!b.finding || !live(b)) return
    if (text) live(b).findInPage(String(text), { forward: !back, findNext: !next })
    else live(b).stopFindInPage('clearSelection')
  },
  findClose(b) {
    b.stopFind()
    live(b)?.focus()
    b.changed()
  },
  toggleSidebar(b) {
    setSetting('compact', !settings.compact)
    b.arrange(true)
    b.changed()
  },
  togglePanel: b => b.setPanel(!b.panel),
  palette: (b, mode) => b.showOverlay('palette', { mode, text: mode === 'address' ? b.active?.url ?? '' : '' }),
  overlay: (b, { mode, data }) => { if (['shield', 'route', 'settings'].includes(mode)) b.showOverlay(mode, data) },
  hideOverlay: b => b.hideOverlay(),
  bookmark(b) {
    const { url, title, state } = b.active ?? {}
    if (state !== 'page' || !/^https?:/.test(url)) return
    const has = settings.bookmarks.some(m => m.url === url)
    setSetting('bookmarks', has ? settings.bookmarks.filter(m => m.url !== url) : [...settings.bookmarks, { url, title: title || hostOf(url) }])
    b.toast(has ? 'bookmark removed' : 'bookmarked')
    b.changed()
  },
  removeBookmark(b, url) {
    setSetting('bookmarks', settings.bookmarks.filter(m => m.url !== url))
    b.changed()
  },
  history: b => [...b.history.values()].reverse(),
  shieldReport: b => [...(b.active?.blocked ?? [])].map(([key, count]) => ({ host: key.split('|')[0], reason: key.split('|')[1], count })).sort((x, y) => y.count - x.count),
  toggleShield(b) {
    const site = siteOf(b.active?.url ?? '')
    if (!site) return
    const { unshielded } = b.guard
    if (!unshielded.delete(site)) unshielded.add(site)
    b.toast(unshielded.has(site) ? `shields down on ${site}` : `shields up on ${site}`)
    COMMANDS.reload(b)
    b.changed()
  },
  toggleScripts(b) {
    const site = siteOf(b.active?.url ?? '')
    if (!site) return
    if (!b.guard.scriptless.delete(site)) b.guard.scriptless.add(site)
    COMMANDS.reload(b)
    b.changed()
  },
  proceed(b) {
    const tab = b.active
    if (!tab?.error) return
    if (tab.error.kind === 'nohttps') b.guard.plain.add(hostOf(tab.error.url))
    if (tab.error.kind === 'certificate' && tab.certificate) b.guard.certs.add(tab.certificate)
    tab.load(tab.error.url)
  },
  swapIdentity(b) {
    if (!b.active) return
    b.toast('this tab is somebody else now')
    return b.reincarnate([b.active])
  },
  setRoute: (b, mode) => b.setRoute(mode),
  async setSetting(b, { key, value }) {
    if (['route', 'bookmarks'].includes(key) || !setSetting(key, value)) return false
    if (key === 'resolver') b.route.configureDns()
    if (key === 'proxy' && b.route.mode === 'proxy') await b.setRoute('proxy')
    if (key === 'bridges' && b.route.mode === 'tor') {
      b.tor.stop()
      await b.setRoute('tor')
    }
    b.changed()
    return true
  },
  retryTor(b) {
    b.tor.stop()
    return b.setRoute('tor')
  },
  circuit: b => b.route.mode === 'tor' && b.active?.url ? b.tor.circuit(hostOf(b.active.url)) : null,
  burnStart: b => b.showOverlay('burn'),
  burn: b => b.burn(),
  answer: (b, { id, value }) => b.answer(id, value),
  showDownload(b, id) {
    const entry = b.downloads.find(d => d.id === id)
    if (entry?.state === 'completed') shell.showItemInFolder(entry.path)
  },
  cancelDownload(b, id) {
    const entry = b.downloads.find(d => d.id === id)
    if (entry?.state === 'progressing') entry.item.cancel()
    b.downloads = b.downloads.filter(d => d.id !== id)
    b.changed()
  },
  traffic: b => [...b.guard.log.values()].map(slim),
  trafficEntry: (b, id) => b.guard.log.get(id) ?? null,
  clearTraffic: b => b.guard.log.clear(),
  repeat(b, request) {
    if (!b.route.open) throw new Error('route is not connected yet')
    return b.active.identity.ready.then(() => repeater.send(b.active.identity, b.guard, request))
  },
  async site(b) {
    const tab = b.active
    if (!/^https?:/.test(tab?.url ?? '')) return null
    const cookies = await tab.identity.session.cookies.get({ url: tab.url })
    return { document: tab.document ?? null, cookies, url: tab.url }
  },
  async setCookie(b, { cookie, value }) {
    const { url, identity } = b.active
    const { name, path, httpOnly, secure, expirationDate, sameSite, hostOnly, domain } = cookie
    await identity.session.cookies.set({ url, name, value: String(value), path, httpOnly, secure, expirationDate, sameSite, ...(hostOnly ? {} : { domain }) })
  },
  async removeCookie(b, cookie) {
    const host = cookie.domain.replace(/^\./, '')
    await b.active.identity.session.cookies.remove(`${cookie.secure ? 'https' : 'http'}://${host}${cookie.path}`, cookie.name)
  },
  copy: (_, text) => clipboard.writeText(String(text)),
  async updateFilters(b) {
    return b.asService(async identity => updateFilters(async url => {
      const res = await identity.session.fetch(url)
      if (!res.ok) throw new Error(`${hostOf(url)} answered ${res.status}`)
      return res.text()
    }))
  },
  async checkUpdate(b) {
    return b.asService(async identity => {
      const res = await identity.session.fetch(`https://api.github.com/repos/${REPO}/releases/latest`)
      if (res.status === 404) return { none: true }
      if (!res.ok) throw new Error(`github answered ${res.status}`)
      const { tag_name: tag } = await res.json()
      const latest = String(tag).replace(/^v/, '')
      return { latest, newer: latest.localeCompare(app.getVersion(), undefined, { numeric: true }) > 0, url: `https://github.com/${REPO}/releases/latest` }
    })
  }
}
