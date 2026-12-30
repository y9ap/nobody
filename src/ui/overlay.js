import { h, icon, mark, plainError, run } from './dom.js'

const root = document.getElementById('root')
const { body } = document
let state = null
let mode = null
let redraw = null
let leaving = 0

const sleep = ms => new Promise(done => setTimeout(done, ms))

async function close(then) {
  if (!mode || mode === 'burn') return
  mode = null
  redraw = null
  const mine = ++leaving
  body.className = 'closing'
  await sleep(130)
  if (mine !== leaving) return
  root.replaceChildren()
  await run('hideOverlay')
  if (then) await then()
}

document.getElementById('veil').onpointerdown = () => close()
addEventListener('keydown', event => event.key === 'Escape' && close())

const COMMANDS = [
  ['plus', 'New tab', 'Ctrl T', 'newTab'], ['close', 'Close tab', 'Ctrl W', 'closeTab'], ['reload', 'Reopen closed tab', 'Ctrl Shift T', 'reopen'],
  ['mask', 'New identity for this tab', 'Ctrl Shift U', 'swapIdentity'], ['flame', 'Burn everything', 'Ctrl Shift X', 'burnStart'],
  ['tool', 'Show or hide tools', 'Ctrl J', 'togglePanel'], ['tool', 'Developer tools', 'F12', 'devtools'], ['tool', 'View source', 'Ctrl U', 'source'],
  ['shield', 'Shields up or down on this site', 'Alt S', 'toggleShield'], ['shield', 'Scripts on or off for this site', '', 'toggleScripts'],
  ['route', 'Route through tor', '', 'setRoute', 'tor'], ['route', 'Route through my proxy', '', 'setRoute', 'proxy'], ['route', 'Go direct, exposed', '', 'setRoute', 'direct'],
  ['search', 'Find in page', 'Ctrl F', 'find'], ['star', 'Bookmark this page', 'Ctrl D', 'bookmark'], ['gear', 'Show or hide sidebar', 'Ctrl B', 'toggleSidebar'], ['gear', 'Settings', 'Ctrl ,', 'overlay', { mode: 'settings' }]
]

async function palette({ mode: kind, text }) {
  const history = await run('history')
  const input = h('input', { value: text, placeholder: kind === 'command' ? 'What do you want to do?' : 'Search or type an address', spellcheck: false, autocomplete: 'off', 'aria-label': 'Command or address' })
  const hits = h('div', { class: 'hits' })
  let list = []
  let at = 0
  const go = fresh => close(() => run('go', { text: input.value, fresh }))
  const score = (query, ...fields) => query.split(/\s+/).every(word => fields.some(field => field.toLowerCase().includes(word)))

  const build = () => {
    const query = input.value.trim().toLowerCase()
    const typed = query && input.value !== text
    list = []
    if (kind === 'address' && typed) list.push({ icon: 'search', title: input.value.trim(), sub: '', act: fresh => go(fresh) })
    const tabs = state.tabs.filter(tab => tab.id !== state.active && tab.url && (!typed || score(query, tab.title, tab.url))).slice(0, 4)
    const commands = typed || kind === 'command' ? COMMANDS.filter(c => !query || score(query, c[1])).slice(0, kind === 'command' ? 20 : 4) : []
    const seen = new Set()
    const pages = [...state.settings.bookmarks.map(m => ({ ...m, icon: 'star' })), ...history.map(m => ({ ...m, icon: 'globe' }))]
      .filter(m => !seen.has(m.url) && seen.add(m.url) && (typed ? score(query, m.title, m.url) : kind === 'address')).slice(0, 6)
    const pageHits = pages.map(m => ({ icon: m.icon, title: m.title || m.url, sub: m.url.replace(/^https?:\/\//, ''), act: fresh => close(() => run('go', { text: m.url, fresh })) }))
    const tabHits = tabs.map(tab => ({ icon: 'forward', title: tab.title || tab.url, sub: 'switch to tab', act: () => close(() => run('selectTab', tab.id)) }))
    const commandHits = commands.map(([pic, title, key, name, data]) => ({ icon: pic, title, sub: '', key, act: () => close(() => run(name, data)) }))
    list.push(...(kind === 'command' ? [...commandHits, ...tabHits, ...(typed ? pageHits : [])] : [...pageHits, ...tabHits, ...commandHits]))
    if (kind === 'command' && query && !commandHits.length) list.push({ icon: 'search', title: `Search for ${input.value.trim()}`, sub: '', act: fresh => go(fresh) })
    at = Math.min(at, Math.max(0, list.length - 1))
    hits.replaceChildren(...list.map((hit, i) => h('button', { class: `hit ${i === at ? 'on' : ''}`, tabIndex: -1, onpointermove: () => i !== at && move(i), onclick: event => hit.act(event.ctrlKey) }, icon(hit.icon), h('span', {}, hit.title), h('span', { class: 'sub' }, hit.sub), hit.key ? h('kbd', {}, hit.key) : null)))
  }
  const move = to => {
    hits.children[at]?.classList.remove('on')
    at = (to + list.length) % list.length
    hits.children[at]?.classList.add('on')
    hits.children[at]?.scrollIntoView({ block: 'nearest' })
  }
  input.oninput = () => { at = 0; build() }
  input.onkeydown = event => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (list.length) move(at + (event.key === 'ArrowDown' ? 1 : -1))
    }
    if (event.key === 'Enter') {
      if (kind === 'address' && input.value === text && at === 0) go(event.ctrlKey)
      else list[at]?.act(event.ctrlKey)
    }
  }
  root.replaceChildren(h('div', { class: 'card palette', role: 'dialog', 'aria-label': 'Go to' }, h('div', { class: 'top' }, icon(kind === 'command' ? 'tool' : 'search'), input), hits))
  build()
  input.focus()
  input.select()
}

const knob = on => h('span', { class: `knob ${on ? 'on' : ''}` }, h('i'))
const toggle = (title, note, on, click) => h('button', { class: 'switch', role: 'switch', 'aria-checked': String(on), onclick: click }, h('span', {}, title, note ? h('small', {}, note) : null), knob(on))

async function shield({ right }) {
  const card = h('div', { class: 'card pop', style: `right: ${right}px` })
  root.replaceChildren(card)
  redraw = async () => {
    const report = await run('shieldReport')
    if (mode !== 'shield' || !state.site) return
    const total = report.reduce((sum, row) => sum + row.count, 0)
    card.replaceChildren(
      h('div', {}, h('div', { class: 'big' }, String(total)), h('p', {}, `${total === 1 ? 'request' : 'requests'} blocked on ${state.site.host}`)),
      toggle('Shields', 'Until you quit', state.site.shield, () => run('toggleShield')),
      toggle('Scripts', 'Off breaks most sites, and most attacks', state.site.scripts, () => run('toggleScripts')),
      report.length ? h('div', { class: 'hosts mono' }, ...report.map(row => h('div', {}, h('span', {}, row.host), h('span', {}, String(row.count))))) : null)
  }
  await redraw()
}

const ROUTES = [
  ['tor', 'Tor', 'Three relays. Sites see an exit node.'],
  ['proxy', 'My proxy', 'Burp, mitmproxy, an ssh tunnel.'],
  ['direct', 'Direct', 'Fast. Sites see your real address.']
]

async function route({ right }) {
  const card = h('div', { class: 'card pop', style: `right: ${right}px` })
  root.replaceChildren(card)
  const hops = h('div', { class: 'hops mono' })
  const country = new Intl.DisplayNames(['en'], { type: 'region' })
  const nation = code => { try { return /^[a-z]{2}$/i.test(code) ? country.of(code.toUpperCase()) : 'unknown' } catch { return 'unknown' } }
  redraw = () => {
    const now = state.route
    card.replaceChildren(h('h2', {}, 'How you reach the internet'),
      h('div', { class: 'routes' }, ...ROUTES.map(([key, title, note]) => h('button', { class: `route ${now.mode === key ? 'on' : ''} ${key === 'direct' ? 'bare' : ''}`, onclick: () => now.mode !== key && run('setRoute', key) }, h('i'), h('span', {}, title), h('small', {}, key === 'proxy' ? state.settings.proxy : key === 'tor' && now.mode === 'tor' && !now.open ? `${now.progress}%  ${now.summary}` : note)))),
      h('p', { class: 'hint' }, 'Switching gives every tab a fresh identity and reloads it.'), hops)
  }
  redraw()
  const path = await run('circuit').catch(() => null)
  if (path?.length && mode === 'route') hops.replaceChildren(...['This machine', ...path].map((hop, i) => h('div', { style: `--i: ${i}` }, hop.ip ? `${nation(hop.country)}` : hop, hop.ip ? h('em', {}, hop.ip) : null)))
}

async function settingsCard() {
  const card = h('div', { class: 'card settings', role: 'dialog', 'aria-label': 'Settings' })
  root.replaceChildren(card)
  const save = (key, value) => run('setSetting', { key, value })
  const picker = (key, table) => h('div', { class: 'pick' }, ...Object.entries(table).map(([value, text]) => h('button', { class: `btn ${state.settings[key] === value ? 'main' : ''}`, onclick: () => save(key, value) }, text)))
  const job = (text, name, say) => {
    const note = h('p', { class: 'hint' })
    const button = h('button', { class: 'btn', onclick: async () => {
      button.disabled = true
      note.textContent = 'Working on it'
      try { note.replaceChildren(...[say(await run(name))].flat()) } catch (error) { note.textContent = `That didn't work: ${plainError(error)}` }
      button.disabled = false
    } }, text)
    return h('div', { class: 'pair' }, button, note)
  }
  const proxyNote = h('p', { class: 'hint' }, 'http, https, socks4 or socks5, with a port. For Burp, install its CA in Windows first.')
  const proxy = h('input', { class: 'field mono', value: state.settings.proxy, spellcheck: false, 'aria-label': 'Proxy', onchange: async () => { proxyNote.textContent = await save('proxy', proxy.value.trim()) ? 'Saved.' : 'Needs the form http://127.0.0.1:8080' } })
  const bridges = h('textarea', { class: 'field mono', rows: 3, value: state.settings.bridges, spellcheck: false, 'aria-label': 'Bridges', placeholder: 'obfs4 192.0.2.1:443 FINGERPRINT cert=... iat-mode=0' })
  const engines = h('div')
  const resolvers = h('div')
  const isolate = h('div')
  const lists = h('p', {})
  card.append(
    h('section', {}, h('h2', {}, 'Search with'), engines),
    h('section', {}, h('h2', {}, 'Tabs'), isolate),
    h('section', {}, h('h2', {}, 'Encrypted DNS, for the direct route'), resolvers),
    h('section', {}, h('h2', {}, 'My proxy'), proxy, proxyNote),
    h('section', {}, h('h2', {}, 'Tor bridges'), h('p', { class: 'hint' }, 'For networks that block tor. One per line, from bridges.torproject.org.'), bridges, h('div', { class: 'pair' }, h('button', { class: 'btn', onclick: () => save('bridges', bridges.value) }, 'Save bridges'))),
    h('section', {}, h('h2', {}, 'Filter lists'), lists, job('Update lists', 'updateFilters', info => `Up to date. ${info.network.toLocaleString('en')} network rules.`)),
    h('section', {}, h('h2', {}, 'Version'), h('p', {}, `nobody ${state.version}, chromium ${state.chrome}. It never checks for updates by itself.`),
      job('Check for updates', 'checkUpdate', found => found.none ? 'No release is published yet.' : found.newer ? [`${found.latest} is out. `, h('button', { class: 'btn main', onclick: () => close(() => run('go', { text: found.url, fresh: true })) }, 'Get it')] : 'This is the newest version.')))
  redraw = () => {
    engines.replaceChildren(picker('engine', state.engines))
    resolvers.replaceChildren(picker('resolver', state.resolvers))
    isolate.replaceChildren(toggle('A new identity for every new tab', 'Links you open from a tab stay with that tab.', state.settings.isolate, () => save('isolate', !state.settings.isolate)))
    lists.textContent = `${(state.filters.network + state.filters.cosmetic).toLocaleString('en')} rules from ${state.filters.lists} lists, built ${state.filters.built}.`
  }
  redraw()
}

async function burn() {
  const bars = 26
  const el = h('div', { class: 'burn' }, ...Array.from({ length: bars }, (_, i) => {
    const jitter = Math.random()
    return h('i', { style: `top: ${i * 100 / bars}%; height: ${100 / bars + 0.2}%; --d: ${(jitter * 0.26).toFixed(3)}s; --c: ${i % 7 === 3 ? 'var(--text)' : i % 3 ? '#0c0c0d' : '#19191b'}; --e: ${((1 - jitter) * 0.22).toFixed(3)}s` })
  }), mark())
  root.replaceChildren(el)
  await sleep(620)
  el.classList.add('dark')
  await Promise.all([run('burn').catch(() => {}), sleep(1350)])
  el.classList.add('done')
  await sleep(300)
  root.replaceChildren()
  mode = null
  body.className = ''
  await run('hideOverlay')
}

const MODES = { palette, shield, route, settings: settingsCard, burn }

window.nobody.on(async (name, data) => {
  if (name === 'state') {
    state = data
    redraw?.()
  }
  if (name === 'overlay') {
    if (mode === 'burn') return
    leaving++
    redraw = null
    mode = data.mode
    body.className = mode === 'burn' ? 'light' : ['shield', 'route'].includes(mode) ? 'up light' : 'up'
    state ??= await run('state')
    await MODES[mode](data.data ?? {})
  }
})
