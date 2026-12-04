/* global window, document */
// Compare the final screen to two genuine renders of the same saved river town.
// An engine can still draw outlines, water and HUD when every house loses its paint.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import path from 'node:path'

const { PNG } = createRequire(import.meta.url)('playwright-core/lib/utilsBundle')
export const townAngles = {
  island: {
    file:'全岛.png', sha256:'872888f893407e2c960314baad7ac08d25d8e925d8048ea68099a77820b86184',
    camera:{yaw:45,pitch:35,zoom:0.5,target:[31,1,29.5]},
    regions:[[14,302,412,540]], cell:36,
  },
  near: {
    file:'低角近景.png', sha256:'be78f2e4001d63286a9958e7d467251fa04ecc98b0d281d1184676a36e38f9e7',
    camera:{yaw:126,pitch:17,zoom:2.1,target:[36,2,16.5]},
    regions:[[3,27,429,254],[3,379,429,582]], cell:48,
  },
}
export function readPng(bytes) { return PNG.sync.read(bytes) }
function family(r,g,b) {
  if (g-r > 10 && g-b > 22) return 'green'
  if (r-g > 24 && r-b > 37) return 'warm'
  if (b-r > 22 && b-g > 12 && r < 160) return 'blueViolet'
  // Gray plaster is warmer than harbor water and darker than paper and sand.
  if (r > 120 && r < 202 && r-g > 1 && r-g < 23 && g-b > 0 && g-b < 21) return 'masonry'
  if (b-r > 25 && b-g > 7 && g > 163 && b > 193) return 'water'
  return null
}
function diff(a,i,b,j) {
  return Math.max(Math.abs(a[i]-b[j]),Math.abs(a[i+1]-b[j+1]),Math.abs(a[i+2]-b[j+2]))
}
export async function loadTownReferences(folder) {
  const entries = await Promise.all(Object.entries(townAngles).map(async ([name,angle]) => {
    const bytes = await readFile(path.join(folder,angle.file))
    assert.equal(createHash('sha256').update(bytes).digest('hex'),angle.sha256,'Wrong reference '+angle.file)
    return [name,readPng(bytes)]
  }))
  return Object.fromEntries(entries)
}
export function matchTownScreen(reference,candidate,angle) {
  assert.equal(candidate.width,432,'Use the archived camera viewport')
  assert.equal(candidate.height,960)
  assert.equal(reference.width,candidate.width)
  assert.equal(reference.height,candidate.height)
  const spec=townAngles[angle], a=reference.data, b=candidate.data, w=candidate.width
  const families=new Map(), cells=new Map()
  const tally=(map,key,ok)=>{
    if(!map.has(key))map.set(key,{matched:0,total:0})
    const count=map.get(key)
    count.total++
    if(ok)count.matched++
  }
  for(const [left,top,right,bottom] of spec.regions) {
    for(let y=top;y<bottom;y++) for(let x=left;x<right;x++) {
      const i=(y*w+x)*4, kind=family(a[i],a[i+1],a[i+2])
      if(!kind) continue
      // Sample the interior of actual painted surfaces. Subpixel ink outlines,
      // moving people and reflections are allowed to vary between engines.
      if([i-4,i+4,i-w*4,i+w*4].some(j=>diff(a,i,a,j)>17)) continue
      let ok=false
      for(let dy=-1;dy<=1&&!ok;dy++) for(let dx=-1;dx<=1&&!ok;dx++) {
        const j=i+4*(dy*w+dx)
        ok=b[j+3]>250 && diff(a,i,b,j)<=23
      }
      tally(families,kind,ok)
      if(kind!=='water') {
        const tile=Math.floor(x/spec.cell)+','+Math.floor(y/spec.cell)
        tally(cells,tile,ok)
      }
    }
  }
  const ratio=c=>Math.round(1000*c.matched/c.total)/1000
  const materials=Object.fromEntries([...families].map(([name,c])=>[name,{...c,ratio:ratio(c)}]))
  const local=[...cells].filter(([,c])=>c.total>=55).map(([tile,c])=>({tile,...c,ratio:ratio(c)}))
  const worstTiles=[...local].sort((a,b)=>a.ratio-b.ratio).slice(0,6)
  const failed=Object.entries(materials).filter(([,c])=>c.ratio<0.84).map(([name])=>name)
  const failedTiles=local.filter(c=>c.ratio<(angle==='island'?0.60:0.75)).map(c=>c.tile)
  assert.equal(families.size,5,'A valid reference must contain every paint family')
  assert.ok(local.length>=10,'A valid reference must cover distant buildings')
  return {passed:!failed.length&&!failedTiles.length,materials,tileCount:local.length,worstTiles,failed,failedTiles}
}

// Capture inside the same task as the game draw. Native WebGL can discard the
// default framebuffer before a later screenshot task even when a frame was shown.
export async function checkTownAppearance(page, output, references, citySha256, simulateMissingMrt) {
  const { mkdir, writeFile } = await import('node:fs/promises')
  await mkdir(output,{recursive:true})
  await page.goto('http://littlecity.test')
  await page.evaluate(fault=>{
    const q=window.q
    q.blockedTownDraws=0
    if(fault) {
      const gl=window.WebGL2RenderingContext.prototype, draw=gl.drawArrays, buffers=gl.drawBuffers
      gl.drawArrays=function(mode,first,count) {
        if(count<=24 || this.getParameter(this.DRAW_BUFFER1)!==this.COLOR_ATTACHMENT1)
          return draw.call(this,mode,first,count)
        q.blockedTownDraws++
        buffers.call(this,[this.NONE,this.COLOR_ATTACHMENT1])
        try { return draw.call(this,mode,first,count) }
        finally { buffers.call(this,[this.COLOR_ATTACHMENT0,this.COLOR_ATTACHMENT1]) }
      }
    }
    q.capture=()=> {
      const c=document.createElement('canvas')
      c.width=q.screen.width
      c.height=q.screen.height
      c.getContext('2d').drawImage(q.screen,0,0)
      return c.toDataURL()
    }
    const hide=q.host.hideLoading
    q.host.hideLoading=()=>{hide();q.firstScreen=q.capture()}
  },simulateMissingMrt)
  await page.addScriptTag({url:'http://littlecity.test/boot.js'})
  const referencesByAngle=await loadTownReferences(references)
  const wait=async predicate=>{
    const start=Date.now()
    while(!await page.evaluate(predicate)) {
      if(Date.now()-start>120000)throw Error('Timed out waiting for presented town')
      await page.evaluate(async()=>{window.q.tick();await new Promise(r=>window.setTimeout(r,15))})
    }
  }
  await wait(()=>!!window.q.firstScreen)
  const shots={}, metadata=await page.evaluate(()=>{
    const env=window.GameGlobal.littleCityEnvironment, view=env.__lc.view, render=view.render
    view.render=function(s,...args){window.q.signals=s;return render.call(this,s,...args)}
    return {camera:view.getCamera(),mode:view.nativeDepth?.(),modals:window.q.modals}
  })
  const store=async (name,angle,uri)=>{
    const bytes=Buffer.from(uri.split(',')[1],'base64')
    await writeFile(path.join(output,name+'.png'),bytes)
    shots[name]=matchTownScreen(referencesByAngle[angle],readPng(bytes),angle)
  }
  await store('首个实际屏幕','island',await page.evaluate(()=>window.q.firstScreen))
  await wait(()=>!!window.q.signals)
  const later=await page.evaluate(()=>{
    for(let i=0;i<8;i++)window.q.tick()
    return window.q.capture()
  })
  await store('持续显示','island',later)
  for(const [angle,spec] of Object.entries(townAngles)) {
    const png=await page.evaluate(camera=>{
      const view=window.GameGlobal.littleCityEnvironment.__lc.view
      view.setCamera(camera)
      view.render(window.q.signals)
      return window.q.capture()
    },spec.camera)
    await store(spec.file.slice(0,-4),angle,png)
  }
  const dropped=await page.evaluate(()=>window.q.blockedTownDraws)
  const faults=await page.evaluate(()=>window.q.modals)
  const result={citySha256,seed:744441487,blocks:273,simulateMissingMrt,dropped,...metadata,faults,shots}
  await writeFile(path.join(output,'屏幕像素判定.json'),JSON.stringify(result,null,2)+'\n')
  assert.deepEqual(faults,[])
  if(simulateMissingMrt)assert.ok(dropped>0,'The scene must exercise the lost primary attachment')
  assert.equal(metadata.mode,simulateMissingMrt?'compatibility':'hardware')
  for(const [name,g] of Object.entries(shots))
    assert.ok(g.passed,name+' failed color/area checks: '+JSON.stringify([g.failed,g.failedTiles]))
}
