import { spawn } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { connect, createServer } from 'node:net'
import { join } from 'node:path'

const POOL = 16

function freePorts(count) {
  const open = () => new Promise((resolve, reject) => {
    const server = createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolve(server))
  })
  return Promise.all(Array.from({ length: count }, open)).then(servers =>
    Promise.all(servers.map(server => new Promise(done => {
      const { port } = server.address()
      server.close(() => done(port))
    }))))
}

const quote = path => `"${path.replaceAll('\\', '/')}"`

export function bridgeLines(text) {
  return text.split(/\r?\n/).map(line => line.trim().replace(/^bridge\s+/i, '')).filter(line => /^[\w.:[\]-]+(\s+[^\s"\\]+)*$/.test(line))
}

export class Tor extends EventEmitter {
  constructor(vendor, dataDir) {
    super()
    this.vendor = vendor
    this.dataDir = dataDir
    this.state = 'off'
    this.progress = 0
    this.summary = ''
    this.ports = []
    this.next = 0
    this.hosts = new Map()
    this.queue = []
    this.run = 0
  }

  set(patch) {
    Object.assign(this, patch)
    this.emit('change')
  }

  async start(bridges = '') {
    if (this.state === 'starting' || this.state === 'ready') return
    const run = ++this.run
    this.set({ state: 'starting', progress: 0, summary: 'starting tor' })
    const exe = join(this.vendor, 'tor', 'tor.exe')
    if (!existsSync(exe)) return this.set({ state: 'error', summary: 'tor.exe is missing from this install' })
    try {
      const ports = await freePorts(POOL)
      if (run !== this.run) return
      this.ports = ports
      mkdirSync(this.dataDir, { recursive: true })
      const portFile = join(this.dataDir, 'control-port')
      const cookieFile = join(this.dataDir, 'control-cookie')
      rmSync(portFile, { force: true })
      rmSync(cookieFile, { force: true })
      const lines = [
        `DataDirectory ${quote(this.dataDir)}`,
        `GeoIPFile ${quote(join(this.vendor, 'data', 'geoip'))}`,
        `GeoIPv6File ${quote(join(this.vendor, 'data', 'geoip6'))}`,
        'ControlPort auto',
        `ControlPortWriteToFile ${quote(portFile)}`,
        'CookieAuthentication 1',
        `CookieAuthFile ${quote(cookieFile)}`,
        `__OwningControllerProcess ${process.pid}`,
        ...ports.map(port => `SocksPort 127.0.0.1:${port}`)
      ]
      const usable = bridgeLines(bridges)
      if (usable.length) {
        lines.push('UseBridges 1')
        lines.push(`ClientTransportPlugin meek_lite,obfs2,obfs3,obfs4,scramblesuit,webtunnel,snowflake exec ${quote(join(this.vendor, 'tor', 'pluggable_transports', 'lyrebird.exe'))}`)
        lines.push(...usable.map(line => `Bridge ${line}`))
      }
      const torrc = join(this.dataDir, 'torrc')
      writeFileSync(torrc, lines.join('\n'))
      const child = spawn(exe, ['-f', torrc, '--defaults-torrc', join(this.dataDir, 'none'), '--ignore-missing-torrc'], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] })
      this.child = child
      let lastError = ''
      child.stdout.setEncoding('utf8')
      child.stdout.on('data', text => {
        const hit = text.match(/\[err\] ([^\r\n]+)/)
        if (hit) lastError = hit[1]
      })
      child.once('error', error => run === this.run && this.set({ state: 'error', summary: error.message }))
      child.once('exit', code => {
        if (run === this.run) this.set({ state: 'error', summary: lastError || `tor exited with code ${code}` })
      })
      await this.attach(portFile, cookieFile, run)
    } catch (error) {
      if (run !== this.run) return
      this.kill()
      this.set({ state: 'error', summary: error.message })
    }
  }

  async attach(portFile, cookieFile, run) {
    for (let i = 0; !(existsSync(portFile) && existsSync(cookieFile)); i++) {
      if (run !== this.run || this.state === 'error') return
      if (i > 150) throw new Error('tor did not open its control port')
      await new Promise(done => setTimeout(done, 100))
    }
    const port = Number(readFileSync(portFile, 'utf8').match(/:(\d+)/)?.[1])
    const socket = connect(port, '127.0.0.1')
    this.socket = socket
    this.queue = []
    let buffer = ''
    let reply = []
    let data = false
    socket.setEncoding('utf8')
    socket.on('error', () => {})
    socket.on('close', () => this.queue.splice(0).forEach(job => job.reject(new Error('tor control closed'))))
    socket.on('data', text => {
      buffer += text
      for (let at; (at = buffer.indexOf('\r\n')) >= 0;) {
        const line = buffer.slice(0, at)
        buffer = buffer.slice(at + 2)
        if (data) {
          if (line === '.') data = false
          else reply.push(line)
          continue
        }
        if (line.startsWith('6')) {
          this.onEvent(line.slice(4))
          continue
        }
        reply.push(line.slice(4))
        if (line[3] === '+') data = true
        if (line[3] === ' ') {
          const job = this.queue.shift()
          const done = reply
          reply = []
          if (line.startsWith('2')) job?.resolve(done)
          else job?.reject(new Error(line))
        }
      }
    })
    await new Promise((resolve, reject) => { socket.once('connect', resolve); socket.once('error', reject) })
    await this.send(`AUTHENTICATE ${readFileSync(cookieFile).toString('hex')}`)
    await this.send('SETEVENTS STATUS_CLIENT STREAM')
    const [phase] = await this.send('GETINFO status/bootstrap-phase')
    this.onEvent(phase)
  }

  send(command) {
    return new Promise((resolve, reject) => {
      if (!this.socket || this.socket.destroyed) return reject(new Error('tor is not running'))
      this.queue.push({ resolve, reject })
      this.socket.write(`${command}\r\n`)
    })
  }

  onEvent(line) {
    const boot = line.match(/BOOTSTRAP PROGRESS=(\d+).*?SUMMARY="([^"]*)"/)
    if (boot) {
      const progress = Number(boot[1])
      return this.set({ state: progress === 100 ? 'ready' : 'starting', progress, summary: boot[2].toLowerCase() })
    }
    const stream = line.match(/^STREAM \d+ (?:SENTCONNECT|SUCCEEDED) (\d+) (\S+):\d+/)
    if (stream) {
      this.hosts.delete(stream[2])
      this.hosts.set(stream[2], stream[1])
      if (this.hosts.size > 400) this.hosts.delete(this.hosts.keys().next().value)
    }
  }

  takePort() {
    if (!this.ports.length) return null
    return this.ports[this.next++ % this.ports.length]
  }

  async circuit(host) {
    const id = this.hosts.get(host)
    if (!id || this.state !== 'ready') return null
    const lines = await this.send('GETINFO circuit-status')
    const path = lines.find(line => line.replace('circuit-status=', '').startsWith(`${id} BUILT`))?.match(/BUILT (\S+)/)?.[1]
    if (!path) return null
    const hops = []
    for (const hop of path.split(',').slice(0, 8)) {
      const [, print, name] = hop.match(/^\$([0-9A-F]{40})(?:[~=](\w+))?/) ?? []
      if (!print) continue
      let ip = ''
      let country = ''
      try {
        const info = await this.send(`GETINFO ns/id/${print}`)
        ip = info.find(line => /^r /.test(line))?.split(' ')[6] ?? ''
        if (ip) country = (await this.send(`GETINFO ip-to-country/${ip}`))[0].split('=')[1] ?? ''
      } catch {}
      hops.push({ name: name ?? print.slice(0, 8), ip, country })
    }
    return hops
  }

  async renew() {
    this.hosts.clear()
    if (this.state === 'ready') await this.send('SIGNAL NEWNYM').catch(() => {})
  }

  kill() {
    this.socket?.destroy()
    this.child?.kill()
    this.child = null
  }

  stop() {
    this.run++
    this.kill()
    this.hosts.clear()
    this.set({ state: 'off', progress: 0, summary: '' })
  }
}
