import type { Model } from './model'
import { GAME_TITLE } from './game-title'
import { isTapTap } from './target'
import { hasShareboard, shareTown } from '../taptap/platform'
import { showTownCode } from '../taptap/town-code'

/** Keep asset packs optional. Simultaneous requests share one load; failures can be retried. */
export function createPacks(wx: any) {
  // On Tap the guide and music live in the main package at the same relative paths.
  if (isTapTap) return (_name: string) => Promise.resolve()
  const loads = new Map<string, Promise<void>>()
  return function load(name: string) {
    const known = loads.get(name)
    if (known) return known
    const request = new Promise<void>((resolve, reject) => wx.loadSubpackage({name, success:resolve, fail:reject}))
    loads.set(name,request)
    request.catch(() => loads.delete(name))
    return request
  }
}

export function createMusicPlayer(wx: any, load: (name:string)=>Promise<void>, notice:(s:string)=>void) {
  const names = ['little-city-piano','little-city-piano-2','little-city-piano-3']
  let context: any, waiting = false, enabled = false, visible = true, touched = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let previous = -1, queue: number[] = []
  function next() {
    if (!queue.length) {
      queue = [0,1,2]
      for (let i=queue.length-1; i>0; --i) {
        const k=Math.floor(Math.random()*(i+1))
        ;[queue[k],queue[i]]=[queue[i]!,queue[k]!]
      }
      if(queue[0]===previous) [queue[0],queue[1]]=[queue[1]!,queue[0]!]
    }
    previous=queue.shift()!
    context.src='music/'+names[previous]+'.mp3'
  }
  async function sync() {
    if (!touched || !enabled || !visible) { context?.pause(); return }
    if (waiting || timer) return
    if (!context) {
      waiting=true
      try {
        await load('music')
        context=wx.createInnerAudioContext()
        context.volume=0.3
        context.onEnded(() => {
          timer=setTimeout(() => { timer=undefined; next(); void sync() },24000)
        })
        context.onError(() => { context.destroy(); context=undefined; touched=false; notice('音乐暂时无法播放，下一次触摸时会重试。') })
        next()
      } catch { touched=false; notice('音乐暂时无法加载，可继续建造。') }
      finally { waiting=false }
    }
    if (context && enabled && visible && touched && context.paused !== false) context.play()
  }
  return {
    touch(){if (!touched) {touched=true; void sync()}},
    enable(on:boolean){enabled=on; void sync()},
    visible(on:boolean){visible=on; void sync()}
  }
}

export function createSharing(wx:any, model:Model, photo:(card:boolean)=>string, notice:(s:string)=>void) {
  const modal = (o: Record<string,unknown>) => new Promise<any>(resolve => wx.showModal({...o,success:resolve,fail:()=>resolve({cancel:true})}))
  const copy = (data:string) => new Promise<boolean>(resolve => {
    if (!wx.setClipboardData) { resolve(false); return }
    const written = wx.setClipboardData({data,success:()=>resolve(true),fail:()=>resolve(false)})
    if (isTapTap && typeof written?.then === 'function') written.then(()=>resolve(true),()=>resolve(false))
  }).catch(()=>false)
  async function exportCode(code:string) {
    if (await copy(code)) {
      notice('小镇代码已复制，可发送给朋友。')
      return true
    }
    if (isTapTap) await showTownCode(wx,code,modal)
    else notice('复制失败，请检查剪贴板权限。')
    return false
  }
  function card(imageUrl?:string) {
    const code=model.exportCode()
    // Short links travel as launch data. Larger towns can still travel intact via the clipboard.
    return {title: '来看看我在《'+GAME_TITLE+'》建的「'+model.townName+'」',imageUrl:imageUrl || 'share.jpg',
      ...(code.length<=1200 ? {query:'town='+encodeURIComponent(code)} : {})}
  }
  let offered=''
  async function receive(code:unknown) {
    if(typeof code!=='string'||!code||code===offered) return
    model.dismissWelcome()
    offered=code
    const reply=await modal({title:'收到一座小镇',content:'要打开朋友分享的小镇吗？你正在建造的小镇会先保存。',confirmText:'打开小镇'})
    if(reply.confirm) notice(model.importCode(code) ?? '已打开朋友的小镇')
  }
  if (!isTapTap) {
    wx.showShareMenu?.({menus:['shareAppMessage']})
    wx.onShareAppMessage?.(()=>card())
  }
  return {
    modal, receive, codeShareOnly:isTapTap && !hasShareboard(wx),
    async exportTown(){await exportCode(model.exportCode())},
    async importTown(){
      // Read the clipboard only after a deliberate import gesture.
      const res = wx.getClipboardData ? await new Promise<string>(resolve => wx.getClipboardData({success:(r:any)=>resolve(r.data||''),fail:()=>resolve('')})).catch(()=>'') : ''
      const confirm=await modal({title:'导入小镇代码',editable:true,placeholderText:'粘贴完整的小镇代码或原版分享链接',content:res,confirmText:'导入'})
      if(confirm.confirm) notice(model.importCode(confirm.content ?? res) ?? '已导入并保存小镇')
    },
    async share(){
      if (isTapTap) {
        await shareTown(wx, model.exportCode(), exportCode, async () => {
          const reply = await modal({title:'分享这座大城镇',content:'这座小镇需要另附完整代码。先复制代码，再通过分享面板邀请朋友。',confirmText:'继续分享'})
          return Boolean(reply.confirm)
        }, notice)
        return
      }
      let image:string|undefined
      try { image=photo(true) } catch { /* The packaged cover remains available. */ }
      const message=card(image)
      if(!message.query) {
        const reply=await modal({title:'分享这座大城镇',content:'分享卡片可以展示小镇照片。要让好友也能导入这座城，请复制小镇代码另发给好友。',confirmText:'复制并分享',cancelText:'取消'})
        if(!reply.confirm) return
        if(!await copy(model.exportCode())) { notice('小镇代码复制失败，请重试。'); return }
      }
      wx.shareAppMessage(message)
    },
    async postcard(save=false){
      let path:string
      try { path=photo(false) } catch { notice('明信片生成失败，请再试一次。'); return }
      if (save && isTapTap) {
        wx.saveImageToPhotosAlbum({filePath:path,success:()=>notice('小镇明信片已保存到相册。'),fail:()=>notice('保存失败，请检查相册权限。')})
        return
      }
      wx.previewImage({current:path,urls:[path],fail:()=>notice('图片预览未能打开。')})
    }
  }
}
