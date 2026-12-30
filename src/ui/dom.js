export function h(tag, props, ...kids) {
  const el = document.createElement(tag)
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value === undefined || value === null || value === false) continue
    if (key.startsWith('on')) el.addEventListener(key.slice(2), value)
    else if (key === 'class') el.className = value
    else if (key === 'style') el.style.cssText = value
    else if (key in el && key !== 'list') el[key] = value
    else el.setAttribute(key, value)
  }
  el.append(...kids.flat().filter(kid => kid !== null && kid !== undefined && kid !== false))
  return el
}

const PATHS = {
  plus: 'M8 3v10M3 8h10', close: 'M4 4l8 8M12 4l-8 8', back: 'M10 3L5 8l5 5', forward: 'M6 3l5 5-5 5',
  reload: 'M13 8a5 5 0 1 1-1.6-3.7M13 2.5V5h-2.5', stop: 'M4 4l8 8M12 4l-8 8', shield: 'M8 1.8l5 1.8v4.1c0 3-2 5.3-5 6.5-3-1.2-5-3.5-5-6.500V3.600z',
  tool: 'M2.5 4l3.5 4-3.5 4M8 12.500h5.5', flame: 'M8 14.200c-2.8 0-4.6-1.8-4.6-4.300C3.4 7 6 6 6.2 2c2.3 1 3.3 2.9 3.2 4.7.8-.3 1.2-1 1.3-1.7 1.2 1.3 1.9 3 1.9 4.7 0 2.7-1.8 4.5-4.6 4.500z',
  star: 'M8 2l1.8 3.8 4.2.5-3.1 2.9.8 4.100L8 11.300l-3.7 2 .8-4.100L2 6.300l4.2-.5z', lock: 'M4 7.500h8v5.500H4zM5.5 7.500V5.300a2.5 2.5 0 0 1 5 0v2.2',
  open: 'M4 7.500h8v5.500H4zM5.5 7.500V5.300a2.5 2.5 0 0 1 4.7-1.2', search: 'M7 11.500a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9zM10.5 10.500L14 14',
  route: 'M3.5 12.500a1.5 1.5 0 1 0 0-.1M12.5 3.500a1.5 1.5 0 1 0 0 .1M5 12.500h4.500a2.2 2.2 0 0 0 0-4.500h-3a2.2 2.2 0 0 1 0-4.500H11',
  gear: 'M2 5h7M12 5h2M2 11h2M7 11h7M10.5 6.500a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM5.5 12.500a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z',
  sound: 'M2.5 6v4h2.500L8.5 13V3L5 6zM11 6a3 3 0 0 1 0 4', mute: 'M2.5 6v4h2.500L8.5 13V3L5 6zM11 6.500l3 3M14 6.500l-3 3', globe: 'M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12zM2 8h12M8 2c2 2 2.5 4 2.5 6S10 12 8 14c-2-2-2.5-4-2.5-6S6 4 8 2z',
  down: 'M8 2.500v8M4.5 7.500L8 11l3.5-3.500M3 13.500h10', mask: 'M8 3.500a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM3 13.500a5 5 0 0 1 10 0'
}

export function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', '0 0 16 16')
  svg.setAttribute('class', 'icon')
  svg.setAttribute('aria-hidden', 'true')
  const path = document.createElementNS(svg.namespaceURI, 'path')
  path.setAttribute('d', PATHS[name])
  svg.append(path)
  return svg
}

export function mark(size) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('class', 'mark')
  svg.setAttribute('aria-hidden', 'true')
  if (size) { svg.setAttribute('width', size); svg.setAttribute('height', size) }
  const head = document.createElementNS(svg.namespaceURI, 'rect')
  for (const [key, value] of Object.entries({ x: 7.5, y: 2, width: 9, height: 9 })) head.setAttribute(key, value)
  const body = document.createElementNS(svg.namespaceURI, 'path')
  body.setAttribute('d', 'M2 22v-1.5a7 7 0 0 1 7-7h6a7 7 0 0 1 7 7V22z')
  svg.append(head, body)
  return svg
}

export const run = (name, data) => window.nobody.run(name, data)

export const plainError = error => String(error?.message ?? error).replace(/^Error invoking remote method '[^']*': (?:\w*Error: )?/, '')

export function bytes(n) {
  if (n < 1000) return `${n} B`
  if (n < 1e6) return `${(n / 1e3).toFixed(1)} kB`
  return n < 1e9 ? `${(n / 1e6).toFixed(1)} MB` : `${(n / 1e9).toFixed(2)} GB`
}
