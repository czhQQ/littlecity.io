import { createModel, type Settings } from './model'
import { createClimateControls } from './climate'
import { createWechatRenderer } from './renderer'
import { createHud } from './hud'
import { bindTouch } from './input'
import { createPacks, createMusicPlayer, createSharing } from './platform'
import { raidsOf } from '@/life/raid/raids'
import { createStatsWatch } from '@/ui/stats/watch'
import { isLandTool, type ItemId } from '@/ui/pieces'
import { setSoundStorage } from '@/life/sound/volume'
import { currentAudio } from '@/life/sound/context'
import { t } from '@/i18n'
import { addToDesktop } from '../taptap/platform'
import { isTapTap } from './target'
import { createTapSession } from '../taptap/session'
import { depthPreferenceKey, type DepthPreference } from '../taptap/depth-check'

export function start(wx:any, screen:any, env:any) {
  let size=env.viewport()
  env.setViewport(size)
  const load=createPacks(wx)
  let device: {brand?:string; model?:string} | undefined, depthPreference:DepthPreference='auto'
  if (isTapTap) {
    try { device=wx.getDeviceInfo?.() } catch { /* The functional probe still checks unknown devices. */ }
    try {
      const stored=env.localStorage.getItem(depthPreferenceKey)
      if (stored==='hardware' || stored==='compatibility') depthPreference=stored
    } catch { /* The initial setting is automatic. */ }
  }
  const render=createWechatRenderer(screen,size.width,size.height,size.pixelRatio,device,depthPreference)
  // Three has established the screen's real backing size, including its GPU
  // limit. Use identical pixels for the text pass to avoid a second resample.
  const hudViewport=()=>({...size,backingWidth:screen.width,backingHeight:screen.height})
  const surface=env.offscreen('2d',screen.width,screen.height)
  const guideImage=(id:string,cb:(image:any)=>void)=>{
    load('guide').then(()=>{
      const image=wx.createImage()
      image.onload=()=>cb(image)
      image.onerror=()=>cb(null)
      image.src='guide/'+id+'.webp'
    },()=>cb(null))
  }
  const hud=createHud(surface,hudViewport(),(name,value)=>{void action(name,value).catch(e=>{console.error(e);hud.toast('这个操作暂时未完成，请重试。')})},guideImage,wx.createImage())
  const music=createMusicPlayer(wx,load,hud.toast)
  let needsSync=true
  let started=false
  setSoundStorage(()=>({getItem:key=>key==='little-city.sound' && started ? (model.settings.sound?'on':'off') : env.localStorage.getItem(key), setItem:env.localStorage.setItem}))
  const model=createModel(wx,{
    changed:()=>{needsSync=true},
    notice:hud.toast,
    opened:seed=>{hud.touchCancel();render.reset(seed);needsSync=true},
    show:render.show,
    prepareDrawing:render.view.prepareTown
  })
  started=true
  const {game,tool,settings}=model
  const climate=createClimateControls(()=>render.signals,settings)
  const stats=createStatsWatch({shape:()=>game.shape})
  const director=render.mischief
  director.connect({begin:()=>game.begin(),apply:edits=>game.editAll(edits),end:()=>game.end(),abort:()=>{game.abort()},edit:edits=>game.editAll(edits),amend:edits=>game.amend(edits)})
  director.rebuild=settings.rebuild
  raidsOf(render.view.stage).auto=settings.raiders
  render.signals.hold(settings.time)
  if(settings.season!=='run')render.signals.holdSeason(settings.season)
  if(settings.weather!=='auto')render.signals.holdWeather(settings.weather)
  music.enable(settings.sound && settings.music)
  let xMove=0,zMove=0,yMove=0
  let flightRequest: object | undefined, flightReady=false
  function cancelFlightRequest() {
    if (!flightRequest) return
    flightRequest=undefined
    hud.setState({preparingFlight:false})
  }
  function refresh() {
    needsSync=false
    hud.setState({...settings,item:tool.item,style:tool.style,swatch:tool.swatch,length:tool.item!=='idle'&&isLandTool(tool.item)?tool.brush:tool.length,
      townName:model.townName,canUndo:game.canUndo||director.active,canRedo:game.canRedo,flying:render.flying,
      canSkip:model.growth.active,busy:model.searching?'正在寻找合适的岛屿…':model.growth.active?'小镇正在生长…':false})
  }
  const share=createSharing(wx,model,(card)=>{
    render.view.render(render.signals)
    try {
      const w=screen.width,h=screen.height
      const cw=card?Math.min(w,Math.floor(h*1.25)):w, ch=card?Math.min(h,Math.floor(w/1.25)):h
      return screen.toTempFilePathSync({x:Math.floor((w-cw)/2),y:Math.floor((h-ch)/2),width:cw,height:ch,fileType:'jpg',quality:.94})
    } finally {render.overlay(surface,false)}
  },hud.toast)
  const session=isTapTap && createTapSession(wx,import.meta.env.VITE_TAPTAP_AUTH_ORIGIN,status=>hud.setState({loginStatus:status}))
  if (session) hud.setState({loginStatus:'未登录'})
  if (isTapTap) hud.setState({
    depthPreference, activeDepth:render.nativeDepth,
    showPrivacy:true,
    codeShareOnly:share.codeShareOnly,
    canAddToDesktop:typeof wx.createHomeScreenWidget === 'function',
    canSavePostcard:typeof wx.saveImageToPhotosAlbum === 'function',
  })
  async function towns(){ hud.setState({towns:await model.towns(),townName:model.townName}) }
  async function action(name:string,value?:string|number|boolean) {
    if (isTapTap && name==='depthMode' && (value==='compatibility' || value==='hardware' || value==='auto')) {
      try { env.localStorage.setItem(depthPreferenceKey,value) }
      catch { hud.toast('画面设置未保存，请重试。'); return }
      depthPreference=value
      hud.setState({depthPreference})
      hud.toast('设置已保存，重新打开游戏后生效。')
      return
    }
    if (name==='privacy' && isTapTap) {
      // Native feedback remains readable even while the welcome town is growing.
      const explain=(content:string)=>wx.showModal({title:'隐私政策',content,showCancel:false,confirmText:'知道了'})
      if (!wx.openPrivacyContract) {
        explain('当前版本无法打开隐私政策，请更新 TapTap 后重试。')
        return
      }
      const retry=()=>explain('隐私政策暂未打开，请返回后再点一次重试。')
      try {
        wx.openPrivacyContract({fail:retry})
      } catch { retry() }
      return
    }
    model.dismissWelcome()
    switch(name){
      case 'previewTime': climate.preview('time',Number(value));return
      case 'previewSeason': climate.preview('season',Number(value));return
      case 'previewWeather': climate.preview('weather',Number(value));return
      case 'cancelClimate':
        if(value==='time' || value==='season' || value==='weather')climate.cancel(value)
        return
      case 'time':case 'weather':case 'season':
        if(value===settings[name] || model.setSetting(name,value as Settings[typeof name]))climate.commit(name)
        return
      case 'item': render.hand.drop();tool.item=value as ItemId|'idle';tool.length=1;tool.brush=1;break
      case 'swatch':tool.swatch=value as 'auto'|number;break
      case 'style':tool.style=Number(value);break
      case 'length':if(tool.item!=='idle' && isLandTool(tool.item))tool.brush=Number(value);else tool.length=Number(value);break
      case 'undo':if(!render.undoMischief())model.undo();break
      case 'redo':model.redo();break
      case 'fit':render.home();break
      case 'fly':{
        if(flightRequest){cancelFlightRequest();return}
        if(isTapTap && !render.flying && !flightReady && render.view.prepareEye){
          const ticket={}, town=render.signals
          flightRequest=ticket
          hud.setState({preparingFlight:true})
          try {
            // Show the cancel control while the builder remains playable.
            await new Promise<void>(done=>env.requestAnimationFrame(done))
            if(flightRequest!==ticket)return
            await render.view.prepareEye()
            flightReady=true
            if(flightRequest!==ticket || !visible || render.signals!==town)return
          } finally { if(flightRequest===ticket)cancelFlightRequest() }
        }
        render.fly(!render.flying)
        if(!render.flying)render.home()
        xMove=zMove=yMove=0;break
      }
      case 'flyMove':{ const v=String(value).split(',');xMove=Number(v[0]);zMove=Number(v[1]);render.flyMove(xMove,zMove,yMove);return }
      case 'flyRise':yMove=Number(value);render.flyMove(xMove,zMove,yMove);return
      case 'grow':if(director.active)render.undoMischief();director.reset();await model.grow(String(value));break
      case 'skipGrowth':model.skipGrowth();break
      case 'newIsland':await model.newIsland(String(value));break
      case 'refreshGuide':hud.setState({guide:model.guide()});return
      case 'refreshTowns':await towns();return
      case 'loadTown':{const reason=model.openTown(String(value));if(reason)hud.toast(reason);break}
      case 'renameTown':{
        const town=(await model.towns()).find(t=>t.id===value)
        if(!town) break
        const r=await share.modal({title:'小镇的新名字',editable:true,content:town.name,placeholderText:'输入小镇名字',confirmText:'保存'})
        if(r.confirm){hud.toast(model.renameTown(town.id,String(r.content||''))?'小镇已改名':'这个名字未能保存');await towns()}
        break
      }
      case 'deleteTown':{
        const town=(await model.towns()).find(t=>t.id===value)
        if(!town)break
        const r=await share.modal({title:'删除小镇存档',content:'确定删除「'+town.name+'」吗？删除后无法恢复。',confirmText:'删除',confirmColor:'#ab443e'})
        if(r.confirm){hud.toast(model.deleteTown(town.id)?'已删除小镇存档':'当前小镇仍在使用');await towns()}
        break
      }
      case 'export':await share.exportTown();break
      case 'import':await share.importTown();break
      case 'share':await share.share();break
      case 'postcard':await share.postcard();break
      case 'savePostcard':await share.postcard(true);break
      case 'desktop':if(isTapTap)await addToDesktop(wx,hud.toast);break
      case 'login':
        if (session) {
          if (!session.hasToken) {
            const consent=await share.modal({title:'TapTap 登录',content:'将一次性登录凭证发送到本游戏的登录服务，以验证 TapTap 身份。小镇进度保存在本机。',confirmText:'同意登录'})
            if (!consent.confirm) break
          }
          await session.login()
        }
        break
      case 'music':case 'sound':case 'raiders':case 'rebuild':
        if(settings[name]!==value && model.setSetting(name,value as boolean)){
          if(name==='sound')env.dispatchEvent({type:'lc:sound',detail:settings.sound})
          if(name==='music' || name==='sound')music.enable(settings.sound && settings.music)
          if(name==='raiders')raidsOf(render.view.stage).auto=settings.raiders
          if(name==='rebuild')director.rebuild=settings.rebuild
        }
        break
    }
    needsSync=true
  }
  refresh()
  const resetTouch=bindTouch(wx,model,render,hud,()=>{
    env.dispatchEvent({type:'pointerdown'})
    music.touch()
  })
  let visible=true, raf:number|undefined, previous=0, first=true, uploadResizedHud=false
  const schedule=()=>{if(visible && raf===undefined) raf=env.requestAnimationFrame(frame)}
  function frame(){
    raf=undefined
    if(!visible)return
    const now=performance.now(),gapMs=previous?Math.max(0,now-previous):0
    previous=now
    try {
      // A cold GPU may spend several seconds linking. Give Tap players the full welcome
      // interval from the first visible, editable town before automatic construction starts.
      model.tick(now,!isTapTap || !first)
      const ready=model.poll(now)
      if(ready)render.dress(ready,ready.sliced)
      render.frame(Math.min(.10,gapMs/1000),gapMs,Math.max(0,performance.now()-now))
      if(needsSync)refresh()
      const current=stats.update(render.view.stage,now)
      if(current)hud.setState({population:current.population??0,mood:current.mood,townEvent:current.silly ? t(current.silly.label)+' '+current.silly.n : ''})
      const hudChange=hud.draw(now,climate.position)
      render.overlay(surface,uploadResizedHud || hudChange)
      uploadResizedHud=false
      if(first && render.view.started?.()!==false){
        first=false
        env.onFirstTownFrame?.()
        wx.hideLoading?.()
      }
    } catch(error) {
      console.error('小镇画面',error)
      model.flush(); wx.hideLoading?.()
      wx.showModal({title:'小镇绘制中断',content:'请关闭小游戏后重新进入。'+String(error).slice(0,90),showCancel:false})
      visible=false
      return
    }
    schedule()
  }
  wx.setPreferredFramesPerSecond?.(isTapTap ? 60 : 30)
  function updateViewport(event?: {windowWidth:number; windowHeight:number}) {
    const next=env.viewport(event)
    if(next===size) return
    const screenChanged=next.width!==size.width || next.height!==size.height || next.pixelRatio!==size.pixelRatio
    resetTouch()
    xMove=zMove=yMove=0
    size=next
    env.setViewport(size)
    if(screenChanged) render.resize(size.width,size.height,size.pixelRatio)
    hud.resize(hudViewport())
    // Rebuild control hitboxes immediately, before another touch can arrive.
    hud.draw(undefined,climate.position)
    uploadResizedHud=true
  }
  wx.onWindowResize?.(updateViewport)
  wx.onHide(()=>{
    visible=false
    cancelFlightRequest()
    if(raf!==undefined)env.cancelAnimationFrame(raf)
    raf=undefined;previous=0;resetTouch();model.flush();music.visible(false)
    currentAudio()?.suspend?.()
  })
  wx.onShow((opts:any)=>{
    updateViewport()
    visible=true;previous=0;music.visible(true)
    const ctx=currentAudio()
    if(settings.sound && ctx?.state==='suspended')ctx.resume?.()
    schedule();void share.receive(isTapTap ? opts?.query?.sceneParam : opts?.query?.town)
    if (session) void session.inspect()
  })
  schedule()
  const launchQuery=wx.getLaunchOptionsSync?.()?.query
  void share.receive(isTapTap ? launchQuery?.sceneParam : launchQuery?.town)
}
