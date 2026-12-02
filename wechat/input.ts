import { createGestures, type PointerSample } from '@/ui/gestures'
import { pickCell } from '@/ui/pick'
import { isLandTool, isMischiefTool } from '@/ui/pieces'
import { keyX, keyZ } from '@/core/grid'
import type { Model } from './model'
import type { createWechatRenderer } from './renderer'
import type { createHud } from './hud'

export function bindTouch(wx:any, model:Model, render:ReturnType<typeof createWechatRenderer>, hud:ReturnType<typeof createHud>, touched:()=>void) {
  const {view}=render
  function pick(x:number,y:number) {
    const ray=view.screenToRay(x,y)
    return {hit:pickCell(ray,model.game.world,model.game.terrain),ray}
  }
  let lastColumn='', stroke=false
  const gestures=createGestures({
    use(x,y) {
      if(model.growth.active) {model.skipGrowth(); return}
      if(model.busy) return
      const {hit,ray}=pick(x,y), item=model.tool.item
      if (item!=='idle' && isMischiefTool(item)) {
        const message=render.mischiefTool(item,hit,(px,py)=>!hud.contains(px,py))
        if(message) hud.toast(message)
      } else model.applyPick(hit,ray.dir)
    },
    erase(x,y){ if(!model.busy){const {hit,ray}=pick(x,y); model.applyPick(hit,ray.dir,true)} },
    orbit(dx,dy){ view.orbit(-dx*0.4,dy*0.3) },
    pan(dx,dy){view.pan(dx,dy)},
    zoom(factor,x,y){view.zoomBy(factor,x,y)},
    hover(){},hoverEnd(){render.hand.hoverEnd()},
    dragPaints(x,y){const item=model.tool.item; return item!=='idle'&&isLandTool(item)&&pick(x,y).hit?.hit==='terrain'},
    grab(x,y){return !model.busy && model.tool.item==='hand' && render.hand.grab(x,y,true)},
    runStart(x,y){
      const {hit,ray}=pick(x,y)
      if(!hit||!model.beginStroke(hit)) return false
      stroke=true; lastColumn=keyX(hit.cell)+','+keyZ(hit.cell)
      model.applyPick(hit,ray.dir)
      return true
    },
    runMove(x,y){
      if(render.hand.holding){ render.hand.move(x,y); return }
      if(!stroke)return
      const {hit,ray}=pick(x,y)
      if(!hit) return
      const column=keyX(hit.cell)+','+keyZ(hit.cell)
      if(column!==lastColumn) { lastColumn=column; model.applyPick(hit,ray.dir) }
    },
    runEnd(){ if(render.hand.holding)render.hand.release(); model.endStroke(); stroke=false }
  })
  const owners = new Map<number,'hud'|'ignore'|'world'|'look'>()
  let hudId:number|null=null
  const look = new Map<number,{x:number,y:number}>()
  type Phase='down'|'move'|'up'|'cancel'
  function feed(phase:Phase,e:any) {
    if(phase==='down') touched()
    for(const t of e.changedTouches || []) {
      const id=t.identifier??0,x=Number(t.clientX??t.x??t.pageX),y=Number(t.clientY??t.y??t.pageY)
      const sample:PointerSample={id,type:'touch',x,y,t:Date.now(),shift:false,button:0}
      if(phase==='down') {
        if(hud.contains(x,y)) {
          if(hudId===null && hud.touchStart(x,y)){owners.set(id,'hud'); hudId=id}
          else owners.set(id,'ignore')
        } else if(render.flying) {
          if(!look.size){ owners.set(id,'look'); look.set(id,{x,y}) } else owners.set(id,'ignore')
        } else { owners.set(id,'world'); gestures.down(sample) }
        continue
      }
      const owner=owners.get(id)
      if(owner==='hud'){
        if(phase==='move')hud.touchMove(x,y)
        else {
          hudId=null
          const wasOpen=hud.panelOpen
          if(phase==='up')hud.touchEnd(x,y); else hud.touchCancel()
          // Opening a panel with a second finger ends the previous map gesture.
          // A pending long press or lift must not erase or place a building.
          if(!wasOpen && hud.panelOpen) {
            gestures.reset()
            look.clear()
            for(const [touchId,source] of owners) {
              if(source==='world' || source==='look') owners.set(touchId,'ignore')
            }
          }
        }
      } else if(owner==='world') gestures[phase](sample)
      else if(owner==='look' && phase==='move'){
        const prev=look.get(id)!
        render.flyLook(x-prev.x,y-prev.y); look.set(id,{x,y})
      }
      if(phase!=='move'){owners.delete(id);look.delete(id)}
    }
    view.touchActive?.(owners.size > 0)
  }
  wx.onTouchStart((e:any)=>feed('down',e))
  wx.onTouchMove((e:any)=>feed('move',e))
  wx.onTouchEnd((e:any)=>feed('up',e))
  wx.onTouchCancel((e:any)=>feed('cancel',e))
  return ()=>{hud.touchCancel();hudId=null;owners.clear();look.clear();gestures.reset();render.flyMove(0,0,0);view.touchActive?.(false)}
}
