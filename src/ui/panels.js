import { bytes, h, plainError, run } from './dom.js'
import { TOOLS } from './kit.js'

let tab = 'traffic'
let pane
let bar
const traffic = new Map()
let filter = ''
let chosen = null
const draft = { method: 'GET', url: '', headers: '', body: '' }
let answer = null
let kitText = ''
let kitTool = 'base64 decode'

const NAMES = { traffic: 'Traffic', repeater: 'Repeater', site: 'Site', kit: 'Toolkit' }
const VIEWS = { traffic: drawTraffic, repeater: drawRepeater, site: drawSite, kit: drawKit }

export function mountPanels(root) {
  bar = h('div', { class: 'seg' })
  pane = h('div', { class: 'pane' })
  root.append(bar, pane)
}

export function show(name = tab) {
  tab = name
  bar.replaceChildren(...Object.entries(NAMES).map(([key, text]) => h('button', { class: key === tab ? 'on' : '', onclick: () => show(key) }, text)))
  pane.replaceChildren()
  VIEWS[tab]()
}

export async function opened() {
  traffic.clear()
  for (const entry of await run('traffic')) traffic.set(entry.id, entry)
  show()
}

export function onTraffic(entries) {
  for (const entry of entries) {
    traffic.set(entry.id, entry)
    if (traffic.size > 1500) traffic.delete(traffic.keys().next().value)
  }
  if (tab === 'traffic') refreshFlow()
}

export function burned() {
  traffic.clear()
  chosen = answer = null
  Object.assign(draft, { method: 'GET', url: '', headers: '', body: '' })
  kitText = ''
  if (pane?.isConnected) show()
}

export function useKit(text) {
  kitText = text
  show('kit')
}

let flow
function drawTraffic() {
  flow = h('div', { class: 'flow' })
  pane.append(
    h('div', { class: 'line' },
      h('input', { class: 'field', placeholder: 'Filter by url, method, type or "blocked"', value: filter, spellcheck: false, oninput: e => { filter = e.target.value; refreshFlow() } }),
      h('button', { class: 'btn', onclick: () => { run('clearTraffic'); traffic.clear(); chosen = null; show() } }, 'Clear')),
    flow)
  if (chosen) drawEntry()
  refreshFlow()
}

function matches(entry) {
  return filter.toLowerCase().split(/\s+/).every(word => `${entry.method} ${entry.url} ${entry.type} ${entry.status ?? ''} ${entry.blocked ? 'blocked' : ''}`.toLowerCase().includes(word))
}

function shorten(url) {
  try { const u = new URL(url); return u.host + u.pathname + u.search } catch { return url }
}

function refreshFlow() {
  const list = [...traffic.values()].filter(matches).slice(-300).reverse()
  if (!list.length) {
    flow.replaceChildren(h('p', { class: 'hint', style: 'padding: 12px 6px' }, traffic.size ? 'Nothing matches that filter.' : 'Requests from every tab land here as they happen. Load a page.'))
    return
  }
  flow.replaceChildren(...list.map(entry => h('button', {
    class: `req mono ${entry.blocked ? 'cut' : ''} ${entry.error || entry.status >= 400 ? 'bad' : ''} ${chosen?.id === entry.id ? 'on' : ''}`, title: entry.url,
    onclick: async () => { chosen = await run('trafficEntry', entry.id); show('traffic') }
  }, h('span', {}, entry.method), h('span', {}, entry.blocked ? 'cut' : entry.error ? 'err' : String(entry.status ?? '...')), h('span', {}, shorten(entry.url)), h('span', {}, entry.type))))
}

const headerRows = headers => Object.entries(headers ?? {}).flatMap(([name, value]) => [value].flat().map(v => [name, v]))
const headerNodes = headers => headerRows(headers).flatMap(([name, value]) => [h('b', {}, name), `: ${value}\n`])
const quote = text => `'${text.replaceAll("'", `'\\''`)}'`

function drawEntry() {
  const facts = [chosen.blocked && `blocked, ${chosen.blocked}`, chosen.error, chosen.status, chosen.took !== undefined && `${chosen.took} ms`, chosen.cached && 'from cache'].filter(Boolean).join('   ')
  const curl = `curl -X ${chosen.method} ${quote(chosen.url)}${headerRows(chosen.requestHeaders).map(([n, v]) => ` \\\n  -H ${quote(`${n}: ${v}`)}`).join('')}`
  pane.append(
    h('div', { class: 'view mono' }, h('b', {}, `${chosen.method} ${chosen.url}`), `\n${facts}\n\n`, ...headerNodes(chosen.requestHeaders), '\n', ...headerNodes(chosen.responseHeaders)),
    h('div', { class: 'line' },
      h('button', { class: 'btn main', onclick: () => {
        Object.assign(draft, { method: chosen.method, url: chosen.url, headers: headerRows(chosen.requestHeaders).map(([n, v]) => `${n}: ${v}`).join('\n'), body: '' })
        answer = null
        show('repeater')
      } }, 'Send to repeater'),
      h('button', { class: 'btn', onclick: () => run('copy', curl) }, 'Copy as curl'),
      h('button', { class: 'btn', onclick: () => { chosen = null; show() } }, 'Close')))
}

function drawRepeater() {
  const result = h('div', { style: 'display: contents' })
  const paint = () => {
    if (!answer) return result.replaceChildren(h('p', { class: 'hint' }, 'Sends as this tab\'s identity over the current route. Redirects are not followed and stored cookies are not added.'))
    if (answer.error) return result.replaceChildren(h('div', { class: 'view mono' }, answer.error))
    result.replaceChildren(
      h('p', { class: 'mono' }, `${answer.status} ${answer.text}   ${bytes(answer.size)}   ${answer.took} ms${answer.cut ? '   cut at 2 MB' : ''}`),
      answer.skipped.length ? h('p', { class: 'hint' }, `Set by the network stack, not by you: ${answer.skipped.join(', ')}`) : null,
      h('div', { class: 'view mono' }, ...headerNodes(answer.headers)),
      h('div', { class: 'view mono' }, answer.body.slice(0, 200000) || 'empty body'))
  }
  const button = h('button', { class: 'btn main', onclick: async () => {
    button.disabled = true
    try { answer = await run('repeat', { ...draft, method: draft.method.trim().toUpperCase() }) } catch (error) { answer = { error: plainError(error) } }
    button.disabled = false
    paint()
  } }, 'Send')
  const bind = key => ({ value: draft[key], spellcheck: false, oninput: e => { draft[key] = e.target.value } })
  pane.append(
    h('div', { class: 'line' }, h('input', { class: 'field mono', style: 'flex: 0 0 84px', 'aria-label': 'Method', ...bind('method') }), h('input', { class: 'field mono', placeholder: 'https://target/path', 'aria-label': 'URL', ...bind('url') }), button),
    h('textarea', { class: 'field mono', rows: 7, placeholder: 'Header: value', 'aria-label': 'Headers', style: 'flex: none', ...bind('headers') }),
    h('textarea', { class: 'field mono', rows: 3, placeholder: 'Body', 'aria-label': 'Body', style: 'flex: none', ...bind('body') }),
    result)
  paint()
}

const AUDIT = [
  ['strict-transport-security', 'Without it the first visit can be downgraded to http.'],
  ['content-security-policy', 'Without it injected scripts run unrestricted.'],
  ['x-content-type-options', 'Without nosniff, responses can be reinterpreted as another type.'],
  ['x-frame-options', 'Without it or frame-ancestors, the page can be framed for clickjacking.'],
  ['referrer-policy', 'The browser default applies.'],
  ['permissions-policy', 'Embedded content can ask for powerful features.'],
  ['cross-origin-opener-policy', 'Pages that open this one keep a handle to it.']
]

async function drawSite() {
  const info = await run('site')
  if (tab !== 'site') return
  if (!info) return pane.replaceChildren(h('p', { class: 'hint' }, 'Open a website to see its security headers and cookies.'))
  const headers = Object.fromEntries(Object.entries(info.document?.headers ?? {}).map(([name, value]) => [name.toLowerCase(), [value].flat().join(', ')]))
  const audit = AUDIT.map(([name, why]) => {
    const value = headers[name] ?? (name === 'x-frame-options' && /frame-ancestors/.test(headers['content-security-policy'] ?? '') ? 'covered by frame-ancestors' : undefined)
    return h('div', { class: 'check' }, h('span', {}, name), h('span', { class: value ? '' : 'miss' }, value ? 'set' : 'missing'), h('small', {}, value ? value.slice(0, 300) : why))
  })
  const leaks = ['server', 'x-powered-by', 'via', 'x-aspnet-version', 'x-generator'].filter(name => headers[name])
  const cookies = info.cookies.map(cookie => h('div', { class: 'cookie' },
    h('span', { class: 'mono', style: 'overflow-wrap: anywhere' }, cookie.name),
    h('button', { class: 'btn', style: 'height: 26px', onclick: async () => { await run('removeCookie', cookie); show('site') } }, 'Delete'),
    h('input', { class: 'field mono', value: cookie.value, spellcheck: false, 'aria-label': `Value of ${cookie.name}`, onchange: e => run('setCookie', { cookie, value: e.target.value }).catch(() => show('site')) }),
    h('small', {}, [cookie.domain, cookie.path, cookie.secure ? 'secure' : 'not secure', cookie.httpOnly ? 'http only' : 'readable by scripts', cookie.sameSite, cookie.session ? 'session' : `until ${new Date(cookie.expirationDate * 1000).toISOString().slice(0, 10)}`].join('  '))))
  pane.replaceChildren(
    h('div', { class: 'line' }, h('p', { style: 'flex: 1' }, new URL(info.url).host), h('button', { class: 'btn', onclick: () => show('site') }, 'Refresh')),
    h('h3', {}, 'Security headers'), ...audit,
    ...(leaks.length ? [h('h3', {}, 'What the server says about itself'), h('div', { class: 'view mono' }, ...leaks.flatMap(name => [h('b', {}, name), `: ${headers[name]}\n`]))] : []),
    h('h3', {}, `Cookies, ${cookies.length}`), ...(cookies.length ? cookies : [h('p', { class: 'hint' }, 'None set for this address.')]))
}

function drawKit() {
  const output = h('div', { class: 'view mono', style: 'flex: 1; max-height: none' })
  let turn = 0
  const work = async () => {
    const mine = ++turn
    let text
    try { text = kitText || ['uuid', 'timestamp'].includes(kitTool) ? await TOOLS[kitTool](kitText) : 'The result shows up here. Nothing leaves this machine.' } catch (error) { text = `Can't do that: ${error.message}` }
    if (mine === turn) output.textContent = text
  }
  const input = h('textarea', { class: 'field mono', rows: 6, placeholder: 'Paste anything', value: kitText, spellcheck: false, 'aria-label': 'Input', style: 'flex: none', oninput: e => { kitText = e.target.value; work() } })
  const picks = h('div', { class: 'line', style: 'flex-wrap: wrap; gap: 4px' })
  const paint = () => picks.replaceChildren(...Object.keys(TOOLS).map(name => h('button', { class: `btn ${name === kitTool ? 'main' : ''}`, style: 'height: 28px; padding: 0 10px', onclick: () => { kitTool = name; paint(); work() } }, name)))
  paint()
  pane.append(input, picks, output, h('div', { class: 'line' },
    h('button', { class: 'btn', onclick: () => run('copy', output.textContent) }, 'Copy result'),
    h('button', { class: 'btn', onclick: () => { kitText = output.textContent; input.value = kitText; work() } }, 'Use as input')))
  work()
}
