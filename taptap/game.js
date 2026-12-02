// The first canvas created in the Tap VM is its only screen canvas.
const entryTime = Date.now()
const runtime = require('./runtime.js')

function fail(error) {
  console.error('[小小城手记]', error)
  if (tap.hideLoading) tap.hideLoading()
  tap.showModal({
    title: '小镇未能打开',
    content: /WebGL|context|canvas/i.test(String(error))
      ? '这座小镇需要 WebGL 2。请更新 TapTap，或在支持 WebGL 2 的设备上打开。'
      : '请关闭小游戏后重新进入。' + String(error && error.message || error).slice(0, 90),
    showCancel: false
  })
}

try {
  const screen = tap.createCanvas()
  const env = runtime.create(tap, screen, GameGlobal, 'TapTap')
  // Cloud device logs can compare this interval with the host's cold-launch clock.
  env.onFirstTownFrame = () => {
    if (typeof console !== 'undefined' && typeof console.info === 'function') {
      console.info('[LittleCity] first town frame in ' + (Date.now() - entryTime) + ' ms')
    }
  }
  GameGlobal.littleCityEnvironment = env
  // Postcards redraw the town and synchronously capture it in the same turn.
  if (!screen.getContext('webgl2', {alpha:false, antialias:false, stencil:false, powerPreference:'high-performance'})) {
    throw new Error('WebGL 2 unavailable')
  }
  if (tap.showLoading) tap.showLoading({title:'正在绘制小镇', mask:true})
  env.requestAnimationFrame(() => {
    try { require('./city.js').start(tap, screen, env) } catch (error) { fail(error) }
  })
} catch (error) { fail(error) }
