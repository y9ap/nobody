export function mask(cfg) {
  const g = globalThis
  const call = Reflect.apply
  const define = Object.defineProperty
  const describe = Object.getOwnPropertyDescriptor
  const onCall = (owner, name, handler) => {
    const slot = owner && describe(owner, name)
    if (!slot || typeof slot.value !== 'function' || !slot.configurable) return
    slot.value = new Proxy(slot.value, { apply: handler })
    define(owner, name, slot)
  }
  const onGet = (owner, name, value) => {
    const slot = owner && describe(owner, name)
    if (!slot?.get || !slot.configurable) return
    slot.get = new Proxy(slot.get, {
      apply(target, self, args) {
        const real = call(target, self, args)
        return typeof value === 'function' ? value(real) : value
      }
    })
    define(owner, name, slot)
  }
  const proto = name => g[name]?.prototype

  const nav = proto('Navigator') ?? proto('WorkerNavigator')
  const languages = Object.freeze(['en-US', 'en'])
  onGet(nav, 'hardwareConcurrency', cfg.cores)
  onGet(nav, 'deviceMemory', cfg.memory)
  onGet(nav, 'language', 'en-US')
  onGet(nav, 'languages', () => languages)

  if (nav) define(nav, 'globalPrivacyControl', { get: () => true, enumerable: true, configurable: true })
  delete g.SharedWorker
  if (g.Navigator) delete Navigator.prototype.serviceWorker

  const uaData = proto('NavigatorUAData')
  const copy = list => list.map(item => ({ ...item }))
  const brands = Object.freeze(copy(cfg.brands).map(Object.freeze))
  onGet(uaData, 'brands', () => brands)
  onCall(uaData, 'toJSON', () => ({ brands: copy(cfg.brands), mobile: false, platform: 'Windows' }))
  onCall(uaData, 'getHighEntropyValues', (target, self, args) => call(target, self, args).then(real => {
    const fake = {
      architecture: 'x86', bitness: '64', formFactors: ['Desktop'], model: '', platformVersion: cfg.platformVersion,
      uaFullVersion: `${cfg.brands[0].version}.0.0.0`, wow64: false
    }
    const out = { brands: copy(cfg.brands), mobile: false, platform: 'Windows' }
    for (const key of Object.keys(real)) {
      if (key in fake) out[key] = fake[key]
      if (key === 'fullVersionList') out[key] = copy(cfg.fullBrands)
    }
    return out
  }))

  onGet(proto('NetworkInformation'), 'rtt', 50)
  onGet(proto('NetworkInformation'), 'downlink', 10)
  onGet(proto('NetworkInformation'), 'effectiveType', '4g')
  onGet(proto('BatteryManager'), 'charging', true)
  onGet(proto('BatteryManager'), 'level', 1)
  onGet(proto('BatteryManager'), 'chargingTime', 0)
  onGet(proto('BatteryManager'), 'dischargingTime', Infinity)
  onCall(proto('SpeechSynthesis'), 'getVoices', () => [])
  onCall(proto('GPU'), 'requestAdapter', () => Promise.resolve(null))

  if (g.Screen) {
    const sizes = [[1920, 1080], [2560, 1440], [3840, 2160], [7680, 4320]]
    const size = () => sizes.find(([w, h]) => g.innerWidth <= w && g.innerHeight <= h) ?? sizes[3]
    onGet(Screen.prototype, 'width', () => size()[0])
    onGet(Screen.prototype, 'availWidth', () => size()[0])
    onGet(Screen.prototype, 'height', () => size()[1])
    onGet(Screen.prototype, 'availHeight', () => size()[1] - 48)
    onGet(Screen.prototype, 'availLeft', 0)
    onGet(Screen.prototype, 'availTop', 0)
    onGet(Screen.prototype, 'colorDepth', 24)
    onGet(Screen.prototype, 'pixelDepth', 24)
    onGet(Screen.prototype, 'isExtended', false)
    for (const name of ['screenX', 'screenY', 'screenLeft', 'screenTop']) onGet(g, name, 0)
  }

  if (cfg.thirdParty && g.Document) {
    const slot = describe(Document.prototype, 'cookie')
    define(Document.prototype, 'cookie', { ...slot, get: new Proxy(slot.get, { apply: () => '' }), set: new Proxy(slot.set, { apply: () => undefined }) })
  }

  for (const name of ['WebGLRenderingContext', 'WebGL2RenderingContext']) {
    onCall(proto(name), 'getParameter', (target, self, args) => {
      const real = call(target, self, args)
      if (args[0] === 37445 && real) return cfg.gpuVendor
      if (args[0] === 37446 && real) return cfg.gpuRenderer
      return real
    })
    onCall(proto(name), 'readPixels', (target, self, args) => {
      const out = call(target, self, args)
      const pixels = args.find(arg => arg instanceof Uint8Array)
      if (pixels) speckle(pixels)
      return out
    })
  }

  const stride = 37 + (cfg.seed % 61)
  const bits = cfg.seed >>> 7
  function speckle(data) {
    let n = 0
    for (let i = (cfg.seed % 11) * 4; i + 3 < data.length; i += stride * 4) {
      if (data[i + 3] === 255) data[i + (n % 3)] ^= (bits >>> (n % 25)) & 1
      n++
    }
  }

  const LIMIT = 16777216
  const read = g.OffscreenCanvasRenderingContext2D && OffscreenCanvasRenderingContext2D.prototype.getImageData
  const write = g.OffscreenCanvasRenderingContext2D && OffscreenCanvasRenderingContext2D.prototype.putImageData
  const draw = g.OffscreenCanvasRenderingContext2D && OffscreenCanvasRenderingContext2D.prototype.drawImage
  const context = g.OffscreenCanvas && OffscreenCanvas.prototype.getContext
  const readPage = g.CanvasRenderingContext2D && CanvasRenderingContext2D.prototype.getImageData
  const writePage = g.CanvasRenderingContext2D && CanvasRenderingContext2D.prototype.putImageData
  const drawPage = g.CanvasRenderingContext2D && CanvasRenderingContext2D.prototype.drawImage
  const contextPage = g.HTMLCanvasElement && HTMLCanvasElement.prototype.getContext

  const twin = (source, page) => {
    const { width, height } = source
    if (!width || !height || width * height > LIMIT) return source
    let clone
    if (page) {
      clone = document.createElement('canvas')
      clone.width = width
      clone.height = height
    } else clone = new OffscreenCanvas(width, height)
    const ctx = call(page ? contextPage : context, clone, ['2d'])
    call(page ? drawPage : draw, ctx, [source, 0, 0])
    const image = call(page ? readPage : read, ctx, [0, 0, width, height])
    speckle(image.data)
    call(page ? writePage : write, ctx, [image, 0, 0])
    return clone
  }
  onCall(proto('HTMLCanvasElement'), 'toDataURL', (target, self, args) => call(target, self instanceof HTMLCanvasElement ? twin(self, true) : self, args))
  onCall(proto('HTMLCanvasElement'), 'toBlob', (target, self, args) => call(target, self instanceof HTMLCanvasElement ? twin(self, true) : self, args))
  onCall(proto('OffscreenCanvas'), 'convertToBlob', (target, self, args) => call(target, self instanceof OffscreenCanvas ? twin(self, false) : self, args))
  for (const name of ['CanvasRenderingContext2D', 'OffscreenCanvasRenderingContext2D']) {
    onCall(proto(name), 'getImageData', (target, self, args) => {
      const image = call(target, self, args)
      if (image.data instanceof Uint8ClampedArray) speckle(image.data)
      return image
    })
  }

  const heard = new WeakMap()
  const drift = 1 + ((cfg.seed % 997) + 1) * 1e-9 * 60
  const detune = samples => {
    for (let i = cfg.seed % 13; i < samples.length; i += 13) samples[i] *= drift
  }
  const channelOf = g.AudioBuffer && AudioBuffer.prototype.getChannelData
  const touch = (buffer, channel) => {
    const done = heard.get(buffer) ?? new Set()
    if (done.has(channel)) return
    done.add(channel)
    heard.set(buffer, done)
    detune(call(channelOf, buffer, [channel]))
  }
  onCall(proto('AudioBuffer'), 'getChannelData', (target, self, args) => {
    const samples = call(target, self, args)
    touch(self, args[0] >>> 0)
    return samples
  })
  onCall(proto('AudioBuffer'), 'copyFromChannel', (target, self, args) => {
    if (self instanceof AudioBuffer && (args[1] >>> 0) < self.numberOfChannels) touch(self, args[1] >>> 0)
    return call(target, self, args)
  })
  for (const name of ['getFloatFrequencyData', 'getFloatTimeDomainData']) {
    onCall(proto('AnalyserNode'), name, (target, self, args) => {
      call(target, self, args)
      detune(args[0])
    })
  }
}
