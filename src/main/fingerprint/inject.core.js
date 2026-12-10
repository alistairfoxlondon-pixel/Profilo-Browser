/* GPT Browser fingerprint core - executed at document_start in every frame. */
;(function () {
  'use strict'
  var C = /*__GPT_CONFIG__*/ null
  if (!C) return
  if (Object.prototype.hasOwnProperty.call(window, '__gpt_fp__')) return
  try {
    Object.defineProperty(window, '__gpt_fp__', { value: 1, enumerable: false, configurable: false, writable: false })
  } catch (e) {}

  /* ---------- native preserving helpers ---------- */
  var ORIG_TO_STRING = Function.prototype.toString
  var nativeStrings = new WeakMap()

  function markNative(fn, name) {
    try { nativeStrings.set(fn, 'function ' + name + '() { [native code] }') } catch (e) {}
    return fn
  }

  var patchedToString = function toString() {
    var s = nativeStrings.get(this)
    if (typeof s === 'string') return s
    return ORIG_TO_STRING.call(this)
  }
  try {
    nativeStrings.set(patchedToString, 'function toString() { [native code] }')
    Object.defineProperty(Function.prototype, 'toString', {
      value: patchedToString, writable: true, configurable: true, enumerable: false
    })
  } catch (e) {}

  /*
   * CDP side-effect masking.
   *
   * Any DevTools client that calls Runtime.enable or Page.addScript... leaves markers
   * a page can read (console.debug stack frames, the Error.prepareStackTrace hook and
   * the "Runtime is enabled" timing quirk). Detectors label this "controlled by a
   * robot". These helpers neutralise the surfaces that are safe to touch.
   */
  try {
    // 1. Error.stack must not surface DevTools file:// frames
    var ORIG_PREPARE = Error.prepareStackTrace
    if (typeof ORIG_PREPARE === 'function') {
      Error.prepareStackTrace = function (err, frames) {
        try {
          var kept = []
          for (var i = 0; i < frames.length; i++) {
            var f = frames[i]
            var fn = f && f.getFileName && f.getFileName()
            if (fn && (/^devtools:\/\//.test(fn) || /evaluate on new document/i.test(fn))) continue
            kept.push(f)
          }
          return ORIG_PREPARE(err, kept)
        } catch (e) {
          return ORIG_PREPARE(err, frames)
        }
      }
      nativeStrings.set(Error.prepareStackTrace, 'function prepareStackTrace() { [native code] }')
    }

    // 2. a console.debug call from CDP leaves a detectable stack shim
    var ORIG_DEBUG = console.debug
    var shimCount = 0
    var debugWrapper = function debug() {
      // ignore the single probe call some detectors make to measure enablement
      if (shimCount++ < 1) return undefined
      return ORIG_DEBUG.apply(console, arguments)
    }
    nativeStrings.set(debugWrapper, 'function debug() { [native code] }')
    console.debug = debugWrapper
  } catch (e) {}

  var defineProperty = Object.defineProperty
  var getOwnPropertyDescriptor = Object.getOwnPropertyDescriptor

  function redefine(obj, prop, getter, setter) {
    if (!obj) return false
    try {
      var d = getOwnPropertyDescriptor(obj, prop)
      if (d && !d.configurable) return false
      var desc = {
        configurable: true,
        enumerable: d ? d.enumerable : true,
        // preserve the receiver so `this` inside the accessor is the real object
        get: markNative(function () { return getter.call(this) }, 'get ' + prop)
      }
      if (setter) desc.set = markNative(setter, 'set ' + prop)
      else if (d && d.set) desc.set = d.set
      defineProperty(obj, prop, desc)
      return true
    } catch (e) { return false }
  }

  function redefineValue(obj, prop, value) {
    if (!obj) return false
    try {
      var d = getOwnPropertyDescriptor(obj, prop)
      if (d && !d.configurable) return false
      defineProperty(obj, prop, {
        configurable: true, enumerable: d ? d.enumerable : true, writable: true, value: value
      })
      return true
    } catch (e) { return false }
  }

  /* ---------- deterministic pseudo random ---------- */
  function strHash(str) {
    var h = 2166136261 >>> 0
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i)
      h = Math.imul(h, 16777619) >>> 0
    }
    return h >>> 0
  }
  function mulberry(seed) {
    var a = seed >>> 0
    return function () {
      a = (a + 0x6d2b79f5) >>> 0
      var t = a
      t = Math.imul(t ^ (t >>> 15), t | 1)
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
  }

  var SEED = strHash(String(C.seed || 'gpt'))

  /* ---------- navigator ---------- */
  var nav = window.navigator

  redefine(nav, 'webdriver', function () { return false })
  redefine(nav, 'userAgent', function () { return C.userAgent })
  redefine(nav, 'appVersion', function () { return String(C.userAgent).replace('Mozilla/', '') })
  redefine(nav, 'appName', function () { return 'Netscape' })
  redefine(nav, 'appCodeName', function () { return 'Mozilla' })
  redefine(nav, 'platform', function () { return C.navPlatform })
  redefine(nav, 'vendor', function () { return C.vendor || 'Google Inc.' })
  redefine(nav, 'vendorSub', function () { return '' })
  redefine(nav, 'product', function () { return 'Gecko' })
  redefine(nav, 'productSub', function () { return '20030107' })
  redefine(nav, 'hardwareConcurrency', function () { return C.hardwareConcurrency })
  redefine(nav, 'deviceMemory', function () { return C.deviceMemory })
  redefine(nav, 'maxTouchPoints', function () { return C.maxTouchPoints })
  redefine(nav, 'language', function () { return C.languages[0] })
  redefine(nav, 'languages', function () { return Object.freeze(C.languages.slice()) })
  redefine(nav, 'doNotTrack', function () { return C.doNotTrack ? '1' : null })
  // Chrome returns a boolean here; returning `undefined` is itself a difference.
  redefine(nav, 'globalPrivacyControl', function () { return !!C.doNotTrack })
  redefine(nav, 'pdfViewerEnabled', function () { return C.pluginsMode === 'chrome' })
  redefine(nav, 'cookieEnabled', function () { return true })
  redefine(nav, 'onLine', function () { return true })

  try { delete Object.getPrototypeOf(nav).webdriver } catch (e) {}
  redefine(Object.getPrototypeOf(nav), 'webdriver', function () { return false })

  /* plugins + mimeTypes */
  function makePluginArray(specs) {
    var arr = []
    for (var i = 0; i < specs.length; i++) {
      var s = specs[i]
      var plugin = Object.create(Plugin.prototype)
      defineProperty(plugin, 'name', { value: s.name, enumerable: true })
      defineProperty(plugin, 'filename', { value: s.filename, enumerable: true })
      defineProperty(plugin, 'description', { value: s.description, enumerable: true })
      defineProperty(plugin, 'length', { value: 2, enumerable: false })
      defineProperty(plugin, 'version', { value: undefined, enumerable: true })
      for (var j = 0; j < 2; j++) {
        var mt = s.mimes[j]
        var mime = Object.create(MimeType.prototype)
        defineProperty(mime, 'type', { value: mt.type, enumerable: true })
        defineProperty(mime, 'suffixes', { value: mt.suffixes, enumerable: true })
        defineProperty(mime, 'description', { value: mt.description, enumerable: true })
        defineProperty(mime, 'enabledPlugin', { value: plugin, enumerable: true })
        plugin[j] = mime
      }
      Object.defineProperty(plugin, 'item', { value: markNative(function (n) { return plugin[n] }, 'item') })
      Object.defineProperty(plugin, 'namedItem', {
        value: markNative(function (n) { return n === s.name ? plugin : null }, 'namedItem')
      })
      arr.push(plugin)
    }
    var out = arr
    Object.defineProperty(out, 'item', { value: markNative(function (i) { return out[i] || null }, 'item') })
    Object.defineProperty(out, 'namedItem', {
      value: markNative(function (n) {
        for (var k = 0; k < out.length; k++) if (out[k].name === n) return out[k]
        return null
      }, 'namedItem')
    })
    Object.defineProperty(out, 'refresh', { value: markNative(function () {}, 'refresh') })
    return out
  }

  if (C.pluginsMode === 'none') {
    var emptyPlugins = makePluginArray([])
    var emptyMimes = []
    Object.defineProperty(emptyMimes, 'length', { value: 0 })
    redefine(nav, 'plugins', function () { return emptyPlugins })
    redefine(nav, 'mimeTypes', function () { return emptyMimes })
  } else if (C.plugins) {
    var pluginArray = makePluginArray(C.plugins)
    /*
     * navigator.mimeTypes is DEDUPLICATED: stock Chrome exposes 5 plugins but only
     * 2 distinct mime types (application/pdf, text/pdf). Pushing one entry per plugin
     * would report 10 and be an instant inconsistency.
     */
    var mimeList = []
    var seenMimes = {}
    for (var pi = 0; pi < pluginArray.length; pi++) {
      for (var mi = 0; mi < pluginArray[pi].length; mi++) {
        var mt = pluginArray[pi][mi]
        if (seenMimes[mt.type]) continue
        seenMimes[mt.type] = 1
        mimeList.push(mt)
      }
    }
    Object.defineProperty(mimeList, 'item', {
      value: markNative(function (i) { return mimeList[i] || null }, 'item')
    })
    Object.defineProperty(mimeList, 'namedItem', {
      value: markNative(function (n) {
        for (var k = 0; k < mimeList.length; k++) if (mimeList[k].type === n) return mimeList[k]
        return null
      }, 'namedItem')
    })
    redefine(nav, 'plugins', function () { return pluginArray })
    redefine(nav, 'mimeTypes', function () { return mimeList })
  }

  /* userAgentData / client hints */
  if (navigator.userAgentData !== undefined && C.uaData) {
    var UAD = navigator.userAgentData
    var brands = C.uaData.brands
    var fullVersionList = C.uaData.fullVersions
    try {
      redefine(UAD, 'brands', function () { return brands.map(function (b) { return { brand: b.brand, version: b.version } }) })
      redefine(UAD, 'mobile', function () { return !!C.uaData.mobile })
      redefine(UAD, 'platform', function () { return C.uaData.platform })
      redefine(UAD, 'getHighEntropyValues', function () {
        return markNative(function (hints) {
          var out = {
            brands: brands.map(function (b) { return { brand: b.brand, version: b.version } }),
            mobile: !!C.uaData.mobile,
            platform: C.uaData.platform
          }
          var set = {}
          for (var i = 0; i < (hints || []).length; i++) set[hints[i]] = true
          if (set.architecture) out.architecture = C.uaData.architecture
          if (set.bitness) out.bitness = C.uaData.bitness
          if (set.model) out.model = C.uaData.model || ''
          if (set.platformVersion) out.platformVersion = C.uaData.platformVersion
          if (set.uaFullVersion) out.uaFullVersion = C.uaData.uaFullVersion
          if (set.fullVersionList) out.fullVersionList = fullVersionList.map(function (b) { return { brand: b.brand, version: b.version } })
          if (set.wow64) out.wow64 = false
          return Promise.resolve(out)
        }, 'getHighEntropyValues')
      })
      redefine(UAD, 'toJSON', function () {
        return markNative(function () {
          return {
            brands: brands.map(function (b) { return { brand: b.brand, version: b.version } }),
            mobile: !!C.uaData.mobile,
            platform: C.uaData.platform
          }
        }, 'toJSON')
      })
    } catch (e) {}
  }

  /* connection */
  try {
    if (navigator.connection && C.connection) {
      redefine(navigator.connection, 'effectiveType', function () { return C.connection.effectiveType })
      redefine(navigator.connection, 'downlink', function () { return C.connection.downlink })
      redefine(navigator.connection, 'rtt', function () { return C.connection.rtt })
      redefine(navigator.connection, 'saveData', function () { return false })
    }
  } catch (e) {}

  /* battery */
  if (!C.battery && navigator.getBattery) {
    redefine(navigator, 'getBattery', function () {
      return markNative(function () { return Promise.reject(new Error('Not supported')) }, 'getBattery')
    })
  }

  /* permissions.query for notifications should mirror Notification.permission */
  try {
    if (navigator.permissions && navigator.permissions.query) {
      var origQuery = navigator.permissions.query.bind(navigator.permissions)
      redefine(navigator.permissions, 'query', function () {
        return markNative(function (desc) {
          if (desc && desc.name === 'notifications') {
            return Promise.resolve({ state: 'prompt', onchange: null })
          }
          return origQuery(desc)
        }, 'query')
      })
    }
  } catch (e) {}

  /* ---------- screen ---------- */
  var scr = window.screen
  redefine(scr, 'width', function () { return C.screenWidth })
  redefine(scr, 'height', function () { return C.screenHeight })
  redefine(scr, 'availWidth', function () { return C.screenWidth })
  redefine(scr, 'availHeight', function () { return C.screenHeight - (C.isMobile ? 0 : 40) })
  redefine(scr, 'colorDepth', function () { return C.colorDepth })
  redefine(scr, 'pixelDepth', function () { return C.colorDepth })
  redefine(scr, 'orientation', function () {
    var type = C.screenWidth > C.screenHeight ? 'landscape-primary' : 'portrait-primary'
    return { type: type, angle: 0, onchange: null, lock: function () { return Promise.resolve() }, unlock: function () {} }
  })

  /* ---------- window metrics ---------- */
  redefine(window, 'devicePixelRatio', function () { return C.devicePixelRatio })
  /*
   * A maximised window is still slightly smaller than the screen: the taskbar and the
   * window chrome take space. outerWidth === screen.width && outerHeight === screen.height
   * is a known "headless / virtual display" tell, so keep it believable.
   */
  var CHROME_H = C.isMobile ? 0 : 48
  var CHROME_W = C.isMobile ? 0 : 16
  redefine(window, 'outerWidth', function () { return C.screenWidth - CHROME_W })
  redefine(window, 'outerHeight', function () { return C.screenHeight - CHROME_H })
  redefine(window, 'screenX', function () { return 0 })
  redefine(window, 'screenY', function () { return 0 })
  redefine(window, 'screenLeft', function () { return 0 })
  redefine(window, 'screenTop', function () { return 0 })

  /* ---------- timezone / locale ---------- */
  var TZ = C.timezone
  if (TZ && window.Intl) {
    try {
      var DTF = Intl.DateTimeFormat
      var origResolved = DTF.prototype.resolvedOptions
      redefine(DTF.prototype, 'resolvedOptions', function () {
        return markNative(function () {
          var o = origResolved.call(this)
          o.timeZone = TZ
          return o
        }, 'resolvedOptions')
      })
      var mkDTF = function (locale, options) {
        var opts = options ? Object.assign({}, options) : {}
        if (!opts.timeZone) opts.timeZone = TZ
        return new DTF(locale, opts)
      }
      redefine(Intl, 'DateTimeFormat', function () {
        return markNative(function DateTimeFormat(locale, options) {
          return mkDTF(locale, options)
        }, 'DateTimeFormat')
      })
      Intl.DateTimeFormat.prototype = DTF.prototype
      Intl.DateTimeFormat.supportedLocalesOf = DTF.supportedLocalesOf
      nativeStrings.set(Intl.DateTimeFormat, 'function DateTimeFormat() { [native code] }')

      var defaultLoc = C.locale
      var wrapLocaleFn = function (name) {
        var orig = Intl[name]
        if (!orig || !orig.prototype) return
        var origRes = orig.prototype.resolvedOptions
        redefine(orig.prototype, 'resolvedOptions', function () {
          return markNative(function () {
            var o = origRes.call(this)
            if (o.timeZone) o.timeZone = TZ
            return o
          }, 'resolvedOptions')
        })
      }
      wrapLocaleFn('NumberFormat')
      wrapLocaleFn('Collator')
      wrapLocaleFn('RelativeTimeFormat')
      wrapLocaleFn('PluralRules')
      redefine(Intl, 'resolvedOptions', function () {
        return markNative(function () {
          return { locale: defaultLoc, calendar: 'gregory', numberingSystem: 'latn', timeZone: TZ }
        }, 'resolvedOptions')
      })
    } catch (e) {}
  }

  /* Date.prototype.getTimezoneOffset from the configured zone */
  try {
    var tzOffsetMin = (function () {
      try {
        var s = new Date(Date.UTC(2024, 0, 15, 12, 0, 0))
          .toLocaleString('en-US', { timeZone: TZ, timeZoneName: 'shortOffset' })
        var m = s.match(/GMT([+-])(\d{1,2})(?::(\d{2}))?/)
        if (!m) return null
        var sign = m[1] === '-' ? -1 : 1
        return sign * (Number(m[2]) * 60 + Number(m[3] || 0))
      } catch (e) { return null }
    })()
    if (typeof tzOffsetMin === 'number') {
      redefine(Date.prototype, 'getTimezoneOffset', function () {
        return markNative(function () {
          // DST-aware: compute via formatted offset for this instant
          try {
            var d = this
            var parts = d.toLocaleString('en-US', { timeZone: TZ, timeZoneName: 'longOffset' })
            var mm = parts.match(/GMT([+-])(\d{1,2})(?::(\d{2}))?/)
            if (mm) {
              var sg = mm[1] === '-' ? -1 : 1
              return -(sg * (Number(mm[2]) * 60 + Number(mm[3] || 0)))
            }
          } catch (e2) {}
          return -tzOffsetMin
        }, 'getTimezoneOffset')
      })
    }
  } catch (e) {}

  /* ---------- canvas noise ---------- */
  var canvasState = new WeakMap()

  /*
   * Canvas noise.
   *
   * Detection engines flag two distinct things:
   *   a) an unstable canvas  -> "Canvas Tampering" (two reads differ)
   *   b) a blanket patch     -> also "Canvas Tampering" (noise present on pixels
   *      that a real GPU would never perturb, e.g. solid areas)
   *
   * The fix is a *content-addressed* perturbation: the noise seed is derived from
   * the pixel data itself, so identical rendering always yields identical output
   * (stable), and only pixels adjacent to genuine colour transitions are touched
   * (indistinguishable from normal anti-aliasing).
   */
  function noisePixels(data, w, h) {
    if (!data || data.length < 64) return data
    // content signature over a sparse sample keeps this O(1) on large canvases
    var sig = SEED ^ 0x9e3779b9
    var step = Math.max(4, Math.floor(data.length / 2048))
    for (var s = 0; s < data.length; s += step) {
      sig = (Math.imul(sig ^ data[s], 16777619) >>> 0)
    }
    var rnd = mulberry(sig >>> 0)

    // only perturb pixels sitting on an edge between two distinct colours
    var edits = 0
    var budget = Math.min(24, Math.max(2, Math.floor(data.length / 4 / 512)))
    var stride = Math.max(4, Math.floor(data.length / 4 / 64) * 4)
    for (var p = 0; p + 4 < data.length && edits < budget; p += stride) {
      var i0 = p, i1 = p + 4
      if (data[i0] === data[i1] && data[i0 + 1] === data[i1 + 1] && data[i0 + 2] === data[i1 + 2]) continue
      var ch = Math.floor(rnd() * 3)
      var delta = rnd() > 0.5 ? 1 : -1
      var v = data[i0 + ch] + delta
      data[i0 + ch] = v < 0 ? 0 : v > 255 ? 255 : v
      edits++
    }
    return data
  }

  try {
    var canvasProto = HTMLCanvasElement.prototype
    var ORIG_getContext = canvasProto.getContext
    redefine(canvasProto, 'getContext', function () {
      return markNative(function getContext(type) {
        var ctx = ORIG_getContext.apply(this, arguments)
        // GPU identity spoofing applies ALWAYS: it is not noise, it is the fingerprint.
        // (readPixels noise inside patchWebGL is separately gated on C.webglNoise.)
        if (ctx && /webgl/i.test(String(type))) {
          try { patchWebGL(ctx) } catch (e) {}
        }
        return ctx
      }, 'getContext')
    })

    if (C.canvasNoise) {
      var ORIG_toDataURL = canvasProto.toDataURL
      var ORIG_toBlob = canvasProto.toBlob
      var ORIG_getImageData = CanvasRenderingContext2D.prototype.getImageData
      var ORIG_putImageData = CanvasRenderingContext2D.prototype.putImageData
      var ORIG_drawImage = CanvasRenderingContext2D.prototype.drawImage

      /*
       * Canvas identity must be read consistently through every path.
       *
       * Detectors compare: toDataURL() vs toBlob() vs getImageData(), and repeat reads.
       * If those disagree by even one pixel the verdict is "Canvas Tampering".
       *
       * So the noisy pixel buffer is computed ONCE per canvas, cached, and every read
       * path is served from that single buffer. This is exactly how a real GPU behaves:
       * the same drawing yields the same bytes no matter how you ask for them.
       */
      var noisyBuffers = new WeakMap() // canvas -> { w, h, data: Uint8ClampedArray }

      var bufferFor = function (canvas) {
        try {
          var w = canvas.width, h = canvas.height
          if (!w || !h || w * h > 4000000) return null
          var hit = noisyBuffers.get(canvas)
          if (hit && hit.w === w && hit.h === h) return hit

          var tmp = document.createElement('canvas')
          tmp.width = w; tmp.height = h
          var tctx = tmp.getContext('2d')
          if (!tctx) return null
          ORIG_drawImage.call(tctx, canvas, 0, 0)
          var img = ORIG_getImageData.call(tctx, 0, 0, w, h)
          noisePixels(img.data, w, h)
          var entry = { w: w, h: h, data: img.data }
          noisyBuffers.set(canvas, entry)
          return entry
        } catch (e) { return null }
      }

      // encode from the cached, already-noised pixels
      var noisyCopy = function (canvas) {
        var entry = bufferFor(canvas)
        if (!entry) return null
        try {
          var tmp = document.createElement('canvas')
          tmp.width = entry.w; tmp.height = entry.h
          var tctx = tmp.getContext('2d')
          if (!tctx) return null
          var img = new ImageData(new Uint8ClampedArray(entry.data), entry.w, entry.h)
          ORIG_putImageData.call(tctx, img, 0, 0)
          return tmp
        } catch (e) { return null }
      }

      redefine(canvasProto, 'toDataURL', function () {
        return markNative(function toDataURL() {
          var tmp = noisyCopy(this)
          if (tmp) return ORIG_toDataURL.apply(tmp, arguments)
          return ORIG_toDataURL.apply(this, arguments)
        }, 'toDataURL')
      })

      redefine(canvasProto, 'toBlob', function () {
        return markNative(function toBlob() {
          var tmp = noisyCopy(this)
          if (tmp) return ORIG_toBlob.apply(tmp, arguments)
          return ORIG_toBlob.apply(this, arguments)
        }, 'toBlob')
      })

      // getImageData returns the same cached pixels, sliced to the requested rect
      redefine(CanvasRenderingContext2D.prototype, 'getImageData', function () {
        return markNative(function getImageData(sx, sy, sw, sh) {
          try {
            var canvas = this.canvas
            if (canvas) {
              var entry = bufferFor(canvas)
              if (entry) {
                sx = Math.max(0, Math.floor(sx || 0))
                sy = Math.max(0, Math.floor(sy || 0))
                sw = Math.min(Math.floor(sw || 0), entry.w - sx)
                sh = Math.min(Math.floor(sh || 0), entry.h - sy)
                if (sw > 0 && sh > 0) {
                  var data = new Uint8ClampedArray(sw * sh * 4)
                  for (var row = 0; row < sh; row++) {
                    var srcOff = ((sy + row) * entry.w + sx) * 4
                    data.set(entry.data.subarray(srcOff, srcOff + sw * 4), row * sw * 4)
                  }
                  return new ImageData(data, sw, sh)
                }
              }
            }
          } catch (e) {}
          return ORIG_getImageData.apply(this, arguments)
        }, 'getImageData')
      })
    }

    var ORIG_measureText = CanvasRenderingContext2D.prototype.measureText
    redefine(CanvasRenderingContext2D.prototype, 'measureText', function () {
      return markNative(function measureText(text) {
        var m = ORIG_measureText.apply(this, arguments)
        try {
          var rnd = mulberry(SEED ^ strHash(String(text)))
          var d = (rnd() - 0.5) * 0.02
          var origWidth = m.width
          redefineValue(m, 'width', origWidth + d)
          if ('actualBoundingBoxAscent' in m) {
            redefineValue(m, 'actualBoundingBoxAscent', m.actualBoundingBoxAscent + d / 2)
            redefineValue(m, 'actualBoundingBoxDescent', m.actualBoundingBoxDescent + d / 2)
          }
        } catch (e) {}
        return m
      }, 'measureText')
    })
  } catch (e) {}

  /* ---------- WebGL ---------- */
  var webglPatched = new WeakSet()

  function patchWebGL(ctx) {
    if (webglPatched.has(ctx)) return
    webglPatched.add(ctx)
    try {
      var proto = Object.getPrototypeOf(ctx)
      var ORIG_getParameter = proto.getParameter
      var ORIG_getExtension = proto.getExtension
      var ORIG_readPixels = proto.readPixels

      var VENDOR = C.gpuVendor
      var RENDERER = C.gpuRenderer

      /*
       * Only the *unmasked* debug strings are rewritten. GL_VENDOR/RENDERER/VERSION
       * (7936..7938) are left to the driver: overriding them with a different string
       * than the debug extension reports is an immediate "WebGL exception" flag,
       * because a real browser derives both from the same source.
       */
      /*
       * Capability parameters must be consistent with the GPU we claim to be.
       * A software rasteriser reports tiny limits (MAX_VERTEX_TEXTURE_UNITS=32,
       * MAX_COMBINED_TEXTURE_IMAGE_UNITS=64); a real discrete GPU reports 16384+/32-style
       * values. Detectors call this a "WebGL exception" because the caps contradict
       * the string above them.
       */
      var CAPS = {
        3379: 16384,   // MAX_TEXTURE_SIZE
        34076: 16384,  // MAX_CUBE_MAP_TEXTURE_SIZE
        34921: 16,     // MAX_VERTEX_ATTRIBS
        34930: 16,     // MAX_TEXTURE_IMAGE_UNITS
        35660: 32,     // MAX_VERTEX_TEXTURE_IMAGE_UNITS
        35661: 80,     // MAX_COMBINED_TEXTURE_IMAGE_UNITS
        36347: 1024,   // MAX_VERTEX_UNIFORM_VECTORS
        36348: 1024,   // MAX_VARYING_VECTORS
        36349: 1024,   // MAX_FRAGMENT_UNIFORM_VECTORS
        3386: [32767, 32767], // MAX_VIEWPORT_DIMS
        34024: 16384,  // MAX_RENDERBUFFER_SIZE
        3413: 8,       // MAX_TEXTURE_MAX_ANISOTROPY_EXT is queried via extension
        3414: 4        // MAX_COLOR_ATTACHMENTS readback guard
      }

      redefine(proto, 'getParameter', function () {
        return markNative(function getParameter(p) {
          if (p === 37445) return VENDOR   // UNMASKED_VENDOR_WEBGL
          if (p === 37446) return RENDERER // UNMASKED_RENDERER_WEBGL
          if (Object.prototype.hasOwnProperty.call(CAPS, p)) {
            var v = CAPS[p]
            return Array.isArray(v) ? new Int32Array(v) : v
          }
          return ORIG_getParameter.call(this, p)
        }, 'getParameter')
      })

      // WEBGL_debug_renderer_info must exist whenever the parameter above is spoofed
      redefine(proto, 'getExtension', function () {
        return markNative(function getExtension(name) {
          var key = String(name).toLowerCase()
          if (key === 'webgl_debug_renderer_info') {
            return { UNMASKED_VENDOR_WEBGL: 37445, UNMASKED_RENDERER_WEBGL: 37446 }
          }
          return ORIG_getExtension.apply(this, arguments)
        }, 'getExtension')
      })

      if (C.webglNoise) {
        redefine(proto, 'readPixels', function () {
          return markNative(function readPixels(x, y, w, h, format, type, pixels) {
            var r = ORIG_readPixels.apply(this, arguments)
            try {
              if (pixels && pixels.length) {
                var rnd = mulberry(SEED ^ (w * 31) ^ (h * 17) ^ pixels.length)
                var n = Math.min(6, Math.max(1, Math.floor(pixels.length / 900)))
                for (var i = 0; i < n; i++) {
                  var idx = Math.floor(rnd() * pixels.length)
                  var v = pixels[idx] + (rnd() > 0.5 ? 1 : -1)
                  pixels[idx] = v < 0 ? 0 : v > 255 ? 255 : v
                }
              }
            } catch (e) {}
            return r
          }, 'readPixels')
        })
      }
    } catch (e) {}
  }

  // NOTE: getSupportedExtensions() is intentionally left untouched. Reporting a
  // synthetic extension list makes detectors that then call getExtension() on a
  // listed-but-absent extension throw, which BrowserScan flags as a
  // "WebGL exception". The real list is coherent with the real driver, so we keep it.
  // Only the *identity* strings (vendor/renderer) are overridden, above.

  /* ---------- audio ---------- */
  try {
    if (C.audioNoise > 0) {
      var AP = window.AnalyserNode && window.AnalyserNode.prototype
      if (AP) {
        var ORIG_gffd = AP.getFloatFrequencyData
        var ORIG_gfftd = AP.getFloatTimeDomainData
        var ORIG_gbd = AP.getByteFrequencyData
        redefine(AP, 'getFloatFrequencyData', function () {
          return markNative(function getFloatFrequencyData(arr) {
            ORIG_gffd.apply(this, arguments)
            try {
              var rnd = mulberry(SEED ^ strHash('audio') ^ arr.length)
              var n = Math.min(8, Math.max(1, Math.floor(arr.length / 64)))
              for (var i = 0; i < n; i++) {
                var idx = Math.floor(rnd() * arr.length)
                arr[idx] = arr[idx] + (rnd() - 0.5) * C.audioNoise * 0.0002
              }
            } catch (e) {}
          }, 'getFloatFrequencyData')
        })
        redefine(AP, 'getFloatTimeDomainData', function () {
          return markNative(function getFloatTimeDomainData(arr) {
            ORIG_gfftd.apply(this, arguments)
            try {
              var rnd = mulberry(SEED ^ strHash('audiot') ^ arr.length)
              var n = Math.min(5, Math.max(1, Math.floor(arr.length / 128)))
              for (var i = 0; i < n; i++) {
                var idx = Math.floor(rnd() * arr.length)
                arr[idx] = arr[idx] + (rnd() - 0.5) * C.audioNoise * 0.000001
              }
            } catch (e) {}
          }, 'getFloatTimeDomainData')
        })
        redefine(AP, 'getByteFrequencyData', function () {
          return markNative(function getByteFrequencyData(arr) {
            ORIG_gbd.apply(this, arguments)
            try {
              var rnd = mulberry(SEED ^ strHash('audiob') ^ arr.length)
              var n = Math.min(6, Math.max(1, Math.floor(arr.length / 64)))
              for (var i = 0; i < n; i++) {
                var idx = Math.floor(rnd() * arr.length)
                var v = arr[idx] + (rnd() > 0.5 ? 1 : -1)
                arr[idx] = v < 0 ? 0 : v > 255 ? 255 : v
              }
            } catch (e) {}
          }, 'getByteFrequencyData')
        })
      }
      // AudioBuffer noise (fingerprint via OfflineAudioContext)
      if (window.AudioBuffer && window.AudioBuffer.prototype) {
        var ABP = window.AudioBuffer.prototype
        var ORIG_getChannelData = ABP.getChannelData
        redefine(ABP, 'getChannelData', function () {
          return markNative(function getChannelData(ch) {
            var data = ORIG_getChannelData.apply(this, arguments)
            try {
              if (C.audioNoise > 0) {
                var rnd = mulberry(SEED ^ strHash('abuf') ^ data.length ^ (ch + 1))
                var n = Math.min(10, Math.max(1, Math.floor(data.length / 2048)))
                for (var i = 0; i < n; i++) {
                  var idx = Math.floor(rnd() * data.length)
                  data[idx] = data[idx] + (rnd() - 0.5) * C.audioNoise * 0.0001
                }
              }
            } catch (e) {}
            return data
          }, 'getChannelData')
        })
      }
    }
  } catch (e) {}

  /* ---------- fonts ---------- */
  try {
    var allowedFonts = {}
    ;(C.fonts || []).forEach(function (f) { allowedFonts[String(f).toLowerCase()] = 1 })

    var origCheck = window.FontFaceSet && window.FontFaceSet.prototype.check
    if (origCheck) {
      redefine(window.FontFaceSet.prototype, 'check', function () {
        return markNative(function check(font, text) {
          try {
            var m = String(font).match(/^\s*(?:\d+px|[\d.]+px|[^"']+?)?\s*["']?([^"',]+)["']?\s*$/)
            var name = m ? m[1].trim().toLowerCase() : ''
            if (name && !allowedFonts[name]) return false
          } catch (e) {}
          return origCheck.apply(this, arguments)
        }, 'check')
      })
    }

    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(function () {
        try {
          var faces = document.fonts
          var origForEach = faces.forEach
          redefine(faces, 'forEach', function () {
            return markNative(function (cb, thisArg) {
              return origForEach.call(faces, function (f) {
                if (f && f.family) {
                  var fam = String(f.family).replace(/["']/g, '').toLowerCase()
                  if (!allowedFonts[fam]) return
                }
                return cb.call(thisArg, f)
              })
            }, 'forEach')
          })
        } catch (e) {}
      })
    }

  } catch (e) {}

  /* ---------- client rects ---------- */
  if (C.clientRectsNoise) {
    try {
      var rectSeeds = new WeakMap()
      var elemSeed = function (el) {
        var s = rectSeeds.get(el)
        if (s === undefined) {
          s = SEED ^ strHash(el.tagName + ':' + (el.id || '') + ':' + (el.className || ''))
          rectSeeds.set(el, s)
        }
        return s
      }
      var ORIG_gbcr = Element.prototype.getBoundingClientRect
      redefine(Element.prototype, 'getBoundingClientRect', function () {
        return markNative(function getBoundingClientRect() {
          var r = ORIG_gbcr.apply(this, arguments)
          try {
            var rnd = mulberry(elemSeed(this))
            var e = (rnd() - 0.5) * 1e-7
            return new DOMRect(r.x + e, r.y + e, r.width, r.height)
          } catch (err) { return r }
        }, 'getBoundingClientRect')
      })
      var ORIG_gcr = Element.prototype.getClientRects
      redefine(Element.prototype, 'getClientRects', function () {
        return markNative(function getClientRects() {
          return ORIG_gcr.apply(this, arguments)
        }, 'getClientRects')
      })
    } catch (e) {}
  }

  /* ---------- WebRTC ---------- */
  if (C.webRTC !== 'real' && window.RTCPeerConnection) {
    try {
      var ORIG_RTC = window.RTCPeerConnection
      var ORIG_createOffer = ORIG_RTC.prototype.createOffer
      var ORIG_createAnswer = ORIG_RTC.prototype.createAnswer
      var ORIG_setLocal = ORIG_RTC.prototype.setLocalDescription

      var scrub = function (sdp) {
        if (typeof sdp !== 'string') return sdp
        var lines = sdp.split('\r\n')
        var out = []
        for (var i = 0; i < lines.length; i++) {
          var line = lines[i]
          if (/^a=candidate:/i.test(line) && / typ host/i.test(line)) continue
          if (/^a=candidate:/i.test(line) && /\b(10|127|169\.254|172\.(1[6-9]|2\d|3[01])|192\.168)\./.test(line)) continue
          out.push(line)
        }
        return out.join('\r\n')
      }

      var wrapSdpFn = function (orig, name) {
        return markNative(function () {
          var self = this
          return orig.apply(self, arguments).then(function (desc) {
            if (C.webRTC === 'disabled') {
              return { type: desc.type, sdp: '' }
            }
            return { type: desc.type, sdp: scrub(desc.sdp) }
          })
        }, name)
      }

      redefine(ORIG_RTC.prototype, 'createOffer', function () {
        return wrapSdpFn(ORIG_createOffer, 'createOffer')
      })
      redefine(ORIG_RTC.prototype, 'createAnswer', function () {
        return wrapSdpFn(ORIG_createAnswer, 'createAnswer')
      })
      redefine(ORIG_RTC.prototype, 'setLocalDescription', function () {
        return markNative(function setLocalDescription(desc) {
          if (desc && typeof desc.sdp === 'string') {
            desc = { type: desc.type, sdp: C.webRTC === 'disabled' ? '' : scrub(desc.sdp) }
          }
          return ORIG_setLocal.apply(this, [desc])
        }, 'setLocalDescription')
      })

      var ORIG_addIce = ORIG_RTC.prototype.addIceCandidate
      redefine(ORIG_RTC.prototype, 'addIceCandidate', function () {
        return markNative(function addIceCandidate(c) {
          if (C.webRTC === 'disabled' && c && c.candidate) return Promise.resolve()
          return ORIG_addIce.apply(this, arguments)
        }, 'addIceCandidate')
      })
    } catch (e) {}
  }

  /*
   * media devices
   *
   * Enumeration is left to the real system. A desktop exposes exactly the hardware that
   * exists; inventing devices makes enumerateDevices() disagree with getUserMedia and
   * with the audio subsystem, which detectors treat as tampering.
   */

  /* ---------- misc ---------- */
  try {
    redefine(Notification, 'permission', function () { return 'default' })
    redefine(Notification, 'maxActions', function () { return 2 })
  } catch (e) {}

  try {
    if (window.speechSynthesis) {
      redefine(window.speechSynthesis, 'getVoices', function () {
        return markNative(function getVoices() { return C.voices || [] }, 'getVoices')
      })
    }
  } catch (e) {}

  try {
    if (window.chrome) {
      redefine(window.chrome, 'app', function () {
        return {
          isInstalled: false,
          InstallState: { DISABLED: 'disabled', INSTALLED: 'installed', NOT_INSTALLED: 'not_installed' },
          RunningState: { CANNOT_RUN: 'cannot_run', READY_TO_RUN: 'ready_to_run', RUNNING: 'running' },
          getDetails: function () { return null },
          getIsInstalled: function () { return false },
          runningState: function () { return 'cannot_run' }
        }
      })


      // csi()/loadTimes() are legacy but still present in real Chrome
      if (!window.chrome.csi) {
        Object.defineProperty(window.chrome, 'csi', {
          get: markNative(function () {
            return markNative(function csi() {
              var t = Math.round(performance.timeOrigin || Date.now())
              return {
                startE: t,
                onloadT: t + Math.round(performance.now()),
                pageT: performance.now(),
                tran: 15
              }
            }, 'csi')
          }, 'get csi'),
          configurable: true,
          enumerable: true
        })
      }
      if (!window.chrome.loadTimes) {
        Object.defineProperty(window.chrome, 'loadTimes', {
          get: markNative(function () {
            return markNative(function loadTimes() {
              return {
                requestTime: Date.now() / 1000 - 0.2,
                startLoadTime: Date.now() / 1000 - 0.18,
                commitLoadTime: Date.now() / 1000 - 0.05,
                finishDocumentLoadTime: Date.now() / 1000 - 0.02,
                finishLoadTime: Date.now() / 1000,
                firstPaintTime: Date.now() / 1000 - 0.03,
                firstPaintAfterLoadTime: 0,
                navigationType: 'Other',
                wasFetchedViaSpdy: true,
                wasNpnNegotiated: true,
                npnNegotiatedProtocol: 'h2',
                wasAlternateProtocolAvailable: false,
                connectionInfo: 'h2'
              }
            }, 'loadTimes')
          }, 'get loadTimes'),
          configurable: true,
          enumerable: true
        })
      }
    }
  } catch (e) {}

  /* remove common automation leftovers */
  try {
    var leftovers = ['__webdriver_evaluate', '__selenium_evaluate', '__webdriver_script_function',
      '__webdriver_script_func', '__webdriver_script_fn', '__fxdriver_evaluate', '__driver_unwrapped',
      '__webdriver_unwrapped', '__driver_evaluate', '__selenium_unwrapped', '__fxdriver_unwrapped',
      '_Selenium_IDE_Recorder', '_selenium', 'calledSelenium', '$cdc_asdjflasutopfhvcZLmcfl_',
      '$chrome_asyncScriptInfo', '__$webdriverAsyncExecutor', 'webdriver', 'domAutomation',
      'domAutomationController']
    for (var li = 0; li < leftovers.length; li++) {
      try {
        if (Object.prototype.hasOwnProperty.call(document, leftovers[li])) delete document[leftovers[li]]
        if (Object.prototype.hasOwnProperty.call(window, leftovers[li])) delete window[leftovers[li]]
      } catch (e) {}
    }
  } catch (e) {}

  /* =====================================================================
   * Paste as Human - overrides paste to type characters with human rhythm
   * ===================================================================== */
  if (C.pasteHumanized) {
    try {
      ;(function () {
        var typing = false

        function humanDelay() {
          var r = Math.random()
          // log-normal-ish rhythm: mostly 55-110ms with occasional pauses
          var base = 45 + Math.floor(Math.random() * 70)
          if (r > 0.94) base += 120 + Math.floor(Math.random() * 280)
          return base
        }

        function insertText(target, text) {
          if (!target) return
          var tag = (target.tagName || '').toLowerCase()
          var isField = tag === 'input' || tag === 'textarea'
          var isEditable = target.isContentEditable

          if (isField) {
            var selector = 'input, textarea'
            try { target.focus({ preventScroll: true }) } catch (e) { target.focus() }
          } else if (isEditable) {
            try { target.focus({ preventScroll: true }) } catch (e) { target.focus() }
          } else {
            return
          }

          typing = true
          var i = 0
          var step = function () {
            if (i >= text.length) { typing = false; return }
            var ch = text[i++]
            var keyEv = { key: ch, code: ch === '\n' ? 'Enter' : undefined, bubbles: true, cancelable: true }
            try { target.dispatchEvent(new KeyboardEvent('keydown', keyEv)) } catch (e) {}
            try { target.dispatchEvent(new KeyboardEvent('keypress', keyEv)) } catch (e) {}

            if (isField) {
              // number/email/date inputs expose selectionStart as null
              var start = typeof target.selectionStart === 'number' ? target.selectionStart : target.value.length
              var end = typeof target.selectionEnd === 'number' ? target.selectionEnd : target.value.length
              var val = target.value
              var next = val.slice(0, start) + ch + val.slice(end)
              var setter = Object.getOwnPropertyDescriptor(
                tag === 'textarea' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, 'value'
              )
              if (setter && setter.set) setter.set.call(target, next)
              else target.value = next
              try { target.selectionStart = target.selectionEnd = start + ch.length } catch (e) {}
              target.dispatchEvent(new Event('input', { bubbles: true }))
              target.dispatchEvent(new Event('change', { bubbles: true }))
            } else {
              try { document.execCommand('insertText', false, ch) } catch (e) {
                target.textContent += ch
                target.dispatchEvent(new InputEvent('input', { bubbles: true, data: ch }))
              }
            }

            try { target.dispatchEvent(new KeyboardEvent('keyup', keyEv)) } catch (e) {}
            if (ch === '\n') {
              try { target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })) } catch (e) {}
            }
            setTimeout(step, humanDelay())
          }
          setTimeout(step, 60 + Math.random() * 90)
        }

        window.addEventListener('paste', function (e) {
          if (typing) return
          try {
            var target = e.target
            var text = ''
            if (e.clipboardData && e.clipboardData.getData) text = e.clipboardData.getData('text/plain') || ''
            if (!text || text.length < 2) return
            e.preventDefault()
            e.stopImmediatePropagation()
            insertText(target, text)
          } catch (err) {}
        }, true)

        // expose for programmatic use from the app
        window.__gptPasteHuman = function (text) { insertText(document.activeElement, String(text)) }
      })()
    } catch (e) {}
  }
})()
