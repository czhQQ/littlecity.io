import townUrl from './scene-art/town.webp?url';
import boatUrl from './scene-art/boat.png?url';
import bridgeUrl from './scene-art/bridge.png?url';
import stallUrl from './scene-art/stall.png?url';
import placements from './scene-art/placement.json';
import { previewUrl } from './scene-thumb';
import { artHeight, artWidth, chartPoint, plateWidth } from './scene-layout';
import { drawLife } from './scene-paint';

export type HarborSpot = 'board' | 'ship' | 'bread' | 'apples' | 'bridge' | 'stall';
export type SceneEvent = 'retail' | 'ship' | 'harvest' | 'bridge' | 'stall';
export interface HarborSceneState {
  bridge:boolean; stall:boolean; voyage:number; shipPresent:boolean; bread:number; apples:number;
  reservedBread?:number; reservedApples?:number; thirdApples?:number; inTransit?:number;
}
export interface HarborAnchor { x:number; y:number; visible:boolean }
export interface HarborScene {
  update(state:HarborSceneState):void;
  anchors():Record<HarborSpot,HarborAnchor>;
  focus(spot:HarborSpot|null):void;
  play(event:SceneEvent):void;
  capture():HTMLCanvasElement;
  destroy():void;
}

type Point = {x:number;y:number};
type Plate = 'boat'|'bridge'|'stall';
type Graphic = Plate|'town'|'preview';
const location:Record<HarborSpot,[number,number]> = {
  board: chartPoint(21.15,33.25,1.78), ship: chartPoint(26.4,38.15,-.47),
  bread: chartPoint(24.35,32.25,2.19), apples: chartPoint(29.05,32.7,2.19),
  bridge: chartPoint(19.9,21.52,1.54), stall: chartPoint(28.4,24.3,1.9)
};
const names = Object.keys(location) as HarborSpot[];
const imageUrls:Record<Graphic,string> = {town:townUrl,boat:boatUrl,bridge:bridgeUrl,stall:stallUrl,preview:previewUrl};
const clamp = (n:number,a:number,b:number)=>Math.max(a,Math.min(b,n));
const distance=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.y-b.y);

export function createHarborScene(host:HTMLElement,onSpot:(spot:HarborSpot)=>void):HarborScene {
  const canvas=document.createElement('canvas');
  canvas.setAttribute('aria-hidden','true');
  canvas.style.width='100%'; canvas.style.height='100%';canvas.style.touchAction='none';
  host.appendChild(canvas);
  const g=canvas.getContext('2d')!;
  const images:Partial<Record<Graphic,HTMLImageElement>>={};
  const center:Point={x:artWidth/2,y:artHeight/2};
  const fingers=new Map<number,Point>();
  const reducedMotion=window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let width=0,height=0,dpr=1,scale=1,normal=1,zoom=1,raf=0,last=0,alive=true;
  let time=0,started=0,shipping=0,arrival=0,shipMoves:false|'arrival'|'departure'=false;
  let focus:HarborSpot|null=null,effect:SceneEvent|null=null,dirty=true;
  let down:Point={x:0,y:0},dragged=false;
  let state:HarborSceneState={bridge:false,stall:false,voyage:1,bread:3,apples:0,shipPresent:true};

  function clampCamera(){
    const halfW=width/(scale*2),halfH=height/(scale*2);
    const left=-(plateWidth-artWidth)/2;
    center.x=halfW*2>=plateWidth?artWidth/2:clamp(center.x,left+halfW,left+plateWidth-halfW);
    center.y=halfH*2>=artHeight?artHeight/2:clamp(center.y,halfH,artHeight-halfH);
  }
  function resize(){
    const w=Math.max(1,host.clientWidth),h=Math.max(1,host.clientHeight);
    const ratio=Math.min(2,Math.max(1,window.devicePixelRatio||1));
    if(w===width && h===height && ratio===dpr) return;
    width=w;height=h;dpr=ratio;canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);
    // Fit all six targets on short screens, while letting the wider plate reveal its coast on tablets.
    const wide=w/h>.86;
    normal=wide?Math.max(w/plateWidth,Math.min(w/1140,h/1110)):Math.max(h/artHeight,Math.min(w/870,h/1400));
    scale=normal*zoom;
    if(zoom===1){center.x=artWidth/2;center.y=wide?818:artHeight/2;}
    clampCamera();dirty=true;
  }
  function toScreen(p:readonly number[]):Point{
    return {x:width/2+(p[0]!-center.x)*scale,y:height/2+(p[1]!-center.y)*scale};
  }
  function anchors():Record<HarborSpot,HarborAnchor>{
    const points={} as Record<HarborSpot,HarborAnchor>;
    for(const key of names){
      const p=toScreen(location[key]);
      points[key]={...p,visible:p.x>12 && p.y>12 && p.x<width-12 && p.y<height-12 && (key!=='ship'||state.shipPresent)};
    }
    return points;
  }
  function shipPose() {
    if(shipMoves==='departure'){
      const travel=clamp((time-shipping)/3.4,0,1);
      if(travel>=1){shipMoves=false;return null;}
      return {dx:travel*(200+travel*540),dy:travel*138,alpha:1-Math.max(0,(travel-.8)*5)};
    }
    if(shipMoves==='arrival'){
      const travel=clamp((time-arrival)/1.6,0,1);
      if(travel>=1)shipMoves=false;
      return {dx:-185*(1-travel)*(1-travel),dy:70*(1-travel),alpha:.55+.45*travel};
    }
    return state.shipPresent?{dx:0,dy:0,alpha:1}:null;
  }
  function plate(ctx:CanvasRenderingContext2D,key:Plate,dx=0,dy=0){
    const pic=images[key],p=placements[key];
    if(pic)ctx.drawImage(pic,p[0]!+dx,p[1]!+dy);
    else if(key==='boat'){
      // A readable trading vessel remains available if its high-resolution plate cannot be opened.
      ctx.save();ctx.translate(location.ship[0]+dx,location.ship[1]-42+dy);
      ctx.fillStyle='#91724c';ctx.strokeStyle='#5e533f';ctx.lineWidth=2.5;
      ctx.beginPath();ctx.moveTo(-64,-4);ctx.lineTo(68,7);ctx.quadraticCurveTo(39,44,-49,24);ctx.closePath();ctx.fill();ctx.stroke();
      ctx.beginPath();ctx.moveTo(-4,5);ctx.lineTo(-4,-83);ctx.stroke();
      ctx.fillStyle='#eee5cb';ctx.beginPath();ctx.moveTo(-8,-76);ctx.lineTo(43,-32);ctx.lineTo(-9,-21);ctx.closePath();ctx.fill();ctx.stroke();ctx.restore();
    }else{
      const site=key==='bridge'?chartPoint(20.25,21.5):chartPoint(28.5,24.5);
      ctx.save();ctx.translate(site[0],site[1]);ctx.rotate(.14);ctx.lineWidth=2;ctx.strokeStyle='#776346';
      if(key==='bridge'){ctx.fillStyle='#cfba90';ctx.fillRect(-50,-13,99,23);ctx.strokeRect(-50,-13,99,23);}
      else {ctx.fillStyle='#9c7554';ctx.fillRect(-16,-22,32,25);for(let j=0;j<5;j++){ctx.fillStyle=j%2?'#c5785a':'#fff0d3';ctx.fillRect(-19+j*8,-32,8,14);}}
      ctx.restore();
    }
  }
  function paint(ctx:CanvasRenderingContext2D,photo=false){
    const base=images.town||images.preview;
    if(base)ctx.drawImage(base,(artWidth-plateWidth)/2,0,plateWidth,artHeight);
    if(state.bridge)plate(ctx,'bridge');
    if(state.stall)plate(ctx,'stall');
    const ship=photo?(state.shipPresent?{dx:0,dy:0,alpha:1}:null):shipPose();
    if(ship){
      const bob=reducedMotion?0:Math.sin(time*1.25)*1.45;
      ctx.save();ctx.globalAlpha=ship.alpha;
      ctx.strokeStyle='rgba(252,251,229,.54)';ctx.lineWidth=2;
      const boatBase=chartPoint(26.3,37.2,.4);
      for(let i=0;i<3;i++){
        const q=(time*.23+i/3)%1;
        ctx.beginPath();ctx.ellipse(boatBase[0]+ship.dx,boatBase[1]+ship.dy,75+q*20,15+q*6,.16,.22,2.7);ctx.stroke();
      }
      plate(ctx,'boat',ship.dx,ship.dy+bob);ctx.restore();
    }
    drawLife(ctx,state,photo?null:focus,time,photo?null:effect,time-started);
  }
  function draw(){
    resize();g.setTransform(dpr,0,0,dpr,0,0);
    g.fillStyle='#bed7cd';g.fillRect(0,0,width,height);
    g.translate(width/2,height/2);g.scale(scale,scale);g.translate(-center.x,-center.y);
    paint(g);dirty=false;
  }
  function frame(now:number){
    if(!alive)return;
    const step=last?Math.min((now-last)/1000,.18):0;
    const limit=reducedMotion?160:50;
    if(!document.hidden && (!last || now-last>=limit || dirty)){
      time+=step;last=now;draw();
    }else if(document.hidden)last=now;
    raf=requestAnimationFrame(frame);
  }
  function local(e:{clientX:number;clientY:number}):Point{
    const b=canvas.getBoundingClientRect();return {x:e.clientX-b.left,y:e.clientY-b.top};
  }
  function zoomTo(value:number,at:Point){
    const next=clamp(value,1,2.45);if(next===zoom)return;
    const worldX=center.x+(at.x-width/2)/scale,worldY=center.y+(at.y-height/2)/scale;
    zoom=next;scale=normal*zoom;
    center.x=worldX-(at.x-width/2)/scale;center.y=worldY-(at.y-height/2)/scale;clampCamera();dirty=true;
  }
  function press(e:PointerEvent){
    if(e.pointerType==='mouse' && e.button!==0) return;
    const p=local(e);if(!fingers.size){down=p;dragged=false;}else dragged=true;
    fingers.set(e.pointerId,p);
    try{canvas.setPointerCapture(e.pointerId);}catch{/* A cancelled contact never starts a gesture. */}
  }
  function move(e:PointerEvent){
    const previous=fingers.get(e.pointerId);if(!previous)return;
    const p=local(e);
    if(fingers.size>1){
      const other=Array.from(fingers.entries()).find(([id])=>id!==e.pointerId)?.[1];
      if(other){
        const d=distance(other,previous);
        if(d>1)zoomTo(zoom*distance(other,p)/d,{x:(other.x+p.x)/2,y:(other.y+p.y)/2});
      }
    }else{
      if(distance(p,down)>5)dragged=true;
      if(dragged){center.x-=(p.x-previous.x)/scale;center.y-=(p.y-previous.y)/scale;clampCamera();dirty=true;}
    }
    fingers.set(e.pointerId,p);
  }
  function release(e:PointerEvent){
    if(!fingers.delete(e.pointerId))return;
    if(e.type==='pointercancel'){dragged=true;return;}
    if(fingers.size || dragged)return;
    const p=local(e),spots=anchors();
    // Hit the object as well as its paper label.
    let nearest:HarborSpot|null=null,rad=34;
    for(const key of names){
      const a=spots[key];if(!a.visible || (key==='apples' && state.voyage===1&&!state.apples))continue;
      const separation=distance(p,{x:a.x,y:a.y+7});
      if(separation<rad){nearest=key;rad=separation;}
    }
    if(nearest)onSpot(nearest);
  }
  function wheel(e:WheelEvent){
    e.preventDefault();zoomTo(zoom*Math.exp(-e.deltaY*.0012),local(e));
  }
  canvas.addEventListener('pointerdown',press);
  canvas.addEventListener('pointermove',move);
  canvas.addEventListener('pointerup',release);
  canvas.addEventListener('pointercancel',release);
  canvas.addEventListener('wheel',wheel,{passive:false});
  window.addEventListener('resize',resize);
  const observer=typeof ResizeObserver==='function'?new ResizeObserver(resize):null;observer?.observe(host);
  for(const name of Object.keys(imageUrls) as Graphic[]){
    const pic=new Image();
    pic.onload=()=>{if(alive){images[name]=pic;dirty=true;}};
    pic.src=imageUrls[name];
  }
  resize();draw();raf=requestAnimationFrame(frame);
  return {
    update(next){
      if(state.shipPresent&&!next.shipPresent){shipping=time;shipMoves='departure';}
      if(!state.shipPresent&&next.shipPresent){arrival=time;shipMoves='arrival';}
      state={...next};dirty=true;
    },
    anchors,
    focus(spot){focus=spot;dirty=true;},
    play(event){effect=event;started=time;dirty=true;},
    capture(){
      const photo=document.createElement('canvas');photo.width=1080;photo.height=1370;
      const pen=photo.getContext('2d')!;pen.fillStyle='#bed7cd';pen.fillRect(0,0,photo.width,photo.height);
      pen.translate(0,-105);paint(pen,true);return photo;
    },
    destroy(){
      alive=false;cancelAnimationFrame(raf);observer?.disconnect();window.removeEventListener('resize',resize);
      canvas.remove();fingers.clear();
    }
  };
}
