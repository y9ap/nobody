import { bytes, h, icon, mark, plainError, run } from './dom.js'
import { burned, mountPanels, onTraffic, opened, useKit } from './panels.js'

const $ = id => document.getElementById(id)
const root = document.documentElement
let state = null
let stageKey = ''

$('brand').append(mark(20), h('span', {}, 'nobody'))
$('new').append(icon('plus'), h('span', {}, 'New tab'))
$('new').onclick = () => run('newTab')
mountPanels($('panel'))

const tool = (name, title, action, props = {}) => h('button', { class: 'tool', title, 'aria-label': title, onclick: action, ...props }, icon(name))
const back = tool('back', 'Back (Alt+Left)', () => run('back'))
const forward = tool('forward', 'Forward (Alt+Right)', () => run('forward'))
const reload = tool('reload', 'Reload (Ctrl+R)', () => run(current()?.loading ? 'stop' : 'reload'))
$('nav').append(back, forward, reload)

const overlayAt = mode => event => run('overlay', { mode, data: { right: innerWidth - event.currentTarget.getBoundingClientRect().right } })
const shield = tool('shield', 'Shields', overlayAt('shield'))
const count = h('span', { class: 'mono' })
shield.append(count)
const route = tool('route', 'Route', overlayAt('route'))
const routeText = h('span', {})
route.append(routeText)
const tools = tool('tool', 'Tools (Ctrl+J)', () => run('togglePanel'))
$('actions').append(shield, route, tools, tool('flame', 'Burn everything (Ctrl+Shift+X)', () => run('burnStart'), { id: 'burn' }))

const url = h('button', { class: 'url', onclick: () => run('palette', 'address') })
const star = h('button', { class: 'star', title: 'Bookmark (Ctrl+D)', 'aria-label': 'Bookmark', onclick: () => run('bookmark') }, icon('star'))
$('address').append(url, star, h('div', { id: 'load' }))

const findInput = h('input', { placeholder: 'Find in page', spellcheck: false, 'aria-label': 'Find in page' })
const findCount = h('span', { class: 'mono' })
const search = (extra = {}) => run('findText', { text: findInput.value, ...extra })
findInput.oninput = () => { findCount.textContent = ''; search() }
findInput.onkeydown = event => {
  if (event.key === 'Enter') { event.preventDefault(); search({ next: true, back: event.shiftKey }) }
  if (event.key === 'Escape') run('findClose')
}
$('find').append(findInput, findCount, tool('close', 'Close', () => run('findClose'), { type: 'button' }))

$('foot').append(h('button', { class: 'tool', style: 'margin-left: -9px', title: 'Settings (Ctrl+,)', 'aria-label': 'Settings', onclick: () => run('overlay', { mode: 'settings' }) }, icon('gear')), h('span', { id: 'population' }))

const current = () => state?.tabs.find(tab => tab.id === state.active)
const titleOf = tab => tab.title || (tab.state === 'new' ? 'New tab' : hostOf(tab.url) || tab.url)
const hostOf = address => { try { return new URL(address).host } catch { return '' } }

const rows = new Map()
function drawTabs() {
  const alive = new Set(state.tabs.map(tab => tab.id))
  for (const [id, row] of rows) {
    if (alive.has(id)) continue
    rows.delete(id)
    row.el.classList.add('leaving')
    setTimeout(() => row.el.remove(), 200)
  }
  let previous = null
  for (const tab of state.tabs) {
    let row = rows.get(tab.id)
    if (!row) {
      row = { pic: h('span', { class: 'pic' }), title: h('span', { class: 'title' }), who: h('span', { class: 'who mono' }) }
      row.noise = h('span', { class: 'noise', role: 'button', hidden: true, onclick: event => { event.stopPropagation(); run('mute', tab.id) } })
      row.el = h('div', {
        class: 'row tab', role: 'button', tabIndex: 0, draggable: true, onclick: () => run('selectTab', tab.id),
        onkeydown: event => event.key === 'Enter' && run('selectTab', tab.id),
        onauxclick: event => event.button === 1 && run('closeTab', tab.id),
        ondragstart: event => { event.dataTransfer.setData('text/plain', String(tab.id)); event.dataTransfer.effectAllowed = 'move' },
        ondragover: event => event.preventDefault(),
        ondrop: event => { event.preventDefault(); run('moveTab', { id: Number(event.dataTransfer.getData('text/plain')), to: state.tabs.findIndex(t => t.id === tab.id) }) }
      }, row.pic, row.title, row.noise, row.who, h('button', { class: 'shut', title: 'Close tab (Ctrl+W)', 'aria-label': 'Close tab', onclick: event => { event.stopPropagation(); run('closeTab', tab.id) } }, icon('close')))
      rows.set(tab.id, row)
    }
    const pic = tab.loading ? 'spin' : tab.icon || (tab.state === 'new' ? 'mask' : 'globe')
    if (row.shown !== pic) {
      row.shown = pic
      row.pic.replaceChildren(tab.loading ? h('i', { class: 'spin' }) : tab.icon ? h('img', { src: tab.icon, alt: '' }) : icon(pic))
    }
    row.title.textContent = titleOf(tab)
    row.who.textContent = tab.identity
    row.who.title = 'Tabs with the same id share cookies. Different ids cannot see each other.'
    row.el.title = titleOf(tab)
    const noise = tab.muted ? 'mute' : tab.audible ? 'sound' : ''
    if (row.heard !== noise) {
      row.heard = noise
      row.noise.hidden = !noise
      row.noise.replaceChildren(...(noise ? [icon(noise)] : []))
    }
    row.el.classList.toggle('on', tab.id === state.active)
    const spot = previous ? previous.nextElementSibling : $('tabs').firstElementChild
    if (spot !== row.el && !(spot?.classList.contains('leaving') && spot.nextElementSibling === row.el)) previous ? previous.after(row.el) : $('tabs').prepend(row.el)
    previous = row.el
  }
  const people = new Set(state.tabs.map(tab => tab.identity)).size
  $('population').textContent = `${people} ${people === 1 ? 'identity' : 'identities'} open`
}

function drawBar() {
  const tab = current()
  back.disabled = !tab?.back
  forward.disabled = !tab?.forward
  reload.disabled = !tab?.url
  const turning = tab?.loading ? 'stop' : 'reload'
  if (reload.dataset.icon !== turning) { reload.dataset.icon = turning; reload.replaceChildren(icon(turning)) }
  $('address').classList.toggle('loading', !!tab?.loading)
  const key = `${tab?.url}|${state.route.mode}`
  if (url.dataset.key !== key) {
    url.dataset.key = key
    url.replaceChildren(...addressParts(tab?.url))
  }
  const web = tab?.state === 'page' && /^https?:/.test(tab.url)
  star.hidden = !web
  star.classList.toggle('on', state.settings.bookmarks.some(mark => mark.url === tab?.url))
  count.textContent = tab?.blocked ? String(tab.blocked) : ''
  shield.disabled = !web
  shield.classList.toggle('exposed', web && !state.site?.shield)
  const { mode, open, progress, state: tor } = state.route
  routeText.textContent = mode === 'tor' ? open ? 'Tor' : tor === 'error' ? 'Tor failed' : `Tor ${progress}%` : mode === 'proxy' ? 'Proxy' : 'Exposed'
  route.classList.toggle('exposed', mode === 'direct' || tor === 'error')
  route.title = mode === 'direct' ? 'Sites see your real address' : 'Route'
  tools.classList.toggle('on', state.panel)
  $('find').hidden = !state.finding
  $('address').hidden = state.finding
}

function addressParts(address) {
  if (!address) return ['Search or type an address']
  try {
    const parsed = new URL(address)
    if (!/^https?:$/.test(parsed.protocol)) return [address]
    const plain = parsed.protocol === 'http:' && !/(\.onion|^localhost|\.localhost|^127\.0\.0\.1|^\[::1\])$/.test(parsed.hostname)
    return [plain ? h('span', { class: 'warn' }, 'not encrypted  ') : null, h('b', {}, parsed.host), parsed.pathname === '/' && !parsed.search ? '' : parsed.pathname + parsed.search].filter(Boolean)
  } catch { return [address] }
}

let asked = 0
function drawStrip() {
  const { ask } = state
  $('strip').classList.toggle('on', !!ask)
  root.style.setProperty('--ask', `${ask ? state.layout.strip : 0}px`)
  if (!ask || ask.id === asked) return
  asked = ask.id
  const reply = value => run('answer', { id: ask.id, value })
  if (ask.kind === 'permission') {
    $('strip').replaceChildren(h('p', {}, `${hostOf(ask.origin)} wants your ${ask.what}`), h('button', { class: 'btn', onclick: () => reply(true) }, 'Allow'), h('button', { class: 'btn main', onclick: () => reply(false) }, 'Refuse'))
    return
  }
  const user = h('input', { class: 'field', placeholder: 'User', spellcheck: false })
  const pass = h('input', { class: 'field', placeholder: 'Password', type: 'password', onkeydown: event => event.key === 'Enter' && reply({ user: user.value, pass: pass.value }) })
  $('strip').replaceChildren(h('p', {}, `${ask.origin}: ${ask.what}`), user, pass, h('button', { class: 'btn main', onclick: () => reply({ user: user.value, pass: pass.value }) }, 'Sign in'), h('button', { class: 'btn', onclick: () => reply(null) }, 'Cancel'))
}

function drawDownloads() {
  $('downloads').replaceChildren(...state.downloads.slice(0, 4).map(item => {
    const done = item.state === 'completed'
    const row = h('div', { class: 'dl', title: item.name, onclick: () => done && run('showDownload', item.id) }, icon('down'),
      h('div', {}, h('p', {}, item.name), h('small', {}, done ? bytes(item.received) : item.state === 'progressing' ? `${bytes(item.received)}${item.total ? ` of ${bytes(item.total)}` : ''}` : 'interrupted'),
        done ? null : h('i', { style: `transform: scaleX(${item.total ? item.received / item.total : 0.1})` })),
      h('button', { class: 'tool', 'aria-label': done ? 'Dismiss' : 'Cancel', onclick: event => { event.stopPropagation(); run('cancelDownload', item.id) } }, icon('close')))
    return row
  }))
}

function sinceLast(items) {
  const key = JSON.stringify(items)
  if (key === sinceLast.key) return false
  sinceLast.key = key
  return true
}

function cover() {
  const { mode } = state.route
  const resolver = state.resolvers[state.settings.resolver]
  const lines = [
    ['Name', 'xxxxxxxxxxx', 'nobody'],
    ['Address', mode === 'direct' ? null : 'xxx.xxx.xx.xxx', mode === 'tor' ? 'a tor exit, not yours' : mode === 'proxy' ? 'your proxy' : 'your real ip address'],
    ['Lookups', 'xxxxxxxx', mode === 'tor' ? 'resolved inside tor' : mode === 'proxy' ? 'resolved by your proxy' : `${resolver.toLowerCase()}, over https`],
    ['Clock', 'xxxxxxxxxxxxxxx', 'utc'],
    ['Hardware', 'xxxxxxxxxxxxx', '8 cores, intel uhd 630'],
    ['History', 'xxxxxxxxxxxxxxxxx', 'forgotten on close']
  ]
  return h('table', { class: 'cover mono' },
    h('tr', {}, h('th', {}), h('th', {}, 'You'), h('th', {}, 'What sites get')),
    ...lines.map(([name, real, fake], i) => h('tr', {}, h('td', {}, name), h('td', {}, real ? h('span', { class: 'redact', style: `--d: ${0.25 + i * 0.07}s`, 'aria-label': 'hidden' }, real) : h('span', { class: 'exposed' }, 'visible')), h('td', { class: real ? '' : 'exposed' }, fake))))
}

function home() {
  const input = h('input', { id: 'home-input', placeholder: 'Search or type an address', spellcheck: false, autocomplete: 'off', 'aria-label': 'Search or type an address', onkeydown: event => event.key === 'Enter' && run('go', { text: input.value }) })
  return h('div', { class: 'home' },
    h('h1', {}, mark(), 'nobody'),
    h('label', { class: 'ask' }, icon('search'), input),
    cover(),
    state.settings.bookmarks.length ? h('div', { class: 'marks' }, ...state.settings.bookmarks.slice(0, 12).map(item => h('button', { class: 'btn', title: `${item.url}\nRight click to remove`, onclick: () => run('go', { text: item.url }), oncontextmenu: () => run('removeBookmark', item.url) }, h('span', {}, item.title)))) : null)
}

const TROUBLE = {
  ERR_NAME_NOT_RESOLVED: ['No such address', 'Nothing answers to that name. Check the spelling.'],
  ERR_CONNECTION_REFUSED: ['Connection refused', 'The machine is there but nothing is listening on that port.'],
  ERR_CONNECTION_TIMED_OUT: ['No answer', 'The server took too long to reply.'],
  ERR_TIMED_OUT: ['No answer', 'The server took too long to reply.'],
  ERR_SOCKS_CONNECTION_FAILED: ['Tor could not reach it', 'The site is down, does not exist, or refuses connections from tor. A new identity picks another exit.'],
  ERR_SOCKS_CONNECTION_HOST_UNREACHABLE: ['Tor could not reach it', 'The site is down, does not exist, or refuses connections from tor. A new identity picks another exit.'],
  ERR_PROXY_CONNECTION_FAILED: ['Your proxy is not answering', 'Start it, or pick another route.'],
  ERR_INTERNET_DISCONNECTED: ['You are offline', 'Reconnect and try again.'],
  ERR_BLOCKED_BY_CLIENT: ['Blocked', 'The shields stopped this page from loading.']
}

function errorNote(error) {
  const act = (text, click, main) => h('button', { class: `btn ${main ? 'main' : ''}`, onclick: click }, text)
  const again = main => act('Try again', () => run('reload'), main)
  const host = hostOf(error.url)
  const swap = state.route.mode === 'tor' ? act('New identity', () => run('swapIdentity')) : null
  const make = (title, text, ...acts) => h('div', { class: 'note' }, h('h2', {}, title), h('p', {}, text), h('span', { class: 'mono' }, `${error.code}\n${error.url}`), h('div', { class: 'acts' }, ...acts.filter(Boolean)))
  if (error.kind === 'nohttps') return make(`${host} did not answer over https`, 'Continuing over http lets anyone between you and the site read and change the page, including the tor exit.', again(true), swap, act('Continue over http', () => run('proceed')))
  if (error.kind === 'certificate') return make(`${host} has a certificate that can't be trusted`, 'Someone may be sitting in the middle, or the certificate is self-signed or expired.', again(true), swap, act('Trust it until I quit', () => run('proceed')))
  if (error.kind === 'onion') return make('That address only exists inside tor', 'Switch the route to tor to open onion sites.', act('Switch to tor', () => run('setRoute', 'tor'), true))
  if (error.kind === 'crash') return make('This page crashed', 'Reloading usually fixes it.', again(true))
  const [title, text] = TROUBLE[error.code] ?? ["This page didn't load", 'The connection failed before the page arrived.']
  return make(title, text, again(true), swap)
}

function waiting() {
  const { state: tor, progress, summary } = state.route
  if (tor === 'error') return h('div', { class: 'note' }, h('h2', {}, "Tor didn't start"), h('p', {}, 'Nothing was sent. If your network blocks tor, add a bridge in settings.'), h('span', { class: 'mono' }, summary), h('div', { class: 'acts' }, h('button', { class: 'btn main', onclick: () => run('retryTor') }, 'Try again'), h('button', { class: 'btn', onclick: () => run('overlay', { mode: 'settings' }) }, 'Open settings')))
  const cells = 24
  return h('div', { class: 'note' }, h('h2', {}, 'Building a circuit'), h('p', {}, 'The page opens as soon as tor is ready. Until then nothing leaves this machine.'), h('div', { class: 'meter' }, ...Array.from({ length: cells }, (_, i) => h('i', { class: i < progress / 100 * cells ? 'on' : '' }))), h('span', { class: 'mono' }, `${progress}%  ${summary}`))
}

function drawStage() {
  const tab = current()
  const kind = tab?.state ?? 'new'
  const bookmarks = state.settings.bookmarks.map(item => item.url).join()
  const key = kind === 'new' ? `new|${tab?.id}|${state.route.mode}|${state.settings.resolver}|${bookmarks}` : kind === 'waiting' ? `waiting|${state.route.progress}|${state.route.summary}` : kind === 'error' ? `error|${JSON.stringify(tab.error)}` : kind
  if (key === stageKey) return
  const typed = $('home-input')?.value
  stageKey = key
  $('stage').replaceChildren(...(kind === 'new' ? [home()] : kind === 'waiting' ? [waiting()] : kind === 'error' ? [errorNote(tab.error)] : []))
  if (kind === 'new') {
    if (typed) $('home-input').value = typed
    if (!state.overlay) $('home-input').focus()
  }
}

function apply(next) {
  const wasOpen = state?.panel
  state = next
  const { layout } = state
  document.body.classList.toggle('compact', state.settings.compact)
  document.body.classList.toggle('tools', state.panel)
  root.style.setProperty('--side', `${state.settings.compact ? layout.rail : layout.sidebar}px`)
  root.style.setProperty('--top', `${layout.toolbar}px`)
  root.style.setProperty('--right', `${state.panel ? layout.panel : layout.gap}px`)
  drawTabs()
  drawBar()
  drawStrip()
  if (sinceLast(state.downloads)) drawDownloads()
  drawStage()
  if (state.panel && !wasOpen) opened()
}

const EVENTS = {
  state: apply,
  traffic: onTraffic,
  burned,
  kit: useKit,
  focus: () => $('home-input')?.focus(),
  findFocus: () => { $('find').hidden = false; findInput.focus(); findInput.select() },
  found: ({ at, of }) => { findCount.textContent = of ? `${at}/${of}` : 'none' },
  toast(text) {
    const el = h('div', { class: 'toast', onanimationend: () => el.remove() }, text)
    $('toasts').append(el)
  }
}
window.nobody.on((name, data) => EVENTS[name]?.(data))
window.addEventListener('unhandledrejection', event => EVENTS.toast(plainError(event.reason)))
run('state').then(apply)
