import { session } from 'electron'
import { randomBytes, randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { USER_AGENT } from './config.js'

const preload = join(import.meta.dirname, '..', 'preload', 'page.cjs')
const QUIET = new Set(['fullscreen', 'pointerLock', 'clipboard-sanitized-write'])
const ASKABLE = new Set(['media', 'geolocation', 'notifications', 'clipboard-read'])

export class Identity {
  constructor({ route, guard, onPermission, onDownload }) {
    this.id = randomBytes(2).toString('hex')
    this.seed = randomBytes(16).toString('hex')
    this.grants = new Set()
    this.session = session.fromPartition(randomUUID())
    const ses = this.session
    ses.setUserAgent(USER_AGENT, 'en-US,en')
    ses.setSpellCheckerEnabled(false)
    ses.registerPreloadScript({ type: 'frame', filePath: preload })
    ses.setPermissionCheckHandler((_, permission, origin) => QUIET.has(permission) || this.grants.has(`${permission}|${safeOrigin(origin)}`))
    ses.setPermissionRequestHandler((contents, permission, done, details) => {
      if (QUIET.has(permission)) return done(true)
      if (!ASKABLE.has(permission)) return done(false)
      const origin = safeOrigin(details.requestingUrl)
      if (this.grants.has(`${permission}|${origin}`)) return done(true)
      onPermission({ contents, permission, origin, media: details.mediaTypes ?? [] }, allowed => {
        if (allowed) this.grants.add(`${permission}|${origin}`)
        done(allowed)
      })
    })
    ses.setDevicePermissionHandler(() => false)
    ses.setDisplayMediaRequestHandler((_, done) => done({}))
    ses.on('will-download', (_, item) => onDownload(item))
    guard.install(this)
    this.ready = route.apply(this)
  }

  async destroy() {
    this.grants.clear()
    await this.session.closeAllConnections()
    await Promise.allSettled([this.session.clearStorageData(), this.session.clearCache(), this.session.clearAuthCache(), this.session.clearHostResolverCache()])
  }
}

function safeOrigin(url) {
  try { return new URL(url).origin } catch { return 'unknown' }
}
