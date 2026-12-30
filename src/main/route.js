import { app } from 'electron'
import { BLACKHOLE_DNS, RESOLVERS } from './config.js'
import { settings } from './store.js'
import { isPrivateHost } from './urls.js'

export class Route {
  constructor(tor) {
    this.tor = tor
    this.mode = settings.route
  }

  get open() {
    return this.mode !== 'tor' || this.tor.state === 'ready'
  }

  configureDns() {
    const proxyHost = this.mode === 'proxy' ? new URL(settings.proxy).hostname : ''
    const dark = this.mode === 'tor' || (this.mode === 'proxy' && isPrivateHost(proxyHost))
    app.configureHostResolver({
      enableBuiltInResolver: true, secureDnsMode: 'secure', secureDnsServers: [dark ? BLACKHOLE_DNS : RESOLVERS[settings.resolver].url]
    })
  }

  async apply(identity) {
    if (this.mode === 'direct') return identity.session.setProxy({ mode: 'direct' })
    if (this.mode === 'proxy') return identity.session.setProxy({ mode: 'fixed_servers', proxyRules: settings.proxy, proxyBypassRules: '<-loopback>' })
    identity.port ??= this.tor.takePort()
    return identity.session.setProxy({ mode: 'fixed_servers', proxyRules: `socks5://127.0.0.1:${identity.port ?? 1}` })
  }
}
