const $ = id => document.getElementById(id)
const sleep = ms => new Promise(done => setTimeout(done, ms))

function gpu() {
  try {
    const gl = document.createElement('canvas').getContext('webgl')
    const info = gl.getExtension('WEBGL_debug_renderer_info')
    const name = gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)
    return name.match(/ANGLE \([^,]+, (.+?)(?: \(0x| Direct3D|,|\))/)?.[1] ?? name
  } catch { return null }
}

const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
const facts = [
  ['Clock', zone && `${zone}, ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`],
  ['Languages', navigator.languages?.join(', ')],
  ['Graphics', gpu()],
  ['Processor', navigator.hardwareConcurrency && `${navigator.hardwareConcurrency} threads${navigator.deviceMemory ? `, ${navigator.deviceMemory} GB memory or so` : ''}`],
  ['Screen', `${screen.width} by ${screen.height}, ${screen.colorDepth} bit`],
  ['Browser', navigator.userAgentData?.brands?.filter(b => !/not/i.test(b.brand)).map(b => `${b.brand} ${b.version}`).join(', ') || navigator.userAgent]
].filter(([, value]) => value)

$('facts').tBodies[0].append(...facts.map(([name, value], i) => {
  const row = document.createElement('tr')
  const head = document.createElement('th')
  head.scope = 'row'
  head.textContent = name
  const cell = document.createElement('td')
  const span = document.createElement('span')
  span.className = 'fact'
  span.style.setProperty('--d', `${i * 0.06}s`)
  span.textContent = value
  cell.append(span)
  row.append(head, cell)
  return row
}))

$('hide').onclick = () => {
  const hidden = $('facts').classList.toggle('hidden')
  $('hide').setAttribute('aria-pressed', String(hidden))
  $('hide').textContent = hidden ? 'Show me' : 'Hide me'
}

const id = () => crypto.getRandomValues(new Uint16Array(1))[0].toString(16).padStart(4, '0')
const names = ['github.com', 'github.com', 'news.ycombinator.com', 'localhost:3000']
const person = name => {
  const li = document.createElement('li')
  const code = document.createElement('span')
  code.textContent = id()
  li.append(name, code)
  return li
}
$('people').append(...names.map(person))
if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
  let turn = 0
  let seen = false
  new IntersectionObserver(([entry]) => { seen = entry.isIntersecting }).observe($('people'))
  setInterval(async () => {
    if (!seen) return
    const at = turn++ % names.length
    $('people').children[at].classList.add('out')
    await sleep(250)
    $('people').children[at].replaceWith(person(names[at]))
  }, 2200)
}

$('burn').onclick = async () => {
  if ($('fire')) return
  const fire = document.createElement('div')
  fire.id = 'fire'
  for (let i = 0; i < 26; i++) {
    const bar = document.createElement('i')
    const chance = Math.random()
    bar.style.cssText = `top: ${i * 100 / 26}%; height: ${100 / 26 + 0.2}%; --d: ${chance * 0.26}s; --e: ${(1 - chance) * 0.22}s; --c: ${i % 7 === 3 ? '#f1f1ee' : i % 3 ? '#0c0c0d' : '#19191b'}`
    fire.append(bar)
  }
  fire.append(document.querySelector('.mark').cloneNode(true))
  document.body.append(fire)
  await sleep(660)
  scrollTo({ top: 0, behavior: 'instant' })
  $('facts').classList.add('hidden')
  $('hide').textContent = 'Show me'
  $('hide').setAttribute('aria-pressed', 'true')
  fire.classList.add('dark')
  await sleep(1500)
  fire.classList.add('gone')
  await sleep(400)
  fire.remove()
}
