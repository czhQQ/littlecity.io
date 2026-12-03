import assert from 'node:assert/strict'
import path from 'node:path'
import { readFile,writeFile } from 'node:fs/promises'

// Generator 2, seed 744441487, the original twelve trees. The town must grow
// through partial buffer uploads. Loading an already finished town cannot test this.
export const riverIsland = 'TEMFXC6dtI9GXyz1AelKYMmj6ywezpZp4T1XjoP4U09-6MhqalgjWKjlc9_fz8YbFeUOmM8'

export async function checkRiverRendering(page, folder, citySha256, mode, material) {
  const noDepth = process.argv.includes('--depthless-gl'),forceCompatibility = process.argv.includes('--force-depth-compat')
  if (noDepth || forceCompatibility) {
    await page.addInitScript(({noDepth,forceCompatibility}) => {
      if (forceCompatibility) window.localStorage.setItem('littlecity.tap.depthMode.v1','compatibility')
      if (!noDepth) return
      const gl = window.WebGL2RenderingContext.prototype,enable = gl.enable
      gl.enable = function(cap) {
        if (cap === this.DEPTH_TEST) return this.disable(cap)
        return enable.call(this,cap)
      }
    },{noDepth,forceCompatibility})
  }
  await page.addInitScript(({mode,material}) => {
    const gl = window.WebGL2RenderingContext.prototype
    if (material === 'no-parallel') {
      const getExtension = gl.getExtension
      gl.getExtension = function(name) {
        return name === 'KHR_parallel_shader_compile' ? null : getExtension.call(this,name)
      }
    }
    const {bufferData,bufferSubData,deleteBuffer,getBufferSubData} = gl
    if (mode === 'no-readback') gl.getBufferSubData = undefined
    const buffers = new Map()
    const probe = window.riverProbe = {writes:0, rangedWrites:0}
    gl.bufferData = function (target, source, usage, ...range) {
      const result = bufferData.call(this, target, source, usage, ...range)
      if (target === this.ARRAY_BUFFER && usage === this.DYNAMIC_DRAW && ArrayBuffer.isView(source)) {
        const offset = (range[0] || 0) * source.BYTES_PER_ELEMENT
        const bytes = range[1] ? range[1] * source.BYTES_PER_ELEMENT : source.byteLength - offset
        buffers.set(this.getParameter(this.ARRAY_BUFFER_BINDING),
          new Uint8Array(source.buffer, source.byteOffset + offset, bytes).slice())
      }
      return result
    }
    gl.deleteBuffer = function (buffer) {
      buffers.delete(buffer)
      return deleteBuffer.call(this, buffer)
    }
    gl.bufferSubData = function (target, dst, source, ...range) {
      if (target === this.ARRAY_BUFFER) {
        const expected = buffers.get(this.getParameter(this.ARRAY_BUFFER_BINDING))
        if (expected) {
          probe.writes++
          if (range.length) probe.rangedWrites++
          const offset = (range[0] || 0) * source.BYTES_PER_ELEMENT
          const bytes = range[1] ? range[1] * source.BYTES_PER_ELEMENT : source.byteLength - offset
          expected.set(new Uint8Array(source.buffer, source.byteOffset + offset, bytes), dst)
        }
      }
      if (mode === 'standard') return bufferSubData.call(this,target,dst,source,...range)
      const data = mode === 'backing' || mode === 'no-readback' ? new Uint8Array(source.buffer) : source
      return bufferSubData.call(this,target,dst,data)
    }
    probe.checkBuffers = ctx => {
      const previous = ctx.getParameter(ctx.COPY_READ_BUFFER_BINDING)
      let unequalBuffers = 0, unequalBytes = 0
      try {
        for (const [buffer, expected] of buffers) {
          ctx.bindBuffer(ctx.COPY_READ_BUFFER, buffer)
          const actual = new Uint8Array(expected.length)
          getBufferSubData.call(ctx,ctx.COPY_READ_BUFFER,0,actual)
          let diff = 0
          for (let i = 0; i < actual.length; i++) if (actual[i] !== expected[i]) diff++
          if (!diff) continue
          unequalBuffers++
          unequalBytes += diff
          // Restore just for a reference picture of the exact same frame.
          bufferSubData.call(ctx,ctx.COPY_READ_BUFFER,0,expected)
        }
      } finally { ctx.bindBuffer(ctx.COPY_READ_BUFFER, previous) }
      return {buffers:buffers.size,unequalBuffers,unequalBytes}
    }
  },{mode,material})
  await page.goto('http://littlecity.test')
  await page.addScriptTag({url:'http://littlecity.test/boot.js'})
  async function tickUntil(predicate, description) {
    const start = Date.now()
    while (!await page.evaluate(predicate)) {
      if (Date.now() - start > 120000) throw new Error('Timed out waiting for ' + description)
      await page.evaluate(async () => {
        for (let i = 0; i < 4; i++) {
          window.q.tick()
          await new Promise(done => setTimeout(done, 2))
        }
      })
    }
  }
  await tickUntil(() => window.q.log.includes('loaded'), 'first town')
  await page.evaluate(() => {
    const view = window.GameGlobal.littleCityEnvironment.__lc.view
    const set = view.setTown, render = view.render
    view.setTown = function (shape, ...rest) {
      window.riverProbe.world = shape.world
      return set.call(this,shape,...rest)
    }
    view.render = function (signals) {
      window.riverProbe.signals = signals
      return render.call(this,signals)
    }
  })
  for (const label of ['对照小镇','长出小镇','在这座岛上','河畔小镇']) {
    assert.ok(await page.evaluate(word => window.q.select(word),label), 'Missing ' + label)
    await page.evaluate(() => window.q.tick())
  }
  await tickUntil(() => window.riverProbe.world?.nextSeq === 286, 'the complete river town')
  if (material === 'full') {
    await tickUntil(() => window.GameGlobal.littleCityEnvironment.__lc.view.detailReady(), 'detailed materials')
  }
  await page.evaluate(() => { for (let i=0;i<30;i++) window.q.tick() })
  const result = await page.evaluate(() => {
    const q = window.q, p = window.riverProbe, view = window.GameGlobal.littleCityEnvironment.__lc.view
    const ctx = q.screen.getContext('webgl2')
    const capture = () => {
      view.render(p.signals)
      const canvas = document.createElement('canvas')
      canvas.width = q.screen.width
      canvas.height = q.screen.height
      const copy = canvas.getContext('2d')
      copy.drawImage(q.screen, 0, 0)
      return { pixels:copy.getImageData(0,0,canvas.width,canvas.height).data, png:canvas.toDataURL() }
    }
    const actual = capture()
    const comparison = p.checkBuffers(ctx)
    const reference = capture()
    let changedPixels = 0, unequalPixels = 0, maxChannelDelta = 0
    const palette = new Set()
    for (let i=0;i<actual.pixels.length;i+=4) {
      let delta = 0
      for (let c=0; c<4; c++) delta = Math.max(delta, Math.abs(actual.pixels[i+c]-reference.pixels[i+c]))
      if (delta > 0) unequalPixels++
      if (delta > 20) changedPixels++
      maxChannelDelta = Math.max(maxChannelDelta,delta)
      palette.add(((actual.pixels[i] >> 4) << 8) + ((actual.pixels[i+1] >> 4) << 4) + (actual.pixels[i+2] >> 4))
    }
    return {actual:actual.png, reference:reference.png, changedPixels, unequalPixels, maxChannelDelta, totalPixels:q.screen.width*q.screen.height,
      ...comparison, palette:palette.size, writes:p.writes, rangedWrites:p.rangedWrites, seed:p.world.seed,
      blocks:p.world.blocks.size, floors:p.world.floors.size, edges:p.world.edges.size, faults:q.modals,
      detailed:view.detailReady(), parallelShaders:!!ctx.getExtension('KHR_parallel_shader_compile')}
  })
  const profile = {standard:'完整WebGL2',legacy:'三参数缓冲上传',backing:'忽略视图偏移', 'no-readback':'无原生回读'}[mode] +
    (material === 'no-parallel' ? '-无并行编译' : material === 'full' ? '-完整材质' : '')
  for (const [key, label] of [['actual','游戏画面'],['reference','几何校正参照']]) {
    const file = path.join(folder,profile+'-'+label+'.png')
    await writeFile(file,Buffer.from(result[key].split(',')[1],'base64'))
    delete result[key]
  }
  const report = {citySha256, profile, ...result}
  await writeFile(path.join(folder,profile+'.json'),JSON.stringify(report,null,2)+'\n')
  console.log(JSON.stringify(report))
  assert.deepEqual([result.seed,result.blocks,result.floors,result.edges],[744441487,273,256,23])
  assert.ok(result.palette>50,'A visible town must be drawn')
  if (material === 'no-parallel') assert.equal(result.parallelShaders,false)
  assert.equal(result.detailed,true,'A fully shaded town must be visible on either shader compilation path')
  assert.ok(result.writes>50 && result.buffers>0,'The town must exercise live GPU updates')
  assert.equal(result.unequalBytes,0,'The displayed GPU geometry must contain the generated vertex bytes')
  assert.equal(result.unequalPixels,0,'Re-uploading the intended geometry must preserve each RGBA pixel')
  assert.deepEqual(result.faults,[])

  // A real player edit and a cold reload must preserve this exact town.
  const saved = await page.evaluate(() => {
    const q = window.q, p = window.riverProbe
    if (!q.select('房屋')) throw new Error('House button missing')
    q.tick()
    for (const y of [0.40,0.48,0.53,0.57]) {
      for (const x of [0.32,0.43,0.55,0.67]) {
        if (p.world.nextSeq !== 286) break
        q.tap(window.innerWidth*x,window.innerHeight*y)
        q.tick()
      }
    }
    if (p.world.nextSeq <= 286) throw new Error('No house was placed')
    q.emit('Hide')
    const id = JSON.parse(localStorage.getItem(q.prefix+'active.v1')).id
    const w=p.world
    return {code:JSON.parse(localStorage.getItem(q.prefix+'town.v1.'+id)).code,
      world:[w.seed,w.nextSeq,w.blocks.size,w.floors.size,w.edges.size]}
  })
  assert.notEqual(saved.code,riverIsland)
  await page.reload()
  await page.evaluate(() => {
    const host=window.q.host, read=host.getStorageSync
    host.getStorageSync=function(...args) {
      const view=window.GameGlobal.littleCityEnvironment?.__lc?.view
      if(view) {
        host.getStorageSync=read
        const set=view.setTown
        view.setTown=function(shape,...rest) {
          view.setTown=set
          const w=shape.world
          window.riverProbe.reopened=[w.seed,w.nextSeq,w.blocks.size,w.floors.size,w.edges.size]
          return set.call(this,shape,...rest)
        }
      }
      return read.apply(this,args)
    }
  })
  await page.addScriptTag({url:'http://littlecity.test/boot.js'})
  await tickUntil(() => window.q.log.includes('loaded'), 'restored town')
  const loaded = await page.evaluate(() => {
    const q = window.q, id = JSON.parse(localStorage.getItem(q.prefix+'active.v1')).id
    const record = JSON.parse(localStorage.getItem(q.prefix+'town.v1.'+id))
    return { code:record.code, world:window.riverProbe.reopened, triangles:window.GameGlobal.littleCityEnvironment.__lc.view.stats().triangles }
  })
  assert.equal(loaded.code,saved.code)
  assert.deepEqual(loaded.world,saved.world,'The renderer must reopen the edited river town')
  assert.ok(loaded.triangles>10000,'Saved town must render on reopening')
  await page.screenshot({path:path.join(folder,profile+'-重进存档.png')})
  if (process.argv.includes('--building-views')) {
    const { measureBuildingViews,compareBuildingViews } = await import('./tap-building-views.mjs')
    const label = profile+(process.argv.includes('--depthless-gl') ? '-设备无深度' : '-正常逐栋')
    const measured = await measureBuildingViews(page,folder,loaded.code,{label,citySha256})
    if (process.env.LC_BUILDING_REFERENCE) {
      const reference = JSON.parse(await readFile(process.env.LC_BUILDING_REFERENCE,'utf8'))
      const compared = compareBuildingViews(reference,measured)
      await writeFile(path.join(folder,label+'-与参照比较.json'),JSON.stringify(compared,null,2)+'\n')
      assert.deepEqual(compared.lostHouses,[],'A visible roof, wall or terrace vanished in a matched view')
      assert.deepEqual(compared.reducedHouses,[],'A visible roof, wall or terrace lost half of its reference coverage')
    }
  }
  const depthFault = process.argv.includes('--broken-texture-depth') ? 'texture' : process.argv.includes('--broken-mrt-depth') ? 'mrt' : null
  if (process.argv.includes('--house-visibility') || depthFault) {
    const { checkHouseVisibility,assertHouseVisibility } = await import('./tap-house-visibility.mjs')
    const label = profile+({'mrt':'-多附件深度失效','texture':'-可采样深度失效'}[depthFault] || '-正常深度')
    report.houseVisibility = await checkHouseVisibility(page,folder,label,loaded.code,depthFault,citySha256)
    await writeFile(path.join(folder,profile+'.json'),JSON.stringify(report,null,2)+'\n')
    assertHouseVisibility(report.houseVisibility)
  }
  await page.evaluate(() => {
    const view=window.GameGlobal.littleCityEnvironment.__lc.view
    view.zoomBy(1.8,145,385)
    for(let i=0;i<24;i++) window.q.tick()
  })
  await page.screenshot({path:path.join(folder,profile+'-房屋近景.png')})
  Object.assign(report,{houseEditSaved:true,reopened:true,reopenedWorld:loaded.world,reopenedTriangles:loaded.triangles})
  await writeFile(path.join(folder,profile+'.json'),JSON.stringify(report,null,2)+'\n')
}
