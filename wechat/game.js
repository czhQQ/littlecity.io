// Native WeChat mini game entry. The first canvas belongs to the screen.
const runtime = require('./runtime.js')
const screen = wx.createCanvas()
const env = runtime.create(wx, screen, GameGlobal)
GameGlobal.littleCityEnvironment = env
function fail(error) {
  console.error('[Little City]', error)
  wx.hideLoading && wx.hideLoading()
  wx.showModal({
    title: '小镇未能打开',
    content: /WebGL|context|canvas/i.test(String(error)) ?
      '这座小镇需要 WebGL 2。请更新微信，或在支持 WebGL 2 的设备上打开。' :
      '游戏未能完成启动。请关闭小游戏后再试。' + String(error && error.message || error).slice(0, 90),
    showCancel: false
  })
}
try {
  if (!screen.getContext('webgl2', { alpha: false, antialias: false, stencil: false, preserveDrawingBuffer: true })) {
    throw new Error('WebGL 2 unavailable')
  }
  wx.showLoading && wx.showLoading({title:'正在绘制小镇', mask:true})
  const next = GameGlobal.requestAnimationFrame || (fn => setTimeout(fn, 16))
  next(() => {
    try { require('./city.js').start(wx, screen, env) } catch (error) { fail(error) }
  })
} catch (error) { fail(error) }
