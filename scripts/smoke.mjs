// Test shipped mini-game modules with a platform-specific host and real WebGL.
import { chromium } from 'playwright'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { captureHighDpi } from './visual-smoke.mjs'
import { measureTapPerformance } from './tap-performance.mjs'
import { checkRiverRendering, riverIsland } from './tap-render-check.mjs'

const root=fileURLToPath(new URL('../',import.meta.url))
const isTapTap=process.argv.includes('--taptap')
const platform=isTapTap?'TapTap':'微信'
const out=process.env.LC_QA_PACKAGE || (isTapTap?path.join(root,'taptap-dist','game'):path.join(root,'minigame'))
const qa=process.env.LC_QA_REPORTS || (isTapTap?path.join(root,'验收','TapTap'):path.join(root,'验收'))
const visual=process.argv.includes('--baseline')?'baseline':process.argv.includes('--candidate')?'candidate':null
const controls=process.argv.includes('--controls')
const performanceRun=isTapTap && process.argv.includes('--performance')
const renderFallback=isTapTap && process.argv.includes('--render-fallback')
const xiaomiProfile=isTapTap && process.argv.includes('--xiaomi-15')
const renderCheck=isTapTap && process.argv.includes('--render-check')
const appearance=isTapTap && process.argv.includes('--town-appearance')
const visualArchive=path.join(root,'验收','TapTap')
const appearanceCode=appearance ? JSON.parse(await readFile(process.env.LC_QA_RIVER_FIXTURE || path.join(visualArchive,'安卓房屋几何','河畔小镇-744441487-空岛与建成.json'),'utf8')).grown.code : null
const historical=performanceRun && !process.argv.includes('--fresh')
const branding=process.argv.includes('--branding')
const gameTitle='小小城手记'
const atlasIds=(controls||branding)?JSON.parse((await readFile(path.join(root,'wechat/hud-icon-index.ts'),'utf8')).match(/export const iconIds = (\[[^\n]+?\]);/)[1]):[]
const fixture=JSON.parse(await readFile(path.join(root,'src/world/old-links.json'),'utf8')).links.find(x=>x.name==='grown, generator 1, seed 4')
assert.ok(fixture)
await mkdir(qa,{recursive:true})
const temp=process.env.LC_QA_TEMP || path.join(qa,'tmp')
await mkdir(temp,{recursive:true})
process.env.TEMP=process.env.TMP=process.env.TMPDIR=temp
const binary=process.env.CHROME_PATH || ['C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(existsSync)
const gpuArgs=performanceRun || renderCheck
  ? ['--enable-gpu','--disable-software-rasterizer','--disable-gpu-shader-disk-cache',
    ...(process.platform==='win32'?['--use-angle=d3d11']:[])]
  : ['--enable-unsafe-swiftshader','--use-angle=swiftshader']
const browser=await chromium.launch({executablePath:binary,headless:true,args:gpuArgs})
try {
  const device=appearance?{width:432,height:960,dpr:1}:visual||performanceRun?{width:390,height:844,dpr:3}:
    renderCheck?{width:390,height:844,dpr:2}:{width:390,height:760,dpr:controls?2:1}
  const page=await browser.newPage({viewport:{width:device.width,height:device.height},deviceScaleFactor:device.dpr})
  const faults=[], steps=[]
  page.on('pageerror',err=>faults.push(String(err)))
  page.on('console',e=>{if(e.type()==='error')faults.push(e.text())})
  const modules={}
  for(const name of ['game','runtime','native-compat','city'])modules[name]=await readFile(path.join(out,name+'.js'),'utf8')
  const factories = Object.entries(modules).map(([name,code])=>{
    // Android's tj-proxy occupies a name in the compiled GameContext. Inject
    // it inside the CommonJS factory so a colliding function gets overwritten.
    const proxy=isTapTap && name==='city' ? 'var tj = GameGlobal.tap;\n' : ''
    return 'mods["./'+name+'.js"] = function(module,exports,require){\n'+proxy+code+'\n};'
  }).join('\n')
  // The native VM has no browser DOM. Keep these browser objects available only
  // to the host shim that creates real canvases and delivers input.
  const boot=isTapTap?'(function(globalThis,window,self,document,navigator,localStorage,fetch,Image){\n'+factories+'\n})(GameGlobal);':factories
  await page.route('**/*',async route=>{
    const url=new URL(route.request().url())
    if(url.origin!=='http://littlecity.test') {
      faults.push('Unexpected network request: '+url.href)
      return route.abort()
    }
    const file=decodeURIComponent(url.pathname.slice(1))
    if(!file)return route.fulfill({contentType:'text/html',body:'<meta charset="utf-8"><style>*{margin:0}canvas{display:block;width:100vw;height:100vh}</style>'})
    if(file==='boot.js')return route.fulfill({contentType:'text/javascript',body:'const mods={},cached={};function use(k){if(!cached[k]){const m=cached[k]={exports:{}};mods[k](m,m.exports,use)}return cached[k].exports}\n'+boot+'\nuse("./game.js")'})
    if(file==='favicon.ico')return route.fulfill({status:204,body:''})
    return route.fulfill({body:await readFile(path.join(out,file)),contentType:file.endsWith('webp')?'image/webp':file.endsWith('png')?'image/png':'application/octet-stream'})
  })
  await page.addInitScript(({device, seeded, controlsTown, atlasIds, titleProbe, isTapTap, renderCheck, xiaomiProfile, renderFallback})=>{
    const events={}, letters=[],icons=[],log=[],modals=[],prefWrites=[],partialReads=[]
    const prefix=isTapTap?'littlecity.tap.':'littlecity.wx.'
    let screen, hudCanvas
    let {width,height,dpr}=device
    let virtualTime=0, frameId=0
    const frames=new Map()
    if((seeded && !renderCheck) || ((controlsTown || seeded) && !localStorage.getItem(prefix+'active.v1'))) {
      // Start both builds from the same town, weather, calendar, clock and
      // number of simulated frames. GPU shader compilation may take real time.
      const id='visual-fixture'
      localStorage.setItem(prefix+'town.v1.'+id,JSON.stringify({id,name:'对照小镇',code:seeded||controlsTown,named:true,updated:1}))
      localStorage.setItem(prefix+'active.v1',JSON.stringify({id}))
      localStorage.setItem('lc:welcomed','1')
      localStorage.setItem(prefix+'settings.v1',JSON.stringify({time:'day',season:'summer',weather:'clear',music:false,sound:false}))
    }
    if(seeded)Date.now=()=>1800000000000+virtualTime
    const tick=()=>{
      virtualTime+=1000/30
      const batch=[...frames.values()]
      frames.clear()
      for(const callback of batch)callback(virtualTime)
    }
    const proto=CanvasRenderingContext2D.prototype, draw=proto.fillText, clear=proto.clearRect
    proto.fillText=function(t,x,y,...a){
      hudCanvas=this.canvas
      const word={t:String(t),x,y,bold:/bold/.test(this.font),ink:this.fillStyle}
      if(titleProbe && word.t.includes(titleProbe)) {
        const m=this.measureText(word.t)
        word.box={left:x-m.actualBoundingBoxLeft,right:x+m.actualBoundingBoxRight,top:y-m.actualBoundingBoxAscent,bottom:y+m.actualBoundingBoxDescent}
      }
      letters.push(word)
      return draw.call(this,t,x,y,...a)
    }
    proto.clearRect=function(x,y,w,h){
      if(!hudCanvas || hudCanvas===this.canvas) {
        if(x===0 && y===0 && w>=this.canvas.width && h>=this.canvas.height) { letters.length=0;icons.length=0 }
        else {
          const sx=this.canvas.width/width, sy=this.canvas.height/height
          for(const marks of [letters,icons]) for(let i=marks.length-1;i>=0;i--) {
            const p=marks[i]
            if(p.x*sx>=x && p.x*sx<x+w && p.y*sy>=y && p.y*sy<y+h)marks.splice(i,1)
          }
        }
      }
      return clear.call(this,x,y,w,h)
    }
    if(controlsTown) {
      const drawImage=proto.drawImage
      const readPixels=proto.getImageData, fillRect=proto.fillRect
      proto.getImageData=function(x,y,w,h,...rest){
        if(this.canvas===hudCanvas && w>1 && h>1 && y>0 && h<this.canvas.height && partialReads.length<40) {
          partialReads.push({x,y,height:h,canvasHeight:this.canvas.height,width:w,canvasWidth:this.canvas.width})
        }
        return readPixels.call(this,x,y,w,h,...rest)
      }
      proto.fillRect=function(x,y,w,h) {
        if(this.canvas===hudCanvas && this.fillStyle==='#fffaf0') {
          for(const marks of [letters,icons]) {
            for(let i=marks.length-1;i>=0;i--) {
              const v=marks[i]
              if(v.x>=x && v.x<=x+w && v.y>=y && v.y<=y+h)marks.splice(i,1)
            }
          }
        }
        return fillRect.call(this,x,y,w,h)
      }
      proto.drawImage=function(source,...args){
        if(args.length===8 && source.src?.endsWith('/hud-icons.png')) {
          const [sx,sy,sw,sh,x,y,w,h]=args
          const index=sx/sw+sy/sh*(source.naturalWidth/sw)
          icons.push({id:atlasIds[index],x:x+w/2,y:y+h/2,w,h})
        }
        return drawImage.call(this,source,...args)
      }
    }
    const emit=(n,v)=>{for(const cb of events[n]||[])cb(v)}
    const tap=(x,y)=>{for(const n of ['TouchStart','TouchEnd'])emit(n,{changedTouches:[{identifier:0,clientX:x,clientY:y}]})}
    const ev=['TouchStart','TouchEnd','TouchMove','TouchCancel','Show','Hide','WindowResize']
    const host={
      getWindowInfo:()=>({windowWidth:width,windowHeight:height,screenWidth:width,screenHeight:height,pixelRatio:dpr,safeArea:{top:25,bottom:height-20,left:0,right:width}}),
      getMenuButtonBoundingClientRect:()=>({left:width-100,right:width-12,top:30,bottom:62}),
      createCanvas:()=>{const c=document.createElement('canvas');if(!screen){screen=c;c.width=width;c.height=height;document.body.append(c)}
        c.toTempFilePathSync=options=>{log.push('photo');return c.toDataURL(options?.fileType==='png'?'image/png':'image/jpeg')};return c},
      createOffscreenCanvas:({width:w,height:h}={})=>{const c=document.createElement('canvas');if(w)c.width=w;if(h)c.height=h;return c},createImage:()=>new Image(),
      getStorageSync:k=>localStorage.getItem(k)||'', setStorageSync:(k,v)=>{
        if(controlsTown && k===prefix+'settings.v1')prefWrites.push(v)
        localStorage.setItem(k,v)
      }, removeStorageSync:k=>localStorage.removeItem(k),getStorageInfoSync:()=>({keys:Object.keys(localStorage)}),
      showLoading:()=>log.push('loading'),hideLoading:()=>log.push('loaded'),
      setPreferredFramesPerSecond:fps=>log.push('fps:'+fps),
      showModal:o=>{modals.push(o.title);if(o.title==='隐私政策')q.privacyNotice=o.content
        else if(o.title==='分享小镇代码')o.success?.(q.wantCodeText?{cancel:true}:{confirm:true})
        else if(o.title==='长按全选并复制'){q.manualCode=o.content;o.success?.({confirm:true,content:'edited preview'})}
        else if(['收到一座小镇','分享这座大城镇'].includes(o.title))o.success?.({confirm:true})
        else if(o.editable)o.success?.({confirm:true,content:q.input??o.content})},
      getLaunchOptionsSync:()=>({}),
      createInnerAudioContext:()=>({paused:true,play(){this.paused=false;log.push('music')},pause(){this.paused=true},onError(){},onEnded(){},destroy(){}}),
      setClipboardData:o=>{q.clip=o.data;o.success()},getClipboardData:o=>o.success({data:q.clip}),
      previewImage:o=>{q.photo=o.current;log.push('postcard');o.success?.({})},
      ...Object.fromEntries(ev.map(n=>['on'+n,cb=>(events[n]??=[]).push(cb)]))
    }
    window.GameGlobal=seeded?{requestAnimationFrame:cb=>{frames.set(++frameId,cb);return frameId},cancelAnimationFrame:id=>frames.delete(id)}:{requestAnimationFrame:cb=>requestAnimationFrame(cb),cancelAnimationFrame:id=>cancelAnimationFrame(id)}
    host.getSystemInfoSync=host.getWindowInfo
    if(isTapTap) {
      host.getDeviceInfo=()=>({brand:'Xiaomi',model:xiaomiProfile?'24129PN74C':'other'})
      const fault=renderFallback && localStorage.getItem('qa.mrt')
      if (fault) {
        const gl=window.WebGL2RenderingContext.prototype
        const {drawBuffers,drawArrays}=gl
        window.qaMissingMrt=0
        if (fault==='unavailable') {
          gl.drawBuffers=function(buffers) {
            if(buffers[1]!==this.COLOR_ATTACHMENT1) return drawBuffers.call(this,buffers)
            window.qaMissingMrt++
            return drawBuffers.call(this,[buffers[0],this.NONE])
          }
        } else {
          gl.drawArrays=function(mode,first,count) {
            // The small capability test still works. Drop the real scene draws.
            if(count<=24 || this.getParameter(this.DRAW_BUFFER1)!==this.COLOR_ATTACHMENT1)
              return drawArrays.call(this,mode,first,count)
            window.qaMissingMrt++
            drawBuffers.call(this,[this.NONE,this.NONE])
            try { return drawArrays.call(this,mode,first,count) }
            finally { drawBuffers.call(this,[this.COLOR_ATTACHMENT0,this.COLOR_ATTACHMENT1]) }
          }
        }
      }
      // Exercise the additional-canvas fallback used by native Tap hosts.
      delete host.createOffscreenCanvas
      host.openPrivacyContract=o=>{log.push('privacy');o.success?.({})}
      host.showShareboard=o=>{if(!o.templateId)throw Error('Missing share template');q.card={templateId:o.templateId,sceneParam:o.sceneParam};o.success?.({})}
      host.saveImageToPhotosAlbum=o=>{q.album=o.filePath;log.push('album');o.success?.({})}
      host.hasHomeScreenWidgetAndPinned=o=>o.success({hasWidget:false,isAdded:false,isPinned:false})
      host.createHomeScreenWidget=o=>{log.push('widget');o.success?.({})}
      window.GameGlobal.tap=host
      window.GameGlobal.GameGlobal=window.GameGlobal
      window.tap=host
    } else {
      Object.assign(host,{loadSubpackage:o=>{log.push('pack:'+o.name);o.success()},shareAppMessage:o=>{q.card=o},
        showShareMenu(){},onShareAppMessage:cb=>(events.ShareAppMessage??=[]).push(cb)})
      window.wx=host
    }
    window.q={host,prefix,emit,tap,tick,letters,icons,log,modals,prefWrites,partialReads,get hud(){return hudCanvas},get screen(){return screen},
      menuShare(){return events.ShareAppMessage?.at(-1)?.()},
      resize(w,h,ratio){width=w;height=h;dpr=ratio;emit('WindowResize',{windowWidth:w,windowHeight:h})},
      select(label){const word=letters.findLast(v=>v.t===label);if(!word)return false;tap(word.x+2,word.y);return true}}
  },{device,seeded:appearance?appearanceCode:renderCheck?riverIsland:visual?fixture.code:null,controlsTown:(controls||branding||historical||renderFallback)?fixture.code:null,atlasIds,titleProbe:branding?gameTitle:null,isTapTap,renderCheck,xiaomiProfile,renderFallback})
  async function open() {
    await page.goto('http://littlecity.test')
    await page.addScriptTag({url:'http://littlecity.test/boot.js'})
    await page.waitForFunction(()=>q.log.includes('loaded')||q.modals.length,null,{timeout:90000})
    const errors=await page.evaluate(()=>q.modals.filter(x=>x.includes('未能')||x.includes('中断')))
    assert.deepEqual([errors,faults],[[],[]])
    await page.waitForFunction(()=>q.letters.length>0)
    if(isTapTap) {
      assert.equal(await page.evaluate(()=>typeof window.wx),'undefined')
      assert.ok(await page.evaluate(()=>q.log.includes('fps:60')),'TapTap uses the native 60 Hz scheduler')
    }
  }
  const words=()=>page.evaluate(()=>q.letters.map(w=>w.t))
  async function click(label) {
    try{await page.waitForFunction(l=>q.letters.some(v=>v.t===l),label,{timeout:8000})}
    catch{throw Error('找不到 '+label+'，当前画面 '+(await words()).join(' / '))}
    await page.evaluate(l=>q.select(l),label)
    await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))))
  }
  async function tap(x,y) {await page.evaluate(([x,y])=>q.tap(x,y),[x,y]);await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))))}
  const state=()=>page.evaluate(()=>{
    q.emit('Hide');q.emit('Show',{})
    const active=JSON.parse(localStorage.getItem(q.prefix+'active.v1')||'{}')
    return active.id ? [JSON.parse(localStorage.getItem(q.prefix+'town.v1.'+active.id))] : []
  })
  const shots=async name=>page.screenshot({path:path.join(qa,name.replace('微信版',platform+'版')+'.png')})
  const receiveSharedTown=()=>page.evaluate(({code,key})=>q.emit('Show',{scene:1001,query:{[key]:code}}),
    {code:fixture.code,key:isTapTap?'sceneParam':'town'})
  async function checkPrivacyTarget() {
    await page.waitForFunction(()=>q.letters.some(word=>word.t==='隐私政策'))
    const box=await page.evaluate(()=>{
      const label=q.letters.findLast(word=>word.t==='隐私政策')
      return {x:label.x,y:label.y,safe:q.host.getWindowInfo().safeArea}
    })
    const before=await page.evaluate(()=>q.log.filter(event=>event==='privacy').length)
    for(const dx of [-19.9,19.9]) for(const dy of [-19.9,19.9]) {
      const x=box.x+dx,y=box.y+dy
      assert.ok(x>=box.safe.left && x<box.safe.right && y>=box.safe.top && y<box.safe.bottom)
      await tap(x,y)
    }
    assert.equal(await page.evaluate(()=>q.log.filter(event=>event==='privacy').length),before+4)
  }
  function checkShareTitle(title,townName) {
    assert.ok(typeof title==='string' && title.includes(gameTitle) && title.includes(townName),'分享标题应同时显示正式游戏名和实际镇名：'+title)
    assert.doesNotMatch(title,/little\s*city/i)
  }
  async function checkTapSharing(code) {
    await page.evaluate(()=>{q.clip='';q.card=null})
    if((await words()).includes('用代码分享')) {
      await click('用代码分享')
      await page.waitForFunction(code=>q.clip===code,code)
      assert.equal(await page.evaluate(()=>q.card),null)
      return '复制完整小镇代码分享'
    }
    await click('分享给好友')
    await page.waitForFunction(()=>!!q.card)
    const share=await page.evaluate(()=>({card:q.card,clip:q.clip}))
    assert.ok(share.card.templateId)
    if(code.length<=1200) assert.equal(share.card.sceneParam,code,'分享参数应携带完整小镇代码')
    else {
      assert.equal(share.card.sceneParam,undefined)
      assert.equal(share.clip,code,'大型小镇的完整代码应复制到剪贴板')
    }
    return '打开带模板的 TapTap 分享面板'
  }
  async function checkBranding() {
    await open()
    const checks=[],shares=[]
    // The historical fixture and a freshly exported town can encode the same world differently.
    const {runnerImport}=await import('vite')
    const {module:{decodeTown,encodeTown}}=await runnerImport(path.join(root,'src/world/save.ts'),{resolve:{alias:{'@':path.join(root,'src')}}})
    const original=decodeTown(fixture.code)
    assert.equal(original.ok,true)
    const expectedCode=encodeTown(original.world)
    async function assertVisible(scene,subtitle) {
      const info=await page.evaluate(({gameTitle,subtitle})=>{
        // A sheet draws over the home bar. Read the lettering next to the
        // selected heading and verify that its pixels survived composition.
        const heading=q.letters.findLast(w=>w.t===subtitle)
        const brand=heading && q.letters.findLast(w=>w.t===gameTitle && Math.abs(w.x-heading.x)<2 && w.y<heading.y && heading.y-w.y<30)
        if(!brand?.box)return {labels:q.letters.map(w=>w.t)}
        const {left,right,top,bottom}=brand.box
        const {safeArea,windowWidth,windowHeight}=q.host.getWindowInfo(),capsule=q.host.getMenuButtonBoundingClientRect()
        const sx=q.hud.width/windowWidth,sy=q.hud.height/windowHeight
        const x=Math.floor(left*sx),y=Math.floor(top*sy),w=Math.max(1,Math.ceil(right*sx)-x),h=Math.max(1,Math.ceil(bottom*sy)-y)
        const rgba=q.hud.getContext('2d').getImageData(x,y,w,h).data
        const rgb=brand.ink.match(/\w\w/g).map(v=>parseInt(v,16)),glyphs=Array.from(gameTitle,()=>0)
        for(let i=0;i<rgba.length;i+=4) {
          if(rgba[i+3]>245 && rgb.every((v,c)=>Math.abs(rgba[i+c]-v)<22))glyphs[Math.floor((i/4%w)/w*glyphs.length)]++
        }
        const safe=left>=safeArea.left && right<=safeArea.right && top>=safeArea.top && bottom<=safeArea.bottom
        const clearOfCapsule=right<=capsule.left || left>=capsule.right || bottom<=capsule.top || top>=capsule.bottom
        return {box:brand.box,glyphs,safe,clearOfCapsule}
      },{gameTitle,subtitle})
      assert.ok(info.safe && info.clearOfCapsule && info.glyphs?.every(count=>count>0),scene+' 的正式游戏名必须完整可见、避让原生胶囊 '+JSON.stringify(info))
      checks.push({scene,subtitle,...info})
    }
    async function tapIcon(id) {
      await page.waitForFunction(id=>q.icons.some(v=>v.id===id),id)
      const icon=await page.evaluate(id=>q.icons.findLast(v=>v.id===id),id)
      await tap(icon.x,icon.y)
    }
    const initialName=(await state())[0].name
    for(const width of [390,320]) {
      if(width===320) {
        await page.setViewportSize({width,height:568})
        await page.evaluate(()=>q.resize(320,568,1))
        await page.waitForFunction(()=>GameGlobal.littleCityEnvironment.innerWidth===320)
        await receiveSharedTown()
        await page.waitForFunction(initial=>!q.letters.some(w=>w.t===initial) && q.letters.some(w=>w.t==='建造'),initialName)
      }
      const saved=(await state())[0],town=saved.name
      assert.deepEqual(decodeTown(saved.code),original,'当前小镇及导入副本应保留历史存档的完整世界')
      if(width===320)assert.notEqual(town,initialName,'导入副本后应使用新的实际镇名')
      await assertVisible(width+' 建造',town)
      if(isTapTap) await tapIcon('weather-clear')
      else await click('天气')
      assert.ok((await words()).includes('雷雨'))
      await assertVisible(width+' 天气滑条',town)
      await tap(width/2,285)
      await tapIcon('wings')
      await page.waitForFunction(()=>GameGlobal.littleCityEnvironment.__lc.view.getEyeCamera()!==null)
      await assertVisible(width+' 飞行',town)
      await click('回到全岛')
      await click(gameTitle)
      await assertVisible(width+' 手册','小镇手册')
      await click('发现图鉴')
      await assertVisible(width+' 图鉴','发现图鉴')
      await tapIcon('close')
      await click(town)
      await click('分享迁移')
      await assertVisible(width+' 分享面板','分享与迁移')
      if(isTapTap) {
        shares.push({width,town,mode:await checkTapSharing(expectedCode)})
        continue
      }
      await page.evaluate(()=>{q.card=null})
      await click('分享给好友')
      await page.waitForFunction(()=>!!q.card)
      const titles=await page.evaluate(()=>({button:q.card.title,menu:q.menuShare().title}))
      checkShareTitle(titles.button,town)
      checkShareTitle(titles.menu,town)
      shares.push({width,town,...titles})
    }
    assert.deepEqual(faults,[])
    return {citySha256:createHash('sha256').update(modules.city).digest('hex'),gameTitle,checks,shares,faults}
  }
  const townBuffers=()=>page.evaluate(()=>{
    const env=GameGlobal.littleCityEnvironment, renderer=env.__lcRenderer
    const render=renderer.render,passes=[]
    renderer.render=function(scene,camera,...args) {
      const target=this.getRenderTarget()
      if(target?.depthBuffer && !scene.overrideMaterial && scene.children.some(object=>object.geometry?.attributes?.ink))
        passes.push({scene,camera,target})
      return render.call(this,scene,camera,...args)
    }
    try { env.__lc.view.render(q.signals) } finally { renderer.render=render }
    const primary=passes[0]
    const town=passes.filter(v=>v.scene===primary.scene && v.camera===primary.camera).map(({target})=>({
      width:target.width,height:target.height,id:target.texture.uuid,attachments:target.textures.length,
      sampleableDepth:!!target.depthTexture,
    }))
    return {town,screen:[q.screen.width,q.screen.height],hud:[q.hud.width,q.hud.height]}
  })
  function assertTownLayout(town,expected) {
    const layout=town.map(target=>target.attachments).join(',')
    assert.ok(layout==='2' || layout==='1,1','城镇应使用双附件或两个单附件输出')
    if(expected) assert.equal(layout,expected)
    assert.deepEqual(town.map(t=>t.sampleableDepth),layout==='2'?[true]:[false,true])
    return layout
  }
  async function checkClimateControls() {
    const citySha256=createHash('sha256').update(modules.city).digest('hex')
    console.log('滑条回归 city.js SHA-256',citySha256)
    const modes=[
      {key:'time',name:'时间',ids:['run','dawn','day','dusk','night'],initial:'day',target:'dusk'},
      {key:'season',name:'季节',ids:['run','spring','summer','autumn','winter','festival'],initial:'summer',target:'autumn'},
      {key:'weather',name:'天气',ids:['auto','clear','cloudy','wind','fog','rain','storm','snow'],initial:'clear',target:'rain'},
    ]
    const [time,season,weather]=modes
    const prefs=()=>page.evaluate(()=>JSON.parse(q.host.getStorageSync(q.prefix+'settings.v1')))
    const writes=()=>page.evaluate(()=>q.prefWrites.length)
    const paint=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))
    const button=key=>page.evaluate(key=>q.icons.find(v=>v.id?.startsWith(key+'-')),key)
    const orbit=()=>page.evaluate(()=>GameGlobal.littleCityEnvironment.__lc.view.getCamera())
    const eye=()=>page.evaluate(()=>GameGlobal.littleCityEnvironment.__lc.view.getEyeCamera())
    const live=()=>page.evaluate(()=>({
      time:q.signals.holding,season:q.signals.seasonHolding,weather:q.signals.weatherHolding,
      phase:q.signals.time.phase,year:q.signals.season.year,kind:q.signals.weather.kind
    }))
    async function launch() {
      await open()
      await page.waitForFunction(()=>q.icons.some(i=>i.id==='wings'))
      await page.evaluate(()=>{
        const view=GameGlobal.littleCityEnvironment.__lc.view, render=view.render
        view.render=function(signals,...args) {q.signals=signals;return render.call(this,signals,...args)}
      })
      await page.waitForFunction(()=>q.signals?.time)
    }
    async function touch(phase,point) {
      await page.evaluate(({phase,x,y})=>q.emit('Touch'+phase,{changedTouches:[{identifier:7,clientX:x,clientY:y}]}),{phase,...point})
      await paint()
    }
    async function header(mode) {
      const icon=await button(mode.key)
      assert.ok(icon,'主画面入口 '+mode.name)
      await tap(icon.x,icon.y)
    }
    async function rail(mode) {
      const marks=await page.evaluate(({key,ids})=>{
        const anchor=q.icons.find(i=>i.id?.startsWith(key+'-'))
        if(!anchor)return []
        return ids.map(id=>q.icons.findLast(i=>i.id===key+'-'+id && i.y>anchor.y+35)??null)
      },mode)
      assert.ok(marks.length===mode.ids.length && marks.every(Boolean),mode.name+'滑条必须绘出完整刻度 '+JSON.stringify(marks))
      const first=marks[0],last=marks.at(-1)
      const step=(last.x-first.x)/(marks.length-1)
      assert.ok(marks.every((v,i)=>Math.abs(v.x-first.x-i*step)<.25 && v.y===first.y))
      return {marks,point:index=>({x:first.x+index*step,y:first.y-33})}
    }
    async function closed() {
      return page.evaluate(()=>{
        const climate=q.icons.filter(i=>/^(time|season|weather)-/.test(i.id))
        return climate.length===3
      })
    }
    async function thumb(y) {
      // Find the original yellow knob in the real transparent HUD, in logical pixels.
      return page.evaluate(y=>{
        const c=q.hud, d=c.width/q.host.getWindowInfo().windowWidth
        const row=c.getContext('2d').getImageData(1,Math.round(y*d),c.width-1,1).data
        const xs=[]
        for(let i=0;i<row.length;i+=4)if(row[i]===255 && row[i+1]===217 && row[i+2]===110 && row[i+3]===255)xs.push(i/4+1)
        return xs.length?(xs[0]+xs.at(-1)+1)/(2*d):null
      },y)
    }
    async function snap(point) {
      const end=Date.now()+6000
      let x
      do { await paint(); x=await thumb(point.y) } while((x===null || Math.abs(x-point.x)>1) && Date.now()<end)
      assert.ok(x!==null && Math.abs(x-point.x)<=1,'滑块吸附像素位置 '+x+'，应为 '+point.x)
      return x
    }
    async function mainButtons(expected) {
      const {icons,header,menu,safe,w,h}=await page.evaluate(()=>({
        icons:q.icons.filter(i=>/^(time|season|weather)-/.test(i.id)),header:q.letters.map(v=>v.t),
        menu:q.host.getMenuButtonBoundingClientRect(),safe:q.host.getWindowInfo().safeArea,
        w:q.host.getWindowInfo().windowWidth,h:q.host.getWindowInfo().windowHeight
      }))
      assert.deepEqual(icons.map(v=>v.id),modes.map(m=>m.key+'-'+expected[m.key]))
      for(const [i,m] of modes.entries()) {
        const p=icons[i]
        assert.equal(header.includes(m.name),!isTapTap)
        assert.ok(p.x>p.w/2 && p.x+p.w/2<w && p.y-p.h/2>menu.bottom && p.y+p.h/2<h-20)
        if(isTapTap) {
          assert.equal(p.w,27)
          assert.ok(p.x-22>=safe.left && p.x+22<=safe.right && p.y-22>=Math.max(safe.top,menu.bottom) && p.y+22<=safe.bottom)
          if(i)assert.equal(p.x-icons[i-1].x,45)
        }
        if(i)assert.ok(p.x-icons[i-1].x>37,'入口点击区域分开')
      }
      return {width:w,height:h,buttons:icons.map(({id,x,y,w,h})=>({id,x,y,w,h}))}
    }
    async function checkClimateHitAreas(layout) {
      if(!isTapTap)return
      for(const [i,p] of layout.buttons.entries()) {
        // Half a logical pixel inside each corner of the 44px touch area, outside the visible card.
        for(const dy of [-21.5,21.5]) {
          await tap(p.x-21.5,p.y+dy)
          await rail(modes[i])
          await tap(p.x+21.5,p.y+dy)
          assert.ok(await closed(),modes[i].name+'图标边缘可收起同一滑条')
        }
      }
    }
    const evidence=[]
    await launch()
    if(isTapTap) {
      const buffers=await townBuffers()
      assert.deepEqual(buffers.hud,buffers.screen)
      assert.deepEqual(buffers.screen,[device.width*device.dpr,device.height*device.dpr])
      assertTownLayout(buffers.town)
      for(const {width:w,height:h} of buffers.town) {
        assert.ok(w*h<=720*1280 && w>=device.width && h>=device.height,'城镇分辨率在 GPU 预算内且覆盖逻辑像素')
      }
    }
    const initial=Object.fromEntries(modes.map(m=>[m.key,m.initial]))
    const manual=Object.fromEntries(modes.map(m=>[m.key,m.target]))
    const automatic=Object.fromEntries(modes.map(m=>[m.key,m.ids[0]]))
    const normal=await mainButtons(initial)
    await checkClimateHitAreas(normal)
    await shots('微信版-三项环境控制')
    // Establish that our outside tap really can build. Restore the original town first.
    await click('房屋')
    const legacyCode=(await state())[0].code
    let editPoint,edited
    for(const [x,y] of [[195,385],[198,354],[165,383],[204,422],[180,359],[140,410]]) {
      await tap(x,y)
      edited=(await state())[0].code
      if(edited!==legacyCode){editPoint={x,y};break}
    }
    assert.ok(editPoint,'测试小镇必须有可建设的外部点击位置')
    const undo=await page.evaluate(()=>q.icons.find(i=>i.id==='undo'))
    await tap(undo.x,undo.y)
    // The first edit upgrades the historical fixture to the current serialization.
    const startCode=(await state())[0].code
    assert.ok(startCode!==edited,'撤销应恢复实际测试内的房屋变更')
    const second=await button(time.key)
    await page.evaluate(({map,second})=>{
      const send=(phase,id,p)=>q.emit('Touch'+phase,{changedTouches:[{identifier:id,clientX:p.x,clientY:p.y}]})
      send('Start',3,map)
      send('Start',4,second)
      send('End',4,second)
      send('End',3,map)
    },{map:editPoint,second})
    await paint()
    await rail(time)
    assert.ok((await state())[0].code===startCode,'第二指开滑条应取消第一指待触发的建造')
    await paint()
    if(!await closed())await header(time)
    const initialCamera=await orbit()
    for(const mode of modes) {
      await header(mode)
      const track=await rail(mode), target=mode.ids.indexOf(mode.target), from=mode.ids.indexOf(mode.initial)
      const before=await prefs(), beforeWrites=await writes(), begin=await live()
      const mid=track.point(target-.67), end=track.point(target-.23)
      await touch('Start',track.point(from))
      await touch('Move',mid)
      const middle=await live(),midThumb=await thumb(mid.y)
      await touch('Move',end)
      const preview=await live(),endThumb=await thumb(end.y)
      assert.ok(midThumb!==null && endThumb!==null && Math.abs(midThumb-mid.x)<1.5 && Math.abs(endThumb-end.x)<1.5,mode.name+'滑块应跟随触点')
      if(mode===weather) {
        assert.equal(middle.weather,mode.ids[target-1])
        assert.equal(preview.weather,mode.target)
      } else {
        const phase=mode===time?'phase':'year'
        assert.ok(Math.abs(middle[phase]-begin[phase])>1e-6 && Math.abs(preview[phase]-middle[phase])>1e-6,mode.name+'连续拖动须推进实际渲染信号')
      }
      assert.deepEqual(await prefs(),before,'预览不改存档')
      assert.equal(await writes(),beforeWrites,'预览不触发写入')
      await touch('End',end)
      const final=track.point(target)
      const savedX=await snap(final)
      assert.equal((await prefs())[mode.key],mode.target)
      assert.equal((await live())[mode.key],mode.target)
      assert.equal(await writes(),beforeWrites+1,'每次变更只提交一次')
      await shots('微信版-'+mode.name+'滑条')
      evidence.push({mode:mode.key,midThumb,endThumb,savedX,midSignal:middle[mode===time?'phase':mode===season?'year':'weather'],previewSignal:preview[mode===time?'phase':mode===season?'year':'weather']})
    }
    // Use the verified buildable tap to close the last slider.
    await tap(editPoint.x,editPoint.y)
    assert.ok(await closed(),'点击外部后收起')
    assert.equal((await state())[0].code,startCode,'点击卡片与外部关闭都不能穿透到建造操作')
    assert.deepEqual(await orbit(),initialCamera,'拖动时固定轨道镜头')
    await launch()
    await mainButtons(manual)
    for(const m of modes) {
      assert.equal((await prefs())[m.key],m.target)
      assert.equal((await live())[m.key],m.target)
      await header(m)
      const track=await rail(m)
      await snap(track.point(m.ids.indexOf(m.target)))
    }
    await header(weather)
    assert.ok(await closed(),'重按同一入口收起')
    await click('对照小镇')
    const labels=await words()
    assert.ok(labels.includes('小镇手册') && !modes.some(m=>labels.includes(m.name)),'手册中无重复的环境入口')
    const closeBook=await page.evaluate(()=>q.icons.findLast(i=>i.id==='close'))
    await tap(closeBook.x,closeBook.y)
    // Compact phone, all stops and all three automatic modes remain directly touchable.
    await page.setViewportSize({width:320,height:568})
    await page.evaluate(()=>q.resize(320,568,2))
    await page.waitForFunction(()=>GameGlobal.littleCityEnvironment.innerWidth===320)
    await paint()
    const compact=await mainButtons(manual)
    await checkClimateHitAreas(compact)
    if(isTapTap)await shots('TapTap版-小屏环境入口')
    for(const mode of modes) {
      await header(mode)
      const track=await rail(mode), first=track.marks[0]
      assert.ok(track.marks.every(i=>i.x-i.w/2>=0 && i.x+i.w/2<=320))
      await tap(first.x,first.y)
      assert.equal((await prefs())[mode.key],mode.ids[0],'点击首档，存储自动模式')
      assert.equal((await live())[mode.key],mode.ids[0],'渲染使用对应自动模式')
      await snap(track.point(0))
    }
    await shots('微信版-小屏天气滑条')
    const track=await rail(weather), beforeCancel=await writes(), beforeWeather=await live()
    const storm=track.point(weather.ids.indexOf('storm'))
    await touch('Start',track.point(0))
    await touch('Move',storm)
    assert.equal((await live()).weather,'storm')
    await touch('Cancel',storm)
    assert.ok(await closed(),'系统触摸取消应收起弹层')
    assert.equal((await live()).weather,'auto')
    assert.equal((await live()).kind,beforeWeather.kind,'取消后恢复预览前的自然天气')
    assert.equal(await writes(),beforeCancel,'取消不保存')
    const buildTargets=isTapTap ? (await townBuffers()).town.map(t=>t.id) : null
    const wings=await page.evaluate(()=>q.icons.find(i=>i.id==='wings'))
    if(isTapTap) {
      await page.evaluate(()=>{
        const view=GameGlobal.littleCityEnvironment.__lc.view
        const prepare=view.prepareEye.bind(view)
        const gate=new Promise(done=>{q.finishFlightPreparation=done})
        view.prepareEye=()=>{
          q.flightPreparationStarted=true
          return Promise.all([prepare(),gate]).then(()=>undefined)
        }
      })
      await tap(wings.x,wings.y)
      await page.waitForFunction(()=>q.flightPreparationStarted && q.letters.some(w=>w.t.startsWith('正在准备飞行')))
      await tap(wings.x,wings.y)
      await page.waitForFunction(()=>!q.letters.some(w=>w.t.startsWith('正在准备飞行')))
      assert.equal(await eye(),null,'取消准备时玩家仍在建造视角')
      await page.evaluate(()=>q.finishFlightPreparation())
    }
    await tap(wings.x,wings.y)
    await page.waitForFunction(()=>GameGlobal.littleCityEnvironment.__lc.view.getEyeCamera()!==null)
    if(isTapTap) assert.deepEqual((await townBuffers()).town.map(t=>t.id),buildTargets,'建造和飞行复用同一对城镇绘制目标')
    const orientation=await eye()
    await header(time)
    const flightRail=await rail(time), night=flightRail.point(time.ids.indexOf('night'))
    const flightWrites=await writes()
    await touch('Start',flightRail.point(0))
    await touch('Move',night)
    assert.equal((await live()).time,'night')
    await page.evaluate(()=>{q.emit('Hide');q.emit('Show',{})})
    await paint()
    assert.equal((await live()).time,'run','切后台打断拖动后恢复昼夜流逝')
    assert.equal(await writes(),flightWrites)
    assert.ok(await closed())
    const direction=await eye()
    assert.ok(direction && Math.abs(direction.yaw-orientation.yaw)<1e-6 && Math.abs(direction.pitch-orientation.pitch)<1e-6,'飞行中拖动滑条不旋转镜头')
    const partialReads=await page.evaluate(()=>q.partialReads.splice(0))
    assert.ok(partialReads.some(r=>r.height<r.canvasHeight/2),'滑块移动应在离屏 HUD 上读取局部像素')
    const pad=await page.evaluate(()=>{const label=q.letters.findLast(v=>v.t==='前');return {x:label.x,y:label.y+31}})
    await touch('Start',pad)
    const ahead={x:pad.x+10,y:pad.y-20}
    await touch('Move',ahead)
    await touch('End',ahead)
    const padReads=await page.evaluate(()=>q.partialReads.slice())
    assert.ok(padReads.some(r=>r.y>r.canvasHeight/2 && r.width*r.height<r.canvasWidth*r.canvasHeight*.1),'摇杆移动只读取屏幕下方的小块纹理')
    await click('回到全岛')
    assert.equal(await eye(),null)
    assert.equal((await state())[0].code,startCode)
    await page.setViewportSize({width:device.width,height:device.height})
    await launch()
    await mainButtons(automatic)
    for(const m of modes)assert.equal((await live())[m.key],automatic[m.key],'自动模式重启后仍然生效')
    assert.deepEqual(faults,[])
    assert.deepEqual(await page.evaluate(()=>q.modals),[])
    return {
      citySha256,normal,compact,manual,automatic,evidence,
      hudPartialReads:partialReads.slice(0,3),flightPadReads:padReads.slice(0,3),faults,checks:[
        ...(isTapTap?['390 与 320 像素宽度仅显示三个状态图标，逐一点击三个 44×44 触区的四角均可展开与收起对应滑条']:[]),
        '三条轨道按原作顺序显示全部刻度，实际触摸拖动实时改变渲染信号和滑块像素位置',
        '预览期间不写入设置，松手保存最近档位并吸附，重启恢复确认选择',
        '点击刻度切换三种自动模式，系统取消与后台中断还原自动状态，重启后继续使用',
        '滑条覆盖建造和飞行手势，小屏仍可操作全部刻度和飞行入口',
      ]}
  }
  if(appearance) {
    const {checkTownAppearance}=await import('./tap-town-appearance.mjs')
    const missing=process.argv.includes('--missing-diffuse')
    await checkTownAppearance(page,path.join(qa,missing?'颜色附件失写':'正常绘图'),
      process.env.LC_QA_XHS_REFERENCE || path.join(visualArchive,'H5-最早版本回放','小红书固定10帧'),createHash('sha256').update(modules.city).digest('hex'),missing)
    assert.deepEqual(faults,[])
  } else if(renderCheck) {
    const mode=process.argv.includes('--standard-gl')?'standard':process.argv.includes('--ignore-view')?'backing':process.argv.includes('--no-readback')?'no-readback':'legacy'
    const noParallel=process.argv.includes('--no-parallel-shaders') || process.argv.includes('--opening-material')
    const material=noParallel?'no-parallel':process.argv.includes('--full-material')?'full':'auto'
    await checkRiverRendering(page,qa,createHash('sha256').update(modules.city).digest('hex'),mode,material)
    assert.deepEqual(faults,[])
  } else if(renderFallback) {
    const observations=[]
    async function currentLayout(fault,expected) {
      await page.evaluate(fault=>localStorage.setItem('qa.mrt',fault),fault)
      await open()
      await page.evaluate(()=>{
        const view=GameGlobal.littleCityEnvironment.__lc.view,render=view.render
        view.render=function(signals,...args){q.signals=signals;return render.call(this,signals,...args)}
      })
      await page.waitForFunction(()=>q.signals)
      const {town}=await townBuffers()
      const layout=assertTownLayout(town,expected)
      const dropped=await page.evaluate(()=>window.qaMissingMrt||0)
      if(fault) assert.ok(dropped>0,'同一城镇必须实际触发故障注入')
      observations.push({fault,layout,dropped})
    }
    await page.goto('http://littlecity.test')
    // Real devices may still have the setting that selected the 1.0.6 colour-depth route.
    await page.evaluate(()=>localStorage.setItem('littlecity.tap.depthMode.v1','compatibility'))
    await currentLayout('','2')
    const original=(await state())[0].code
    await currentLayout('unavailable','1,1')
    await currentLayout('late','1,1')
    assert.equal((await state())[0].code,original)
    assert.deepEqual(faults,[])
    await writeFile(path.join(qa,'绘制自动回退.json'),JSON.stringify({citySha256:createHash('sha256').update(modules.city).digest('hex'),observations,preservedTown:true,faults},null,2)+'\n')
  } else if(performanceRun) {
    const metrics=await measureTapPerformance(page,device,{historical})
    assert.deepEqual(faults,[])
    const town=historical?'旧存档':'新岛'
    const result={town,citySha256:createHash('sha256').update(modules.city).digest('hex'),...metrics}
    await writeFile(path.join(qa,'核显性能-'+town+'.json'),JSON.stringify(result,null,2)+'\n')
    console.log(JSON.stringify(result,null,2))
  } else if(visual) {
    await captureHighDpi({page,visual,device,qa,fixture,faults,sha256:createHash('sha256').update(modules.city).digest('hex')})
  } else if(branding) {
    const result=await checkBranding()
    await writeFile(path.join(qa,'正式游戏名称回归.json'),JSON.stringify(result,null,2)+'\n')
    console.log(JSON.stringify({citySha256:result.citySha256,checked:result.checks.length,shares:result.shares,faults},null,2))
  } else if(controls) {
    const result=await checkClimateControls()
    await writeFile(path.join(qa,'时间季节天气滑条回归.json'),JSON.stringify(result,null,2)+'\n')
    console.log(JSON.stringify(result,null,2))
  } else {
  await open()
  if(isTapTap) {
    await checkPrivacyTarget()
    steps.push('新玩家首屏的隐私政策可点击，40×40 逻辑像素范围四角均能调起官方接口')
    await open()
  }
  // Start with one fixed historical town and prove that the onShow share callback can import it.
  await receiveSharedTown()
  await page.waitForFunction(()=>q.letters.some(w=>w.t==='导入的小镇'),null,{timeout:45000})
  steps.push('启动、'+platform+'分享参数导入旧版小镇')
  const original=await state()
  assert.ok(original.length)
  await click('房屋')
  let placed=null
  for(const point of [[195,385],[198,354],[165,383],[204,422],[180,359],[140,410]]) {
    await tap(...point)
    const after=await state()
    if(after[0]?.code!==original[0].code){placed=after[0].code;break}
  }
  if(!placed){console.error(await words(),await page.evaluate(()=>[q.modals,Object.keys(localStorage)]));await shots('调试-放置')}
  assert.ok(placed,'点按城镇应放下一栋房屋')
  await tap(26,592);assert.equal((await state())[0].code,original[0].code,'撤销')
  await tap(70,592);assert.equal((await state())[0].code,placed,'重做')
  steps.push('触摸放置房屋、撤销、重做、切后台保存')
  await open()
  assert.equal((await state())[0].code,placed)
  steps.push('关闭重开恢复最后编辑')
  if(isTapTap) {
    await page.setViewportSize({width:320,height:568})
    await page.evaluate(()=>q.resize(320,568,devicePixelRatio))
    await page.waitForFunction(()=>GameGlobal.littleCityEnvironment.innerWidth===320)
    await checkPrivacyTarget()
    await page.evaluate(()=>{q.host.openPrivacyContract=o=>o.fail({})})
    await click('隐私政策')
    await page.waitForFunction(()=>q.privacyNotice?.includes('隐私政策暂未打开'))
    await page.evaluate(()=>{delete q.host.openPrivacyContract})
    await click('隐私政策')
    await page.waitForFunction(()=>q.privacyNotice?.includes('当前版本无法打开隐私政策'))
    assert.equal((await state())[0].code,placed,'查看隐私政策及失败重试均不会在岛上放置方块')
    await page.setViewportSize({width:device.width,height:device.height})
    await open()
    steps.push('320 像素宽旧存档首屏的隐私入口避开安全区，接口失败及旧客户端显示对应提示，原城镇保存完整')
  }
  await shots('微信版-建造画面')
  await click('导入的小镇');await click('分享迁移')
  if(!isTapTap || (await words()).includes('复制小镇代码')) {
    await click('复制小镇代码')
    assert.equal(await page.evaluate(()=>q.clip),placed)
    await click('导入的小镇');await click('分享迁移')
  }
  if(isTapTap) {
    steps.push(await checkTapSharing(placed))
    const exportLabel = await page.evaluate(()=>q.card?'复制小镇代码':'用代码分享')
    await page.evaluate(()=>{q.originalCopy=q.host.setClipboardData;q.host.setClipboardData=o=>o.fail({});q.photo=null})
    await click('导入的小镇');await click('分享迁移');await click(exportLabel)
    if (placed.length<=2331) {
      await page.waitForFunction(()=>q.photo?.startsWith('data:image/png'))
      const qr=await page.evaluate(()=>q.photo)
      await writeFile(path.join(qa,'小镇代码复制失败回退.png'),Buffer.from(qr.split(',')[1],'base64'))
      await writeFile(path.join(qa,'小镇代码复制失败回退.sha256'),createHash('sha256').update(placed).digest('hex')+'\n')
      await page.evaluate(()=>{delete q.host.setClipboardData;q.wantCodeText=true})
      await click('导入的小镇');await click('分享迁移');await click(exportLabel)
    }
    await page.waitForFunction(code=>q.manualCode===code,placed)
    assert.equal((await state())[0].code,placed,'关闭手动复制对话框应保留原存档')
    await page.evaluate(()=>{q.host.setClipboardData=q.originalCopy;q.wantCodeText=false})
    steps.push('系统剪贴板拒绝写入时仍能导出完整存档，手动复制不会改动城市')
    await click('导入的小镇');await click('分享迁移');await click('查看小镇明信片')
    await page.waitForFunction(()=>q.log.includes('postcard'))
    assert.ok(await page.evaluate(()=>q.photo.startsWith('data:image/jpeg')))
    const postcardColors=await page.evaluate(async()=>{
      const photo=new Image()
      photo.src=q.photo
      await photo.decode()
      const tile=document.createElement('canvas')
      tile.width=tile.height=32
      const ctx=tile.getContext('2d')
      ctx.drawImage(photo,0,0,32,32)
      const data=ctx.getImageData(0,0,32,32).data, colors=new Set()
      for(let i=0;i<data.length;i+=4)colors.add((data[i]>>4)*256+(data[i+1]>>4)*16+(data[i+2]>>4))
      return colors.size
    })
    assert.ok(postcardColors>=12,'同步导出的明信片须包含实际城镇画面')
    await click('导入的小镇');await click('分享迁移');await click('保存小镇明信片')
    await page.waitForFunction(()=>q.log.includes('album'))
    assert.ok(await page.evaluate(()=>q.album.startsWith('data:image/jpeg')))
    steps.push('生成当前小镇的明信片、预览并调用原生相册保存')
    await click('导入的小镇');await click('小镇设置');await click('隐私政策')
    await page.waitForFunction(()=>q.log.includes('privacy'))
    await click('添加到桌面')
    await page.waitForFunction(()=>q.log.includes('widget'))
    steps.push('从小镇设置唤起原生桌面小组件请求')
    steps.push('小镇设置可以直接打开平台隐私政策')
    await open()
    await page.evaluate(code=>{q.clip=code},fixture.code)
    await click('导入的小镇');await click('分享迁移');await click('导入小镇代码')
    await page.waitForFunction(()=>q.modals.includes('导入小镇代码'))
    assert.equal((await state())[0].code,original[0].code)
    steps.push('手动导入剪贴板小镇代码')
  } else {
    await click('分享给好友')
    await page.waitForFunction(()=>!!q.card)
    checkShareTitle(await page.evaluate(()=>q.card.title),original[0].name)
    assert.ok(await page.evaluate(()=>q.card.imageUrl.startsWith('data:image/jpeg')))
    steps.push('复制完整存档、生成明信片并构造微信分享卡片')
  }
  await click('飞行')
  await page.waitForFunction(()=>GameGlobal.littleCityEnvironment.__lc.view.getEyeCamera()!==null)
  await click('回到全岛')
  steps.push('飞行进入与返回全岛')
  await click('导入的小镇');await click('发现图鉴')
  await shots('微信版-发现图鉴')
  steps.push('游戏内中文图鉴')
  assert.deepEqual(faults,[])
  const expectedModals=isTapTap?['分享这座大城镇','导入小镇代码']:['分享这座大城镇']
  assert.deepEqual(await page.evaluate(expected=>q.modals.filter(s=>!expected.includes(s)),expectedModals),[])
  const result={type:'本地'+platform+'接口适配器 + Chromium WebGL 2',steps,fixture:fixture.name,
    citySha256:createHash('sha256').update(modules.city).digest('hex'),faults}
  await writeFile(path.join(qa,'整包回归.json'),JSON.stringify(result,null,2)+'\n')
  console.log(JSON.stringify(result,null,2))
  }
} catch(e) {
  console.error(e)
  process.exitCode=1
} finally { await browser.close() }
