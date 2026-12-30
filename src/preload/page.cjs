const { ipcRenderer, webFrame } = require('electron')

const reply = ipcRenderer.sendSync('page:start', { url: location.href, top: window === window.top })
if (reply) {
  if (reply.code) webFrame.executeJavaScript(reply.code)
  for (const script of reply.scripts) webFrame.executeJavaScript(`(function () {${script}\n})()`).catch(() => {})
  if (reply.styles) webFrame.insertCSS(reply.styles, { cssOrigin: 'user' })
  if (reply.cosmetics) watch()
}

function watch() {
  const seen = { ids: new Set(), classes: new Set(), hrefs: new Set() }
  let fresh = { ids: [], classes: [], hrefs: [] }
  let timer = 0
  const note = (kind, value) => {
    if (!value || seen[kind].has(value) || seen[kind].size > 20000) return
    seen[kind].add(value)
    fresh[kind].push(value)
  }
  const flush = async () => {
    timer = 0
    const batch = fresh
    if (!batch.ids.length && !batch.classes.length && !batch.hrefs.length) return
    fresh = { ids: [], classes: [], hrefs: [] }
    const styles = await ipcRenderer.invoke('page:dom', { url: location.href, ...batch })
    if (styles) webFrame.insertCSS(styles, { cssOrigin: 'user' })
  }
  const visit = el => {
    note('ids', el.id && String(el.id))
    if (el.classList) for (const name of el.classList) note('classes', name)
    if (el.localName === 'a') note('hrefs', el.getAttribute('href'))
  }
  const scan = root => {
    if (root.nodeType !== 1) return
    visit(root)
    for (const el of root.querySelectorAll('[id],[class],a[href]')) visit(el)
    timer ||= setTimeout(flush, 80)
  }
  const begin = () => {
    scan(document.documentElement)
    new MutationObserver(records => {
      for (const record of records) {
        if (record.type === 'attributes') { visit(record.target); timer ||= setTimeout(flush, 80) }
        else for (const node of record.addedNodes) scan(node)
      }
    }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['id', 'class'] })
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', begin, { once: true })
  else begin()
}
