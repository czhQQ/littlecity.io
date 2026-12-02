import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

// A fixed 30 Hz game clock advances only on demand. This allows the physical
// screenshot, its crop and all of the measured buffers to describe one frame.
async function advance(page, count) {
  for(let i=0;i<count;i++){
    await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>{q.tick();requestAnimationFrame(done)})))
  }
}
async function edgeMeasurement(page, buffer) {
  return page.evaluate(async data=>{
    const image = new Image()
    image.src='data:image/png;base64,'+data
    await image.decode()
    const canvas=document.createElement('canvas')
    canvas.width=image.width; canvas.height=image.height
    const context=canvas.getContext('2d')
    context.drawImage(image,0,0)
    const pixels=context.getImageData(0,0,canvas.width,canvas.height).data
    const luma=p=>.2126*pixels[p]+.7152*pixels[p+1]+.0722*pixels[p+2]
    const w=canvas.width,h=canvas.height
    let energy=0, high=0
    for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){
      const p=(y*w+x)*4
      const dx=luma(p+4)-luma(p-4),dy=luma(p+w*4)-luma(p-w*4)
      const g=dx*dx+dy*dy
      energy+=g
      if(g>40*40)++high
    }
    const count=(h-2)*(w-2)
    return {width:w,height:h,gradientRms:Math.sqrt(energy/count),strongEdgeFraction:high/count}
  },buffer.toString('base64'))
}

async function verifyResize(page) {
  const cdp=await page.context().newCDPSession(page)
  const resized=[]
  try {
    // First deliver a one-point change. Then change only the DPR, as can
    // happen when transferring a desktop WeChat window between displays.
    for (const dpr of [3,2.75]) {
      const width=391,height=845
      await cdp.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:dpr,mobile:false})
      await page.evaluate(({width,height,dpr})=>q.resize(width,height,dpr),{width,height,dpr})
      await advance(page,3)
      const snapshot=await page.evaluate(()=>{
        const gl=q.screen.getContext('webgl2'), env=GameGlobal.littleCityEnvironment
        return {logical:[env.innerWidth,env.innerHeight],dpr:env.devicePixelRatio,deviceDpr:devicePixelRatio,
          screen:[q.screen.width,q.screen.height],webgl:[gl.drawingBufferWidth,gl.drawingBufferHeight],hud:[q.hud.width,q.hud.height]}
      })
      assert.deepEqual(snapshot.logical,[width,height])
      assert.equal(snapshot.dpr,dpr)
      assert.equal(snapshot.deviceDpr,dpr)
      assert.deepEqual(snapshot.hud,snapshot.screen,'缩放后 HUD 与屏幕物理尺寸一致')
      assert.deepEqual(snapshot.screen,snapshot.webgl,'缩放后 GL 与屏幕物理尺寸一致')
      assert.ok(Math.abs(snapshot.webgl[0]-width*dpr)<1 && Math.abs(snapshot.webgl[1]-height*dpr)<1,'输出须覆盖本机分辨率，允许不足一像素的取整')
      resized.push(snapshot)
    }
    const tapped=await page.evaluate(()=>q.select('对照小镇'))
    assert.ok(tapped)
    await advance(page,2)
    const opened=await page.evaluate(()=>q.letters.some(w=>w.t==='发现图鉴'))
    assert.ok(opened,'小数 DPR 上按逻辑触点打开手册')
    return {buffers:resized,logicalTapOpenedHandbook:opened}
  } finally { await cdp.detach() }
}

export async function comparisonImage(browser,folder,detail) {
  const before=await readFile(path.join(folder,'baseline-建筑细节.png'))
  const compare=await browser.newPage({viewport:{width:1284,height:737},deviceScaleFactor:1})
  try {
    const panel=(caption,data)=>'<figure><figcaption>'+caption+'</figcaption><img src="data:image/png;base64,'+data.toString('base64')+'"></figure>'
    await compare.setContent('<meta charset="utf-8"><style>*{box-sizing:border-box}body{margin:0;padding:8px;display:flex;gap:8px;background:#f5f1e7;color:#302f2b;font:20px system-ui,sans-serif}figure{margin:0}figcaption{height:46px;display:flex;align-items:center}img{display:block;width:630px;height:675px}</style>'+
      panel('修复前',before)+panel('修复后',detail))
    await compare.evaluate(()=>Promise.all(Array.from(document.images,i=>i.decode())))
    await compare.screenshot({path:path.join(folder,'建筑细节-前后对照.png')})
  } finally {await compare.close()}
}

export async function captureHighDpi({page,visual,device,qa,fixture,faults,sha256}) {
  const folder=path.join(qa,'高清对照')
  await mkdir(folder,{recursive:true})
  const beforeFile=path.join(folder,'baseline.json')
  const before=visual==='candidate'?JSON.parse(await readFile(beforeFile,'utf8')):null
  await page.goto('http://littlecity.test')
  await page.addScriptTag({url:'http://littlecity.test/boot.js'})
  await advance(page,2)
  assert.ok(await page.evaluate(()=>!!GameGlobal.littleCityEnvironment.__lc?.view),'实际 WebGL 小镇已创建')
  const home=await page.evaluate(()=>GameGlobal.littleCityEnvironment.__lc.view.getCamera())
  const camera=before?.camera || home
  await page.evaluate(pose=>GameGlobal.littleCityEnvironment.__lc.view.setCamera(pose),camera)
  await advance(page,12)
  const values=await page.evaluate(()=>{
    const screen=q.screen,hud=q.hud,env=GameGlobal.littleCityEnvironment,view=env.__lc.view
    const gl=screen.getContext('webgl2'), quality=view.quality(), config=quality.levels[quality.level]
    const rect=screen.getBoundingClientRect()
    return {
      viewport:[rect.width,rect.height],dpr:window.devicePixelRatio,
      screen:[screen.width,screen.height],gl:[gl.drawingBufferWidth,gl.drawingBufferHeight],hud:[hud.width,hud.height],
      // quality comes from the active renderer, independent of display CSS.
      config, triangles:view.stats().triangles,camera:view.getCamera(),modals:q.modals,
      hudWords:q.letters.map(w=>w.t),loaded:q.log.includes('loaded')
    }
  })
  assert.deepEqual(values.viewport,[device.width,device.height])
  assert.equal(values.dpr,device.dpr)
  assert.deepEqual(values.modals,[])
  assert.ok(values.loaded && values.triangles>100,'已提交真实城镇几何并完成启动')
  assert.ok(values.hudWords.includes('对照小镇'),'显示固定存档')
  assert.deepEqual(values.gl,values.screen,'真实 GL 缓冲等于主画布像素')
  assert.deepEqual(values.camera,camera,'构图一致')
  const screenFile=path.join(folder,visual+'-全图.png')
  const screen=await page.screenshot({path:screenFile,scale:'device'})
  const devicePixels=[screen.readUInt32BE(16),screen.readUInt32BE(20)]
  assert.deepEqual(devicePixels,[device.width*device.dpr,device.height*device.dpr])
  const crop={x:90,y:device.height/2-132,width:210,height:225}
  const detail=await page.screenshot({clip:crop,path:path.join(folder,visual+'-建筑细节.png'),scale:'device'})
  const edge=await edgeMeasurement(page,detail)
  assert.ok(edge.gradientRms>2,'建筑裁片应有可辨识内容')
  const result={
    run:visual,gameSha256:sha256,fixture:fixture.name,blockCount:fixture.blocks,simulatedFrames:14,
    viewport:values.viewport,physicalPixels:devicePixels,deviceRatio:values.dpr,
    screen:values.screen,webgl:values.gl,hud:values.hud,quality:values.config,
    camera,home,triangles:values.triangles,detail:{logicalClip:crop,...edge},errors:faults
  }
  if(before) {
    assert.deepEqual(before.physicalPixels,devicePixels)
    assert.equal(before.fixture,result.fixture)
    assert.equal(before.simulatedFrames,result.simulatedFrames)
    assert.ok(values.gl[0]>before.webgl[0] || (before.quality.halfInk && !values.config.halfInk),'城镇渲染须提高像素密度或恢复全分辨率墨线')
    result.relativeToBaseline={
      screenPixelCount:values.gl[0]*values.gl[1]/(before.webgl[0]*before.webgl[1]),
      hudPixelCount:values.hud[0]*values.hud[1]/(before.hud[0]*before.hud[1]),
      detailGradientRms:edge.gradientRms/before.detail.gradientRms
    }
    result.resize=await verifyResize(page)
    await comparisonImage(page.context().browser(),folder,detail)
  }
  assert.deepEqual(faults,[])
  await writeFile(path.join(folder,visual+'.json'),JSON.stringify(result,null,2)+'\n')
  console.log(JSON.stringify(result,null,2))
}
