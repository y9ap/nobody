import { app, ipcMain, Menu, nativeTheme, session } from 'electron'
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { Browser } from './browser.js'
import { NAME, USER_AGENT } from './config.js'
import { loadFilters } from './filters.js'
import { loadSettings } from './store.js'
import { Tor } from './tor.js'

process.env.TZ = 'UTC'
app.setName(NAME)
app.userAgentFallback = USER_AGENT
app.setPath('userData', join(app.getPath('appData'), NAME))
const scratch = join(app.getPath('userData'), 'session')
app.setPath('sessionData', scratch)

const switches = {
  lang: 'en-US',
  'disable-quic': '',
  'no-pings': '',
  'disable-background-networking': '',
  'disable-component-update': '',
  'disable-domain-reliability': '',
  'disable-gpu-shader-disk-cache': '',
  'webrtc-ip-handling-policy': 'disable_non_proxied_udp',
  'disable-features': 'BrowsingTopics,InterestFeedContentSuggestions,PrivateAggregationApi,Fledge,SharedStorageAPI,AttributionReportingCrossAppWeb,NetworkTimeServiceQuerying'
}
for (const [name, value] of Object.entries(switches)) app.commandLine.appendSwitch(name, value)

if (!app.requestSingleInstanceLock()) app.quit()
else {
  try { rmSync(scratch, { recursive: true, force: true }) } catch {}
  start()
}

function linkIn(argv) {
  return argv.slice(1).find(arg => /^https?:\/\//i.test(arg))
}

async function start() {
  nativeTheme.themeSource = 'dark'
  Menu.setApplicationMenu(null)
  await app.whenReady()
  loadSettings()
  loadFilters()

  await session.defaultSession.setProxy({ mode: 'fixed_servers', proxyRules: 'socks5://127.0.0.1:1', proxyBypassRules: '<-loopback>' })
  session.defaultSession.webRequest.onBeforeRequest((details, done) => done({ cancel: !/^(file|data|blob|devtools|chrome-devtools):/.test(details.url) }))
  session.defaultSession.setPermissionRequestHandler((_, permission, done) => done(false))

  const vendor = app.isPackaged ? join(process.resourcesPath, 'tor') : join(import.meta.dirname, '..', '..', 'vendor', 'tor')
  const tor = new Tor(vendor, join(app.getPath('userData'), 'tor'))
  const browser = new Browser(tor)

  ipcMain.handle('ui:run', (event, name, data) => {
    if (!browser.isUi(event.sender) || event.senderFrame !== event.sender.mainFrame) throw new Error('refused')
    return browser.run(name, data)
  })
  ipcMain.on('page:start', (event, data) => {
    try { event.returnValue = browser.onPageStart(event, data) } catch { event.returnValue = null }
  })
  ipcMain.handle('page:dom', (event, data) => browser.onPageDom(event, data))

  app.on('certificate-error', (event, wc, url, _, certificate, done) => {
    event.preventDefault()
    done(browser.allowCertificate(wc, url, certificate))
  })
  app.on('second-instance', (_, argv) => {
    if (browser.win.isMinimized()) browser.win.restore()
    browser.win.focus()
    const url = linkIn(argv)
    if (url) browser.open(url)
  })
  app.on('will-quit', () => tor.stop())

  browser.open(linkIn(process.argv))
  globalThis.nobodyBrowser = app.isPackaged ? undefined : browser
}
