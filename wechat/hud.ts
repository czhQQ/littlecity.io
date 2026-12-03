import type { DrawerId, ItemId } from '@/ui/pieces';
import { growthOf, maxLengthOf } from '@/ui/length';
import { GAME_TITLE } from './game-title';
import { Paint, clamp, inside, ink, muted, paper, line, leaf, type Rect, type HudUpdate } from './hud-paint';
import { ClimateSlider, climateButtons, type ClimateMode } from './hud-climate';
import { isTapTap } from './target';
import { depthLabels, type DepthPreference } from '../taptap/depth-check';
import {
  drawers, defaultState, islandTypes, settings, styleNames, swatchColors, toolNames, toolTips, toolsIn, townTypes,
  type Action, type HudGuide, type HudState, type HudViewport,
} from './hud-data';
export type { Action, HudState, HudViewport, HudGuide, HudTown } from './hud-data';

type Page = 'menu'|'towns'|'town'|'guide'|'group'|'entry'|'grow'|'character'|'newIsland'|'settings'|'renderMode'|'transfer'|'tools'|'help';
type Source = {width:number; height:number; getContext(type:'2d', options?: CanvasRenderingContext2DSettings): CanvasRenderingContext2D | null};
type GuideImageLoader = (id:string, done:(image:CanvasImageSource | null)=>void)=>void;
interface Hit extends Rect { tap?:()=>void; drag?: 'tray'|'page'|'stick'|'up'|'down'|'climate' }
const titles: Record<Page,string> = { menu:'小镇手册', towns:'我的小镇', town:'管理小镇', guide:'发现图鉴', group:'发现图鉴', entry:'图鉴笔记',
  grow:'长出小镇', character:'选择小镇风格', newIsland:'前往新岛', settings:'小镇设置',
  renderMode:'画面模式', transfer:'分享与迁移', tools:'工具设置', help:'怎么玩' };
const choiceName = (mode: keyof typeof settings, value: string) => settings[mode].find(v=>v[0]===value)?.[1] ?? value;

export function createHud(canvas: Source, initial: HudViewport, dispatch: Action, loadGuideImage?:GuideImageLoader, iconImage?: HTMLImageElement) {
  const context = canvas.getContext('2d', {willReadFrequently:true});
  if (!context) throw new Error('离屏画布未提供 2D 绘制环境');
  const ctx: CanvasRenderingContext2D = context;
  let dirty = true;
  const paint = new Paint(ctx, () => { dirty = true; }, iconImage);
  let view = initial;
  let state: HudState = { ...defaultState };
  let populationRect: Rect | undefined;
  let populationChanged = false;
  const climate = new ClimateSlider(dispatch);
  let anchors: {mode:ClimateMode; rect:Rect}[] = [];
  let drawer: DrawerId = 'build', trayOffset = 0, trayMax = 0, pageOffset = 0, pageMax = 0;
  let stack: {page:Page; offset:number}[] = [];
  const page = () => stack[stack.length-1]?.page;
  let selectedTown = '', selectedEntry = '', selectedGroup = '', growPlace = 'here';
  let filter: 'all'|'found'|'present' = 'all';
  let hits: Hit[] = [], clipHit: Rect | null = null;
  let privacyButton: Rect | undefined;
  let active: {hit: Hit; x:number; y:number; startOffset:number; moved:boolean} | null = null;
  // eslint-disable-next-line prefer-const -- Preserve declaration order for the verified 1.0.0 bundle.
  let notice = '', noticeUntil = 0, hintUntil = Date.now()+9000, showHint = true;
  let stickX = 0, stickY = 0, stickCX = 0, stickCY = 0, stickRadius = 36;
  let stickChanged = false, stickIsolated = false;
  let clearFrom = 0, clearTo = 0;
  const explained = new Set<string>();
  const images = new Map<string,CanvasImageSource | null>();
  let requestedGuideImage = '';

  function resize(v: HudViewport) {
    climate.close();
    view = v;
    const width = Math.max(1,Math.round(v.backingWidth ?? v.width*v.pixelRatio));
    const height = Math.max(1,Math.round(v.backingHeight ?? v.height*v.pixelRatio));
    if (canvas.width!==width) canvas.width=width;
    if (canvas.height!==height) canvas.height=height;
    dirty = true;
  }
  function setState(next: Partial<HudState>) {
    const keys = Object.keys(next) as (keyof HudState)[];
    const changed=keys.filter(key => next[key] !== state[key]);
    if (!changed.length) return;
    if(next.busy || (next.flying!==undefined && next.flying!==state.flying)) climate.close();
    if (next.canUndo || next.flying) showHint = false;
    state = {...state,...next};
    // Mood and event text are visible only in the handbook. Do not copy the
    // whole high-density HUD texture when an offscreen statistic changes.
    if (page()==='menu' || changed.some(key=>key!=='population' && key!=='mood' && key!=='townEvent')) dirty=true;
    else if (changed.includes('population')) populationChanged=true;
  }
  function open(name: Page, root = true) {
    climate.close();
    if (root) stack = [];
    else if (stack.length) stack[stack.length-1]!.offset = pageOffset;
    stack.push({page:name,offset:0}); pageOffset=0; dirty=true;
    if (name==='guide') dispatch('refreshGuide');
    if (name==='towns') dispatch('refreshTowns');
  }
  function back() {
    stack.pop(); pageOffset=stack[stack.length-1]?.offset ?? 0; dirty=true;
  }
  function close() { stack=[]; pageOffset=0; climate.close(); dirty=true; }
  function toggleClimate(mode:ClimateMode) {
    climate.toggle(mode,state);
    dirty=true;
  }
  function act(id:string, value?:string|number|boolean, dismiss=true) {
    if (dismiss) close();
    dispatch(id,value); dirty=true;
  }
  function toast(text:string) { notice = text; noticeUntil = Date.now()+3600; dirty=true; }
  function hit(r: Rect, tap?:()=>void, drag?:Hit['drag']) {
    let h=r;
    if (clipHit) {
      const left=Math.max(r.x,clipHit.x), top=Math.max(r.y,clipHit.y);
      h={x:left,y:top,w:Math.min(r.x+r.w,clipHit.x+clipHit.w)-left,h:Math.min(r.y+r.h,clipHit.y+clipHit.h)-top};
    }
    if (h.w>0 && h.h>0) hits.push({...h,tap,drag});
  }
  function smallButton(r:Rect, icon:string, label:string, fn:()=>void, enabled=true) {
    paint.panel(r,10);
    ctx.save(); if (!enabled) ctx.globalAlpha=.38;
    if (label) {
      paint.icon(icon,r.x+7,r.y+(r.h-22)/2,22);
      paint.text(label,r.x+34,r.y+r.h/2,13,ink,'left',true,r.w-40);
    } else paint.icon(icon,r.x+(r.w-24)/2,r.y+(r.h-24)/2,24);
    ctx.restore();
    // Some Android canvas bridges restore clipping and transforms but leave the paint alpha set.
    if (!enabled) ctx.globalAlpha=1;
    hit(r,enabled ? fn : undefined);
  }
  function paintStick() {
    paint.circle(stickCX,stickCY,46,'rgba(255,250,240,.78)',ink,1.6);
    paint.text('前',stickCX,stickCY-31,11,muted,'center'); paint.text('后',stickCX,stickCY+31,11,muted,'center');
    paint.text('‹',stickCX-32,stickCY,19,muted,'center'); paint.text('›',stickCX+32,stickCY,19,muted,'center');
    paint.circle(stickCX+stickX*25,stickCY-stickY*25,16,'#bad5a9',ink,1.5);
  }
  function populationWidth(label: string) {
    paint.font(12);
    return Math.ceil(ctx.measureText(label).width)+32;
  }
  function home(left:number,right:number,top:number,bottom:number) {
    const available = right-left;
    const capsule=view.capsule;
    const bandTop = capsule ? Math.max(top,capsule.top) : top+4;
    const menuY = bandTop+1;
    const menuLimit = capsule && capsule.left>left && capsule.top < menuY+40 && capsule.bottom > menuY ? Math.min(right,capsule.left-8) : right;
    const townName = state.townName || '我的小镇';
    paint.font(14,true);
    const titleWidth = Math.ceil(ctx.measureText(GAME_TITLE).width);
    paint.font(11);
    const menuW = Math.min(166,Math.max(titleWidth,Math.ceil(ctx.measureText(townName).width))+42,Math.max(38,menuLimit-left));
    const menu = {x:left,y:menuY,w:menuW,h:38};
    paint.panel(menu,10);
    const showIcon = menuW >= titleWidth+40;
    if (showIcon) paint.icon('menu',left+7,menuY+8,22);
    const labelX = left+(showIcon ? 34 : 6), labelWidth = left+menuW-6-labelX;
    const titleSize = Math.min(14,14*labelWidth/Math.max(1,titleWidth));
    paint.text(GAME_TITLE,labelX,menuY+12,titleSize,ink,'left',true);
    paint.text(townName,labelX,menuY+28,11,muted,'left',false,labelWidth);
    hit(menu,()=>open('menu'));
    const under = Math.max(menuY+46,capsule?.bottom ? capsule.bottom+7 : 0);
    const gap = isTapTap ? 1 : 6, buttonH = 44;
    const buttonW = Math.min(isTapTap ? 44 : 94,(available-2*gap)/3);
    const climateWidth = 3*buttonW+2*gap;
    anchors=[];
    if (!page()) {
      // A shared card and three icon-only controls, as in the original corner toolbar.
      // The card is slimmer than the 44px hit area above and below each icon.
      if (isTapTap) paint.panel({x:left,y:under+5,w:climateWidth,h:34},10);
      for (const [i,[mode,label]] of climateButtons.entries()) {
        const r={x:left+i*(buttonW+gap),y:under,w:buttonW,h:buttonH};
        anchors.push({mode,rect:r});
        if (isTapTap) {
          if (climate.mode===mode) paint.box({x:r.x+3,y:r.y+7,w:r.w-6,h:30},'#ffedbc','',8);
          paint.icon(mode+'-'+state[mode],r.x+(r.w-27)/2,r.y+(r.h-27)/2,27,
            mode==='time'?'◷':mode==='season'?'❀':'☁');
        } else {
          paint.panel(r,10);
          if(climate.mode===mode) paint.box(r,'#ffedbc',ink,10,1.7);
          const compact=buttonW<76, ix=compact?4:7, tx=compact?27:35;
          paint.icon(mode+'-'+state[mode],r.x+ix,r.y+(compact?12:10),compact?20:24);
          paint.text(label,r.x+tx,r.y+13,12,muted,'left',false,r.w-tx-3);
          paint.text(choiceName(mode,state[mode]),r.x+tx,r.y+30,12,ink,'left',true,r.w-tx-3);
        }
        hit(r,()=>toggleClimate(mode));
      }
    }
    // A long town name can push the resident count off the first row. It
    // shares this spare space with the return button used in flight mode.
    const afterControls = (w:number) => {
      const next=left+climateWidth+6;
      return right-next>=w ? {x:next,y:under} : {x:left,y:under+buttonH+7};
    };
    let contentBottom=under+buttonH;
    if(!state.flying && (state.population??0)>0) {
      const count='居民 '+state.population;
      const pillW=populationWidth(count);
      const beside=menuLimit-(left+menuW+6)>=pillW;
      const pos=beside ? {x:left+menuW+6,y:menuY+5} : afterControls(pillW);
      const r={...pos,w:pillW,h:28};
      populationRect=r;
      contentBottom=Math.max(contentBottom,r.y+r.h);
      paint.box(r,paper,line,12); paint.icon('people',r.x+5,r.y+4,20);
      paint.text(count,r.x+26,r.y+14,12);
      hit(r,()=>open('menu'));
    }
    const flyPos=afterControls(94);
    if(state.flying)contentBottom=Math.max(contentBottom,flyPos.y+buttonH);
    clearFrom=contentBottom+8;
    climate.box={x:left,y:Math.min(contentBottom+7,bottom-111),w:Math.min(460,available),h:111};
    if (state.flying) {
      smallButton({...flyPos,w:94,h:buttonH},'island','回到全岛',()=>act('fly'));
      const cy=bottom-53; stickRadius=36; stickCX=left+54; stickCY=cy;
      clearTo=cy-52;
      stickIsolated = cy-49 > contentBottom+6 && stickCX+49 < right-62;
      paintStick();
      hit({x:stickCX-48,y:cy-48,w:96,h:96},undefined,'stick');
      for (const [index,label] of ['升高','降低'].entries()) {
        const r={x:right-59,y:cy-43+index*47,w:59,h:40};
        paint.panel(r,12); paint.text(label,r.x+r.w/2,r.y+r.h/2,13,ink,'center',true); hit(r,undefined,index===0?'up':'down');
      }
      return;
    }
    const dockW = Math.min(550,available), dockX = (left+right-dockW)/2;
    const dock: Rect = {x:dockX,y:bottom-109,w:dockW,h:109};
    const rowY=dock.y-46;
    smallButton({x:dockX,y:rowY,w:38,h:37},'undo','',()=>act('undo'),state.canUndo);
    smallButton({x:dockX+44,y:rowY,w:38,h:37},'redo','',()=>act('redo'),state.canRedo);
    const wide = dockW>333, flyW = wide?67:39;
    // Keep the 40px touch target between undo/redo and the camera tools.
    // Very narrow safe areas get their own row and the hint moves with it.
    const space = dockW-flyW-88-82;
    if (state.showPrivacy && !page() && !climate.mode) {
      privacyButton = space>=72
        ? {x:dockX+82+(space-64)/2,y:rowY-2,w:64,h:40}
        : {x:dockX,y:rowY-46,w:64,h:40};
    }
    clearTo=Math.min(rowY-2, privacyButton?.y ?? rowY)-4;
    smallButton({x:dockX+dockW-flyW,y:rowY,w:flyW,h:37},'wings',wide?(state.preparingFlight?'取消':'飞行'):'',()=>act('fly'));
    smallButton({x:dockX+dockW-flyW-44,y:rowY,w:38,h:37},'island','',()=>act('fit'));
    smallButton({x:dockX+dockW-flyW-88,y:rowY,w:38,h:37},'guide','',()=>open('guide'));
    paint.panel(dock); hit(dock);
    const tabW=(dock.w-12)/5;
    drawers.forEach(([id,label],i)=>{
      const r={x:dock.x+6+i*tabW,y:dock.y+5,w:tabW,h:34}, chosen=drawer===id;
      if(chosen) paint.box({x:r.x+2,y:r.y+1,w:r.w-4,h:r.h-2},id==='mischief'?'#f7cfbf':leaf,'',8);
      paint.text(label,r.x+r.w/2,r.y+r.h/2,14,id==='mischief'?'#9d4d3e':ink,'center',chosen);
      hit(r,()=>{drawer=id; trayOffset=0; dirty=true;});
    });
    const ay=dock.y+43;
    const viewport:Rect={x:dock.x+7,y:ay,w:dock.w-60,h:59};
    const tools=toolsIn(drawer), cell=Math.min(65,Math.max(50,(viewport.w-12)/Math.max(1,Math.floor(viewport.w/55))));
    trayMax=Math.max(0,tools.length*cell-viewport.w); trayOffset=clamp(trayOffset,0,trayMax);
    paint.clip(viewport); clipHit=viewport;
    hit(viewport,undefined,'tray');
    tools.forEach((tool,i)=>{
      const id=tool.id, r={x:viewport.x+i*cell-trayOffset+1,y:ay+1,w:cell-3,h:54};
      if(r.x+r.w<=viewport.x || r.x>=viewport.x+viewport.w) return;
      const on=state.item===id;
      if(on) paint.box(r,drawer==='mischief'?'#fae0d3':'#eaf2d8',drawer==='mischief'?'#ac7666':'#779266',9,1.4);
      paint.icon(id==='house' && state.style>0 ? 'house-style-'+state.style:id,r.x+(r.w-32)/2,r.y+1,32);
      paint.text(toolNames[id] ?? tool.label,r.x+r.w/2,r.y+43,12,ink,'center',on,r.w-2);
      hit({...r,y:ay,h:57},()=>{
        showHint=false; act('item',on?'idle':id);
        if(!on && toolTips[id] && !explained.has(id)) {
          explained.add(id); toast(toolTips[id]!);
        }
      },'tray');
    });
    ctx.restore(); clipHit=null;
    if(trayMax>0){
      const tw=viewport.w*viewport.w/(trayMax+viewport.w), tx=viewport.x+(viewport.w-tw)*trayOffset/trayMax;
      paint.box({x:viewport.x,y:ay+59,w:viewport.w,h:2},'#e5ddce','',1);
      paint.box({x:tx,y:ay+59,w:tw,h:2},'#ab9e86','',1);
    }
    const tune={x:dock.x+dock.w-48,y:ay,w:42,h:57};
    paint.box({x:tune.x-3,y:ay+5,w:1,h:45},'#dccfba','',0);
    if(state.swatch==='auto') paint.icon('swatch-auto',tune.x+6,tune.y+2,30);
    else paint.circle(tune.x+21,tune.y+18,11,swatchColors(state.item)[state.swatch] ?? leaf,ink);
    paint.text('设置',tune.x+21,tune.y+43,12,ink,'center');
    hit(tune,()=>open('tools'));
    if(showHint && !page() && !notice && !state.busy) {
      const text='点岛面建造，拖动旋转，双指缩放';
      const y=Math.min(rowY,privacyButton?.y ?? rowY)-32;
      clearTo=Math.min(clearTo,y-4);
      paint.box({x:(left+right)/2-109,y,w:218,h:25},'rgba(255,250,240,.95)','#998c76',12);
      paint.text(text,(left+right)/2,y+12,12,ink,'center');
    }
  }

  function sheet(left:number,right:number,top:number,bottom:number) {
    const screen=page()!;
    hits=[]; ctx.fillStyle='rgba(49,48,42,.31)'; ctx.fillRect(0,0,view.width,view.height);
    hit({x:0,y:0,w:view.width,h:view.height},close);
    const width=Math.min(431,right-left);
    const sheetTop=Math.max(top+7,view.capsule?.bottom ? view.capsule.bottom+6 : 0);
    const heights: Partial<Record<Page,number>>={
      menu:324+(state.population===undefined?0:33)+(state.townEvent?31:0), grow:182, character:304, newIsland:265, settings:280,
      transfer:343, towns:Math.max(155,82+state.towns.length*49), town:242,
    };
    if(screen==='guide'){
      const groups=new Set(state.guide.filter(e=>filter==='all'||(filter==='found'?e.found&&e.buildable!==false:e.present)).map(e=>e.group));
      heights.guide=140+Math.max(1,groups.size)*49;
    }
    const height=Math.min(bottom-sheetTop,heights[screen]!==undefined?Math.min(595,heights[screen]!):screen==='entry'?620:screen==='group'?595:548);
    const box={x:(left+right-width)/2,y:bottom-height,w:width,h:height};
    paint.panel(box,18); hit(box);
    const bx=box.x+16, headerY=box.y+30;
    if (stack.length>1) {
      paint.text('‹',bx+6,headerY-1,30,muted,'center');
      hit({x:box.x+2,y:box.y+6,w:41,h:46},back);
    }
    const name=screen==='group'?selectedGroup:screen==='town'?(state.towns.find(t=>t.id===selectedTown)?.name||titles.town):titles[screen];
    const titleX=bx+(stack.length>1?31:0);
    paint.text(GAME_TITLE,titleX,box.y+15,12,muted,'left',true);
    paint.text(name,titleX,box.y+36,20,ink,'left',true,width-110);
    const xr={x:box.x+box.w-48,y:box.y+8,w:39,h:40};
    paint.icon('close',xr.x+7,xr.y+7,25); hit(xr,close);
    paint.box({x:bx,y:box.y+56,w:box.w-32,h:1},'#daceba','',0);
    const content={x:bx,y:box.y+61,w:box.w-32,h:box.h-72};
    hit(content,undefined,'page');
    clipHit=content; paint.clip(content);
    let y=content.y-pageOffset;
    const x=content.x,w=content.w;
    const row=(icon:string,label:string,fn:()=>void,detail='',active=false)=>{
      const r={x,y:y+2,w,h:43};
      if(r.y+r.h>=content.y && r.y<=content.y+content.h) {
        paint.box(r,active?'#e5efd4':'#f6efdf',active?'#a7b798':'',9);
        paint.icon(icon,r.x+8,r.y+7,29);
        const detailW=detail ? Math.min(r.w*.42,Math.max(45,detail.length*13+14)) : 18;
        paint.text(label,r.x+46,r.y+22,15,ink,'left',false,r.w-54-detailW);
        paint.text(detail||'›',r.x+r.w-13,r.y+22,detail?12:20,muted,'right',false,detailW);
        hit(r,fn,'page');
      }
      y+=49;
    };
    const para=(text:string,bold=false)=>{
      const lines=paint.wrap(text,w-8,bold?15:14);
      lines.forEach(str=>{paint.text(str,x+4,y+13,bold?15:14,bold?ink:muted,'left',bold); y+=22;}); y+=9;
    };
    const grid=(cells:{icon:string;name:string;action:()=>void;selected?:boolean;swatch?:string}[],cols=3)=>{
      const gap=6, cw=(w-(cols-1)*gap)/cols, ch=66;
      cells.forEach((cell,i)=>{
        const r={x:x+(i%cols)*(cw+gap),y:y+Math.floor(i/cols)*(ch+gap)+2,w:cw,h:ch};
        paint.box(r,cell.selected?leaf:'#f6efdf',cell.selected?'#81976f':'',9,1.2);
        if(cell.swatch) paint.circle(r.x+cw/2,r.y+22,13,cell.swatch,ink);
        else paint.icon(cell.icon,r.x+cw/2-16,r.y+4,32);
        paint.text(cell.name,r.x+cw/2,r.y+49,13,ink,'center',!!cell.selected,cw-7); hit(r,cell.action,'page');
      });
      y+=Math.ceil(cells.length/cols)*(ch+gap)+3;
    };
    const sub=(name:Page)=>()=>open(name,false);
    const selected=state.towns.find(t=>t.id===selectedTown);
    const entry=state.guide.find(t=>t.id===selectedEntry);
    const collected=(e:HudGuide)=>e.found && e.buildable!==false;
    const guideMatches=(e:HudGuide)=>filter==='all' || (filter==='found'?collected(e):e.present);
    switch(screen) {
      case 'menu':
        grid([
          {icon:'grow',name:'长出小镇',action:sub('grow')},{icon:'island',name:'前往新岛',action:sub('newIsland')},{icon:'towns',name:'我的小镇',action:sub('towns')},
        ]);
        grid([
          {icon:'guide',name:'发现图鉴',action:sub('guide')},{icon:'share',name:'分享迁移',action:sub('transfer')},
        ],2);
        row('tune','小镇设置',sub('settings'));
        row('point','怎么玩',sub('help'));
        if(state.population!==undefined)para('居民 '+state.population+' 人'+(state.mood===undefined?'':'　·　幸福感 '+state.mood+'/100'));
        if(state.townEvent)para(state.townEvent);
        break;
      case 'grow':
        row('grow','在这座岛上',()=>{growPlace='here';open('character',false);});
        row('island','在新岛上',()=>{growPlace='new';open('character',false);});
        break;
      case 'character':
        grid(townTypes.map(([id,name])=>({icon:id==='random'?'dice':'town-'+id,name,action:()=>act('grow',growPlace+':'+id)}))); break;
      case 'newIsland':
        para('当前小镇会保存在「我的小镇」。');
        grid(islandTypes.map(([id,name])=>({icon:id==='random'?'dice':'isle-'+id,name,action:()=>act('newIsland',id)}))); break;
      case 'towns':
        if (!state.towns.length) para('建下第一个部件后，你的小镇会自动保存在这里。');
        state.towns.forEach(t=>row('towns',t.name,()=>{selectedTown=t.id;open('town',false);},t.current?'当前':'',!!t.current)); break;
      case 'town':
        if (!selected) {para('这座小镇已移出存档。');break;}
        row('island',selected.current?'返回小镇':'进入小镇',()=>selected.current?close():act('loadTown',selected.id));
        row('paint','更改名字',()=>act('renameTown',selected.id,false));
        if(!selected.current) row('trash','删除存档',()=>{back();act('deleteTown',selected.id,false);});
        break;
      case 'transfer':
        if (!state.codeShareOnly) row('share','分享给好友',()=>act('share'));
        row('postcard','查看小镇明信片',()=>act('postcard'));
        if (state.canSavePostcard) row('download','保存小镇明信片',()=>act('savePostcard'));
        row('download',state.codeShareOnly?'用代码分享':'复制小镇代码',()=>act('export'));
        row('open','导入小镇代码',()=>act('import'));
        para('把代码发给朋友，对方就能在自己的小镇手册里导入副本。'); break;
      case 'settings':
        if (state.showPrivacy) row('guide','隐私政策',()=>act('privacy',undefined,false));
        if (state.depthPreference) row('tune','画面模式',sub('renderMode'),depthLabels[state.depthPreference]);
        if (state.loginStatus) row('towns','TapTap 登录',()=>act('login',undefined,false),state.loginStatus);
        if (state.canAddToDesktop) row('island','添加到桌面',()=>act('desktop',undefined,false));
        for(const [id,title,icon] of [['music','背景音乐','music'],['sound','游戏音效','volume'],['rebuild','居民自动重建','mend'],['raiders','海盗自然来访','raid']] as const)
          row(icon,title,()=>act(id,!state[id],false),state[id]?'已开':'已关',state[id]);
        break;
      case 'renderMode':
        if (state.activeDepth) para('本次使用'+depthLabels[state.activeDepth]+'。');
        for (const mode of Object.keys(depthLabels) as DepthPreference[])
          row('tune',depthLabels[mode],()=>act('depthMode',mode,false),state.depthPreference===mode?'已选':'');
        para('遇到墙面或屋顶消失时，可以选兼容绘制，关闭并重新打开游戏后生效。');
        break;
      case 'tools': {
        if(toolTips[state.item])para(toolNames[state.item]+' · '+toolTips[state.item]);
        para('建造颜色', true);
        const colors=swatchColors(state.item);
        grid([{icon:'swatch-auto',name:'自动',selected:state.swatch==='auto',action:()=>act('swatch','auto',false)},...colors.map((color,i)=>({icon:'',swatch:color,name:'色 '+(i+1),selected:state.swatch===i,action:()=>act('swatch',i,false)}))],5);
        if (state.item==='house') {
          para('房屋风格',true);
          grid(styleNames.map((name,style)=>({icon:'house-style-'+style,name,selected:state.style===style,action:()=>act('style',style,false)})),4);
        }
        const held=state.item as ItemId, growth=state.item!=='idle' && growthOf(held);
        if(growth){
          const max=maxLengthOf(held);
          para(growth==='brush'?'地形笔刷宽度':'连续建造长度',true);
          grid(Array.from({length:max},(_,i)=>({icon:growth==='brush'?'raise':held,name:String(i+1)+' 格',selected:state.length===i+1,action:()=>act('length',i+1,false)})),4);
        }
        break;
      }
      case 'guide': {
        const filters=[['all','全部条目'],['found','亲手发现'],['present','当前岛上']] as const;
        const cw=(w-12)/3;
        filters.forEach(([id,label],i)=>{
          const r={x:x+i*(cw+6),y:y+2,w:cw,h:38};
          paint.box(r,id===filter?leaf:'#f4eddf',id===filter?'#9bab86':'',8);
          paint.text(label,r.x+r.w/2,r.y+19,13,ink,'center',id===filter); hit(r,()=>{filter=id;pageOffset=0;dirty=true;},'page');
        }); y+=49;
        const groups = new Map<string,number>();
        state.guide.filter(guideMatches).forEach(e=>groups.set(e.group,(groups.get(e.group)??0)+1));
        if(!groups.size) para(filter==='all'?'图鉴正在整理中。':'这里暂时空着。可以在「全部条目」里查看建造条件。');
        for(const [group,num] of groups) row('guide',group,()=>{selectedGroup=group;open('group',false);},num+' 项');
        break;
      }
      case 'group':
        state.guide.filter(e=>e.group===selectedGroup && guideMatches(e)).forEach(e=>row(collected(e)?'tick':'guide',e.name,()=>{selectedEntry=e.id;open('entry',false);},collected(e)?'亲手发现':e.present?'岛上已有':'')); break;
      case 'entry':
        if(entry){
          let picture=images.get(entry.id);
          if (!images.has(entry.id) && requestedGuideImage!==entry.id && loadGuideImage) {
            requestedGuideImage=entry.id;
            const id=entry.id;
            loadGuideImage(id,img=>{
              if(images.size>=4) images.delete(images.keys().next().value!);
              images.set(id,img); if(requestedGuideImage===id)requestedGuideImage=''; dirty=true;
            });
            picture=images.get(entry.id);
          }
          para(entry.name,true);
          if (picture) {
            const iw=Math.min(w,240), ih=iw*.75; ctx.drawImage(picture,x+(w-iw)/2,y,iw,ih); y+=ih+12;
          } else if(loadGuideImage && images.has(entry.id))row('postcard','重新载入图鉴插图',()=>{images.delete(entry.id);dirty=true;});
          if(entry.when)para(entry.when);
          para(entry.how);
          if(collected(entry) || entry.present)para(collected(entry)?'已亲手发现':'当前岛上已有');
        } break;
      case 'help':
        para('建造第一栋房屋',true); para('选择「房屋」，再点岛上的空地。相邻的房子会组成街巷，居民也会跟着搬来。再点屋顶，可以往上叠建。');
        para('调整视角',true); para('单指拖动旋转岛屿，双指缩放。用全岛按钮找回全景。再次点击手中的工具即可放下，自由观察。');
        para('探索更多建筑',true); para('滑动底部工具条选择更多部件，「设置」可调整颜色、房屋风格或连续建造长度。打开图鉴，可查特殊建筑和日常事件的条件。');
        para('飞进小镇',true); para('点翅膀进入飞行。左侧摇杆前进、后退和侧移，拖动风景环顾四周，右侧按钮控制高度。');
        para('保留与分享',true); para('进度会自动保存。在小镇手册里可以切换存档、分享小镇、复制代码或导入朋友的作品。'); break;
    }
    ctx.restore(); clipHit=null;
    pageMax=Math.max(0,y+pageOffset-content.y-content.h);
    if(pageOffset>pageMax){pageOffset=pageMax;dirty=true;}
    if(pageMax>0){
      const barH=Math.max(18,content.h*content.h/(content.h+pageMax));
      paint.box({x:box.x+box.w-8,y:content.y+(content.h-barH)*pageOffset/pageMax,w:3,h:barH},'#bdb09b','',2);
    }
  }
  function draw(_now?: number, readPosition?: (mode:ClimateMode)=>number): HudUpdate {
    const now=Date.now();
    if(showHint && now>=hintUntil){showHint=false;dirty=true;}
    if(notice && now>=noticeUntil){notice='';dirty=true;}
    const scaleX=canvas.width/view.width, scaleY=canvas.height/view.height;
    climate.update(readPosition);
    let patch: Rect | undefined;
    if (populationChanged) {
      populationChanged=false;
      const r=populationRect;
      if (!dirty && !stickChanged && !page() && !climate.mode && r && (state.population??0)>0 &&
          populationWidth('居民 '+state.population)===r.w) {
        // Layout is unchanged. Include the antialiased border and every overlay over it.
        const x=Math.max(0,Math.floor((r.x-2)*scaleX)), y=Math.max(0,Math.floor((r.y-2)*scaleY));
        patch={x,y,w:Math.min(canvas.width,Math.ceil((r.x+r.w+2)*scaleX))-x,
          h:Math.min(canvas.height,Math.ceil((r.y+r.h+2)*scaleY))-y};
      } else dirty=true;
    }
    if (stickChanged) {
      stickChanged=false;
      if (!dirty && stickIsolated && state.flying && !page() && !climate.mode && !state.busy && !notice) {
        const x=Math.max(0,Math.floor((stickCX-49)*scaleX)), y=Math.max(0,Math.floor((stickCY-49)*scaleY));
        const w=Math.min(canvas.width,Math.ceil((stickCX+49)*scaleX))-x;
        const h=Math.min(canvas.height,Math.ceil((stickCY+49)*scaleY))-y;
        // The pad is translucent. Clear its previous thumb and base before repainting.
        ctx.setTransform(1,0,0,1,0,0); ctx.clearRect(x,y,w,h);
        ctx.setTransform(scaleX,0,0,scaleY,0,0); paintStick();
        return {x,y,w,h};
      }
      dirty=true;
    }
    if(!dirty && !patch){
      if(!climate.changed(scaleX))return false;
      climate.paint(paint,scaleX,true);
      const r=climate.box, x=Math.max(0,Math.floor((r.x-2)*scaleX)), y=Math.max(0,Math.floor((r.y-2)*scaleY));
      return {x,y,w:Math.min(canvas.width,Math.ceil((r.x+r.w+4)*scaleX))-x,h:Math.min(canvas.height,Math.ceil((r.y+r.h+6)*scaleY))-y};
    }
    // A very short viewport can lay the hint or a dialog across the pill. Paint its
    // complete antialiased outline in that case; only the pill's pixels need uploading.
    const clipPatch=patch && populationRect && populationRect.y+populationRect.h+2<clearTo;
    dirty=false; hits=[]; clipHit=null; privacyButton=undefined; populationRect=undefined;
    ctx.setTransform(1,0,0,1,0,0);
    if (patch && clipPatch) {
      paint.clip(patch);
      ctx.clearRect(patch.x,patch.y,patch.w,patch.h);
    } else ctx.clearRect(0,0,canvas.width,canvas.height);
    ctx.setTransform(scaleX,0,0,scaleY,0,0);
    const safe=view.safeArea, left=Math.max(0,safe?.left ?? 0)+8, right=Math.min(view.width,safe?.right || view.width)-8;
    const top=Math.max(0,safe?.top ?? 0), bottom=Math.min(view.height,safe?.bottom || view.height)-8;
    home(left,right,top,bottom);
    if(page())sheet(left,right,top,bottom);
    if(state.busy){
      hits=[]; hit({x:0,y:0,w:view.width,h:view.height},state.canSkip ? ()=>act('skipGrowth') : undefined);
      ctx.fillStyle='rgba(49,48,42,.25)';ctx.fillRect(0,0,view.width,view.height);
    }
    const message=typeof state.busy==='string' && state.busy?state.busy:state.busy?'小镇建设中…':state.preparingFlight?'正在准备飞行，再点飞行按钮可取消':notice;
    if(message) {
      const w=Math.min(right-left-12,316),lines=paint.wrap(message,w-30,14),h=lines.length*21+15;
      const x=(left+right-w)/2, middle=state.busy?(top+bottom)/2:page()?Math.max(top+82,bottom*.3):bottom-174;
      const y=clamp(middle-h,top+44,bottom-h);
      clearTo=Math.min(clearTo,y-4);
      paint.box({x,y,w,h},'#40392f','#f2e7d3',12);
      lines.forEach((s,i)=>paint.text(s,x+w/2,y+18+i*21,14,paper,'center'));
      if(state.busy && state.canSkip) smallButton({x:(left+right)/2-51,y:y+h+8,w:102,h:40},'grow','马上完成',()=>act('skipGrowth'));
    }
    // The first visit grows a town behind a blocking overlay. Its privacy
    // entry remains visible and operable throughout that opening sequence.
    if (privacyButton) {
      const r: Rect = privacyButton;
      paint.panel(r,10);
      paint.text('隐私政策',r.x+r.w/2,r.y+r.h/2,13,ink,'center',true);
      hit(r,()=>act('privacy',undefined,false));
    }
    if(climate.mode) {
      climate.paint(paint,scaleX);
      clearFrom=Math.max(clearFrom,climate.box.y+climate.box.h+8);
    }
    if (patch) {
      if (clipPatch) ctx.restore();
      return patch;
    }
    // Sheets and growth screens dim the whole canvas. On the island the ocean
    // between the upper and lower controls contains no HUD pixels to blend.
    if(!page() && !state.busy && clearTo>clearFrom+2) {
      return {clearRows:[Math.ceil(clearFrom*scaleY),Math.floor(clearTo*scaleY)]};
    }
    return true;
  }
  function target(x:number,y:number): Hit | undefined {
    // Resolve the popup first, even if the next animation frame has not drawn
    // it yet. The tap used to dismiss it must never place a block or orbit.
    if(climate.mode){
      const r=climate.box;
      if(inside(r,x,y))return y>=r.y+22 ? {...r,drag:'climate'} : r;
      const anchor=anchors.find(a=>inside(a.rect,x,y));
      if(anchor)return {...anchor.rect,tap:()=>toggleClimate(anchor.mode)};
      return {x:0,y:0,w:view.width,h:view.height,tap:close};
    }
    for(let i=hits.length-1;i>=0;i--) if(inside(hits[i]!,x,y))return hits[i];
  }
  function joystick(x:number,y:number) {
    const dx=(x-stickCX)/stickRadius,dy=(stickCY-y)/stickRadius,m=Math.max(1,Math.hypot(dx,dy));
    const nextX=dx/m,nextY=dy/m;
    if(stickX!==nextX || stickY!==nextY)stickChanged=true;
    stickX=nextX;stickY=nextY;dispatch('flyMove',stickX.toFixed(3)+','+stickY.toFixed(3));
  }
  function touchStart(x:number,y:number) {
    const h=target(x,y); if (!h || active) return false;
    active={hit:h,x,y,startOffset:h.drag==='tray'?trayOffset:pageOffset,moved:false};
    if(h.drag==='climate')climate.begin(x);
    if(h.drag==='stick')joystick(x,y);
    if(h.drag==='up' || h.drag==='down')dispatch('flyRise',h.drag==='up'?1:-1);
    return true;
  }
  function touchMove(x:number,y:number) {
    if(!active)return false;
    const dx=x-active.x,dy=y-active.y,drag=active.hit.drag;
    if(Math.hypot(dx,dy)>6)active.moved=true;
    if(drag==='climate')climate.move(x);
    if(drag==='stick')joystick(x,y);
    if(active.moved && drag==='tray'){trayOffset=clamp(active.startOffset-dx,0,trayMax);dirty=true;}
    if(active.moved && drag==='page'){pageOffset=clamp(active.startOffset-dy,0,pageMax);dirty=true;}
    return true;
  }
  function release() {
    const drag=active?.hit.drag;
    if(drag==='stick'){stickChanged ||= stickX!==0 || stickY!==0;stickX=stickY=0;dispatch('flyMove','0,0');}
    if(drag==='up'||drag==='down')dispatch('flyRise',0);
    active=null;
  }
  function touchEnd(x:number,y:number) {
    if(!active)return false;
    const {hit:h,moved,x:sx,y:sy}=active;
    if(h.drag==='climate')climate.finish(x);
    release();
    if(!moved && Math.hypot(x-sx,y-sy)<10 && inside(h,x,y))h.tap?.();
    return true;
  }
  function touchCancel() {
    if(climate.mode){climate.close();dirty=true;}
    release();
  }
  resize(initial);
  return {canvas,resize,setState,draw,contains:(x:number,y:number)=>!!target(x,y),get panelOpen(){return !!(climate.mode || page());},touchStart,touchMove,touchEnd,touchCancel,toast,open,close};
}
