// Small host surface needed by the original Three renderer and audio systems.
exports.create = function create(wx, screen, host, platform = 'WeChat') {
  const listeners = new Map()
  const born = Date.now()
  let previousViewport
  const positive = n => Number.isFinite(n) && n > 0
  const sameRect = (a, b) => a.top===b.top && a.bottom===b.bottom && a.left===b.left && a.right===b.right
  function viewport(resizeEvent) {
    let info = {}, legacy = {}
    try { if (wx.getWindowInfo) info = wx.getWindowInfo() || {} } catch (_) {}
    if (!positive(info.pixelRatio) || !positive(info.windowWidth) || !positive(info.windowHeight)) {
      try { if (wx.getSystemInfoSync) legacy = wx.getSystemInfoSync() || {} } catch (_) {}
    }
    // Touches, safe areas and resize events all use logical window coordinates.
    // A resize notification can precede the matching values in getWindowInfo.
    const event=resizeEvent || {}, previous=previousViewport || {}
    const width=[event.windowWidth,info.windowWidth,legacy.windowWidth,previous.width,screen.width].find(positive) || 1
    const height=[event.windowHeight,info.windowHeight,legacy.windowHeight,previous.height,screen.height].find(positive) || 1
    const pixelRatio=[info.pixelRatio,legacy.pixelRatio,previous.pixelRatio,host.devicePixelRatio].find(positive) || 1
    let capsule
    try { capsule = wx.getMenuButtonBoundingClientRect() } catch (_) {}
    function valid(r) {
      return r && [r.top,r.bottom,r.left,r.right].every(Number.isFinite) &&
        r.right>r.left && r.bottom>r.top && r.top>=0 && r.left>=0 && r.top<height && r.left<width
    }
    const bounds = r => ({left:r.left,top:r.top,right:Math.min(width,r.right),bottom:Math.min(height,r.bottom)})
    const safe=info.safeArea || legacy.safeArea
    const safeArea=valid(safe) ? bounds(safe) : {left:0,top:Math.min(40,height*.06),right:width,bottom:height}
    if (!valid(capsule)) {
      const top=Math.min(safeArea.top+4,height-32)
      capsule={left:Math.max(width-98,0),right:width-8,top,bottom:top+32}
    } else capsule=bounds(capsule)
    const last=previousViewport
    if (last && last.width===width && last.height===height && last.pixelRatio===pixelRatio &&
        sameRect(last.safeArea,safeArea) && sameRect(last.capsule,capsule)) return last
    previousViewport={width,height,pixelRatio,safeArea,capsule}
    return previousViewport
  }
  function offscreen(type, width, height) {
    let canvas
    if (wx.createOffscreenCanvas) {
      try { canvas = wx.createOffscreenCanvas({ type, width: width || 1, height: height || 1 }) } catch (_) {}
    }
    canvas = canvas || wx.createCanvas()
    if (width && canvas.width !== width) canvas.width = width
    if (height && canvas.height !== height) canvas.height = height
    return canvas
  }
  const performance = { now: () => Date.now() - born }
  let lastFrameAt = -Infinity
  function requestFrame(fn) {
    // In the timer fallback, work done by the previous frame is already part
    // of its 60 Hz interval. Only wait for the time left over.
    const delay = platform === 'TapTap' ? Math.max(0, 1000/60 - (performance.now() - lastFrameAt)) : 33
    return setTimeout(() => { lastFrameAt = performance.now(); fn(lastFrameAt) }, delay)
  }
  const env = {
    viewport, offscreen, performance, wx,
    screen:{width:0,height:0},
    matchMedia: query => ({matches:query.includes('pointer: coarse') || query.includes('hover: none')}),
    navigator: { userAgent:platform+' MiniGame', platform, language:'zh-CN',
      vibrate: () => { if (wx.vibrateShort) wx.vibrateShort({ type:'light', fail(){} }) } },
    document: { documentElement:{}, createElementNS: (_, tag) => tag === 'img' ? wx.createImage() : offscreen('2d'), createElement: tag => tag === 'img' ? wx.createImage() : offscreen('2d') },
    localStorage: {getItem(key) { const v=wx.getStorageSync(key); return v === '' || v == null ? null : String(v) }, setItem(k,v){wx.setStorageSync(k,String(v))}},
    addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type,new Set()); listeners.get(type).add(fn) },
    removeEventListener(type, fn) { if (listeners.has(type)) listeners.get(type).delete(fn) },
    dispatchEvent(event) { for (const fn of listeners.get(event.type) || []) { try { fn(event) } catch(e) { console.warn('设备音效或事件', e) } } },
    requestAnimationFrame: host.requestAnimationFrame ? host.requestAnimationFrame.bind(host) : requestFrame,
    cancelAnimationFrame: host.cancelAnimationFrame ? host.cancelAnimationFrame.bind(host) : clearTimeout
  }
  env.setViewport = function(v) { env.innerWidth = env.screen.width = v.width; env.innerHeight = env.screen.height = v.height; env.devicePixelRatio = v.pixelRatio }
  env.setViewport(viewport())
  if (wx.createWebAudioContext) {
    env.AudioContext = function() {
      return wx.createWebAudioContext()
    }
  }
  return env
}
