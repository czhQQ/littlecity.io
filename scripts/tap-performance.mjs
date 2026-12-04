import assert from 'node:assert/strict'

function frameStats(intervals) {
  if (!intervals.length) return {intervals:0}
  const sorted=[...intervals].sort((a,b)=>a-b)
  const quantile=q=>Number(sorted[Math.ceil(q*sorted.length)-1].toFixed(2))
  const seconds=intervals.reduce((a,b)=>a+b,0)/1000
  return {intervals:intervals.length,fps:Number((intervals.length/seconds).toFixed(2)),
    p50Ms:quantile(.5),p95Ms:quantile(.95),p99Ms:quantile(.99),maxMs:quantile(1),
    over50ms:intervals.filter(t=>t>50).length}
}

// Load the shipped game in its native host shim. Time a real response to a
// pinch, then sample completed game frames rather than the browser's idle RAF.
export async function measureTapPerformance(page, viewport, { historical = false } = {}) {
  await page.goto('http://littlecity.test')
  await page.evaluate(() => {
    const host = window.q.host
    const native = window.GameGlobal
    const result = window.tapMetrics = {frames: null, fpsRequests: []}
    const finishDraw = gl => gl.readPixels(
      Math.floor(gl.drawingBufferWidth / 2), Math.floor(gl.drawingBufferHeight / 2),
      1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4))
    const updateRate = host.setPreferredFramesPerSecond
    let rate = 60, last = 0
    host.setPreferredFramesPerSecond = value => {
      rate = value
      result.fpsRequests.push(value)
      updateRate(value)
    }
    const pending = new Map()
    let serial = 0
    native.requestAnimationFrame = callback => {
      const id = ++serial
      const tick = now => {
        if (rate < 60 && now - last < 1000 / rate - 1) {
          pending.set(id,requestAnimationFrame(tick))
          return
        }
        pending.delete(id)
        last = now
        callback(now)
      }
      pending.set(id,requestAnimationFrame(tick))
      return id
    }
    native.cancelAnimationFrame = id => { cancelAnimationFrame(pending.get(id)); pending.delete(id) }
    result.pinch = (phase,distance) => window.q.emit('Touch'+phase,{changedTouches:[
      {identifier:31,clientX:195-distance,clientY:355},
      {identifier:32,clientX:195+distance,clientY:355},
    ]})
    const loaded = host.hideLoading
    host.hideLoading = () => {
      loaded()
      if (result.firstDrawMs !== undefined) return
      const env = native.littleCityEnvironment, view = env.__lc.view
      const gl = env.__lcRenderer.getContext()
      const info = gl.getExtension('WEBGL_debug_renderer_info')
      result.gpu = info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)
      const depthMode = view.nativeDepth?.()
      if (depthMode) result.renderPath = depthMode === 'compatibility' ? 'separate' : 'combined'
      finishDraw(gl)
      result.firstDrawMs = performance.now()-result.start
      result.firstTriangles = view.stats().triangles
      result.fullAtFirstDraw = view.detailReady()
      const setTown = view.setTown
      view.setTown = function (shape, ...args) {
        result.townSeed ??= shape.world.seed
        return setTown.call(this, shape, ...args)
      }
      const draw = view.render
      result.transitionFrames=[performance.now()]
      view.render = function(...args) {
        const value = draw.apply(this,args)
        const now=performance.now()
        result.frames?.push(now)
        result.transitionFrames?.push(now)
        if (result.originalZoom !== undefined && Math.abs(view.getCamera().zoom-result.originalZoom)>0.0001 &&
            result.interactiveMs === undefined) {
          finishDraw(gl)
          result.interactiveMs = performance.now()-result.start
        }
        return value
      }
      const tryPinch = () => {
        if (result.interactiveMs !== undefined) return
        if (!window.q.letters.some(word => word.t === '马上完成')) {
          result.originalZoom ??= view.getCamera().zoom
          result.pinch('Start',55)
          result.pinch('Move',78)
          result.pinch('End',78)
        }
        setTimeout(tryPinch,100)
      }
      setTimeout(tryPinch,0)
    }
    result.start = performance.now()
  })
  await page.addScriptTag({url:'http://littlecity.test/boot.js'})
  await page.waitForFunction(() => window.tapMetrics.interactiveMs || window.q.modals.length,null,{timeout:90000})
  const startup = await page.evaluate(() => {
    const m=window.tapMetrics
    return {renderer:m.gpu,renderPath:m.renderPath,firstDrawMs:m.firstDrawMs,interactiveMs:m.interactiveMs,
      firstTriangles:m.firstTriangles,fullAtFirstDraw:m.fullAtFirstDraw,modals:window.q.modals}
  })
  assert.deepEqual(startup.modals,[])
  assert.ok(startup.firstTriangles>0 && startup.interactiveMs>=startup.firstDrawMs)
  assert.equal(startup.fullAtFirstDraw,true,'The loading overlay must stay until the fully shaded town has been drawn')
  assert.ok(startup.renderer && !/swiftshader|llvmpipe|software|warp|basic render/i.test(startup.renderer),
    'Hardware WebGL is required for this performance test: '+startup.renderer)
  const cdp=await page.context().newCDPSession(page)
  async function waitForDetail() {
    await page.waitForFunction(()=>{
      const env=window.GameGlobal.littleCityEnvironment
      return env.__lc.view.detailReady?.()!==false || !env.__lcRenderer.extensions.has('KHR_parallel_shader_compile')
    },
      null,{timeout:180000})
    const samples=await page.evaluate(()=>{
      const m=window.tapMetrics, times=m.transitionFrames
      m.transitionFrames=null
      const view=window.GameGlobal.littleCityEnvironment.__lc.view
      const appearance=view.detailReady?.()===false?'lightweight':'full'
      return {appearance,elapsedMs:performance.now()-m.start,intervals:times.slice(1).map((end,i)=>end-times[i])}
    })
    return {appearance:samples.appearance,sinceBootMs:samples.elapsedMs,...frameStats(samples.intervals)}
  }
  async function sample(mode) {
    const intervals=await page.evaluate(async mode => {
      const m=window.tapMetrics
      if (mode==='pinch') m.pinch('Start',75)
      const pad=mode==='flight' ? window.q.letters.findLast(label=>label.t==='前') : undefined
      if(mode==='flight' && !pad) throw new Error('Flight joystick was unavailable')
      const moveStick=(phase,dx,dy)=>window.q.emit('Touch'+phase,{changedTouches:[
        {identifier:33,clientX:pad.x+dx,clientY:pad.y+31+dy},
      ]})
      if(pad) moveStick('Start',0,0)
      let frames=[]
      let timer
      try {
        if(mode==='pinch') timer=setInterval(()=>m.pinch('Move',75+16*Math.sin(performance.now()/550)),32)
        if(pad) timer=setInterval(()=>moveStick('Move',16*Math.sin(performance.now()/750),-26),32)
        m.frames=[]
        await new Promise(resolve=>setTimeout(resolve,10000))
        frames=m.frames
      } finally {
        m.frames=null
        clearInterval(timer)
        if(mode==='pinch') m.pinch('End',75)
        if(pad) moveStick('End',0,0)
      }
      return frames.slice(1).map((t,i)=>t-frames[i])
    },mode)
    assert.ok(intervals.length>2,'Too few game frames during '+mode)
    const heap=await cdp.send('Runtime.getHeapUsage')
    const stats=await page.evaluate(()=>{
      const env=window.GameGlobal.littleCityEnvironment
      const quality=env.__lc.view.quality?.()
      return {...env.__lcRenderer.info.memory,screen:[window.q.screen.width,window.q.screen.height],
        scenePixelRatio:quality?.levels[quality.level]?.pixelRatio}
    })
    return {...frameStats(intervals),
      heapUsedBytes:heap.usedSize,heapReservedBytes:heap.totalSize,arrayBufferBackingBytes:heap.backingStorageSize,
      ...stats}
  }
  const builderDetail=await waitForDetail()
  const builder=await sample('builder'), pinch=await sample('pinch')
  // The welcome town keeps the builder controls visible under a full-screen
  // growth overlay. A tap at the flight button's coordinates finishes growth.
  // Use its real labelled action after the builder samples, then wait for the
  // covering hit area to disappear before the single measured flight request.
  await page.waitForFunction(()=>!window.q.letters.some(word=>word.t==='正在寻找合适的岛屿…'),
    null,{timeout:90000})
  const finishedGrowthForFlight=await page.evaluate(()=>window.q.select('马上完成'))
  if (finishedGrowthForFlight) {
    await page.waitForFunction(()=>!window.q.letters.some(word=>word.t==='马上完成' || word.t==='小镇正在生长…'),
      null,{timeout:90000})
  }
  assert.ok(await page.evaluate(()=>{
    window.tapMetrics.transitionFrames=[performance.now()]
    return window.q.select('飞行')
  }),'Flight control was unavailable')
  await page.waitForFunction(()=>window.GameGlobal.littleCityEnvironment.__lc.view.getEyeCamera()!==null ||
    window.q.letters.some(word=>word.t==='取消'),null,{timeout:15000})
  await page.waitForFunction(()=>window.GameGlobal.littleCityEnvironment.__lc.view.getEyeCamera()!==null,
    null,{timeout:180000})
  const flightDetail=await waitForDetail()
  const flight=await sample('flight')
  let manualBuild
  if (historical) {
    assert.ok(await page.evaluate(() => window.q.select('回到全岛')))
    await page.waitForFunction(() => window.q.letters.some(word => word.t === '房屋'))
    const edits = await page.evaluate(async () => {
      const q = window.q, metrics = window.tapMetrics
      const view = window.GameGlobal.littleCityEnvironment.__lc.view
      const setTown = view.setTown
      let changes = 0, attempts = 0
      const latencies = []
      view.setTown = function (...args) {
        changes++
        return setTown.apply(this, args)
      }
      try {
        q.select('房屋')
        metrics.frames = [performance.now()]
        for (const y of [0.48, 0.52, 0.46, 0.55]) {
          for (const x of [0.50, 0.44, 0.56, 0.38, 0.62]) {
            const before = changes, start = performance.now()
            attempts++
            q.tap(window.innerWidth * x, window.innerHeight * y)
            // The game RAF is already queued before this one. Wait until
            // the game's own render hook records a frame after this edit.
            while (metrics.frames.at(-1) <= start) {
              if (performance.now() - start > 5000) throw new Error('Town stopped rendering after a house tap')
              await new Promise(requestAnimationFrame)
            }
            if (changes > before) latencies.push(metrics.frames.at(-1) - start)
            await new Promise(done => setTimeout(done, 220))
          }
        }
        const frames = metrics.frames
        return { attempts, latencies, intervals: frames.slice(1).map((t, i) => t - frames[i]) }
      } finally {
        view.setTown = setTown
        metrics.frames = null
      }
    })
    assert.ok(edits.latencies.length >= 3, 'House taps must change the live historical town')
    const times = edits.latencies.sort((a, b) => a - b)
    manualBuild = { attempts: edits.attempts, accepted: times.length,
      tapToRenderP50Ms: Number(times[Math.ceil(times.length * 0.5) - 1].toFixed(2)),
      tapToRenderP95Ms: Number(times[Math.ceil(times.length * 0.95) - 1].toFixed(2)),
      ...frameStats(edits.intervals) }
  }
  const { townSeed, fpsRequests } = await page.evaluate(() => ({
    townSeed: window.tapMetrics.townSeed, fpsRequests: window.tapMetrics.fpsRequests,
  }))
  return {viewport,townSeed,startup,builderDetail,builder,pinch,finishedGrowthForFlight,flightDetail,flight,manualBuild,fpsRequests}
}
