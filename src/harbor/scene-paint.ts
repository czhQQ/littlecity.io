import { bridgeLine, chartPoint, loadingLine, oldLine } from './scene-layout';
import type { HarborSceneState, HarborSpot, SceneEvent } from './scene';

type G = CanvasRenderingContext2D;
type XY = readonly [number,number];
const clamp=(v:number,a:number,b:number)=>Math.max(a,Math.min(b,v));
function ellipse(g:G,x:number,y:number,rx:number,ry:number,fill:string,stroke?:string){
  g.beginPath();g.ellipse(x,y,rx,ry,0,0,Math.PI*2);g.fillStyle=fill;g.fill();
  if(stroke){g.strokeStyle=stroke;g.lineWidth=1.4;g.stroke();}
}
function path(g:G,points:readonly XY[],stroke:string,width:number,fill?:string){
  g.beginPath();points.forEach(([x,y],i)=>i?g.lineTo(x,y):g.moveTo(x,y));
  if(fill){g.closePath();g.fillStyle=fill;g.fill();}
  g.strokeStyle=stroke;g.lineWidth=width;g.lineCap='round';g.lineJoin='round';g.stroke();
}
function movingPoint(route:readonly XY[],step:number):XY{
  const lengths:number[]=[];let length=0;
  for(let i=1;i<route.length;i++){const a=route[i-1]!,b=route[i]!;const d=Math.hypot(b[0]-a[0],b[1]-a[1]);lengths.push(d);length+=d;}
  let along=clamp(step,0,1)*length;
  for(let i=0;i<lengths.length;i++){const d=lengths[i]!;if(along<=d){const k=along/d,a=route[i]!,b=route[i+1]!;return [a[0]+(b[0]-a[0])*k,a[1]+(b[1]-a[1])*k];}along-=d;}
  return route[route.length-1]!;
}
function paperBasket(g:G,x:number,y:number,apple:boolean,tag:boolean){
  g.save();g.translate(x,y);g.scale(1.18,1.18);
  ellipse(g,1.7,1,12.5,5,'rgba(73,58,33,.18)');
  path(g,[[-10,-9],[11,-7],[9,1],[3,3],[-8,0]],'#77552f',1.4,'#bd9458');
  path(g,[[-10,-8],[-4,-12],[6,-12],[11,-7],[4,-4],[-5,-5]],'#795533',1.3,'#907340');
  if(apple){[[-5,-9],[0,-11],[5,-9],[1,-7]].forEach(([ax,ay],i)=>{ellipse(g,ax!,ay!,3.3,3.1,i%2?'#d36849':'#b94b36','#91503b');});}
  else {for(let i=0;i<3;i++){ellipse(g,-4+i*4,-10+(i%2)*1.8,3.15,5.2,'#e3b66a','#a17a43');path(g,[[-5+i*4,-11],[-3+i*4,-13]],'#f8df96',.9);}}
  for(let i=0;i<3;i++)path(g,[[-7+i*5,-3],[-6+i*5,0]],'#8f6838',.7);
  if(tag){path(g,[[3,-7],[11,-5],[11,2],[3,0]],'#786744',.8,'#fceab4');path(g,[[7,-4],[7,-.5],[5,-2],[7,-.5],[9,-2]],'#325a63',1.1);}
  g.restore();
}
function lot(g:G,p:XY,n:number,apple:boolean,tag:number){
  const count=Math.min(24,Math.max(0,Math.floor(n)));
  const cols=Math.min(Math.ceil(Math.sqrt(count)),4);
  for(let i=0;i<count;i++){
    const x=(i%cols-(cols-1)/2)*25, row=Math.floor(i/cols);
    paperBasket(g,p[0]+x+row*2,p[1]+row*10+x*.11,apple,i<tag);
  }
}
function person(g:G,where:XY,time:number,coat:string,carrying=false){
  const [x,y]=chartPoint(where[0],where[1]);const s=Math.sin(time)*1.5;
  g.save();g.translate(x,y);ellipse(g,2,1,7.5,2.5,'rgba(50,56,40,.17)');
  path(g,[[-3,-7],[-3+s,0]],'#50473b',2.1);path(g,[[2,-7],[2-s,0]],'#5d5141',2.1);
  path(g,[[-3,-16],[1,-16],[4,-7],[-4,-6]],'#5c5647',1.3,coat);
  ellipse(g,-.3,-18.4,3.1,3.9,'#e9bd91','#695342');
  path(g,[[-3.7,-20],[1,-22],[3.1,-20],[.6,-19]],'#655340',1.1,'#705b44');
  path(g,[[2,-14],[4.3,-10+s],[5,-10+s]],'#825f46',1.8);
  if(carrying){ellipse(g,5.5,-10,4.7,4.2,'#e0bd7f','#8a775a');path(g,[[3.6,-14],[7,-14]],'#766748',1);}
  g.restore();
}
function handcart(g:G,from:XY,to:XY,time:number,loaded:boolean){
  const [x,y]=chartPoint(from[0],from[1]), end=chartPoint(to[0],to[1]);
  const dx=end[0]-x,dy=end[1]-y;
  const dir=dx>=0?1:-1, along=Math.hypot(dx,dy);
  if(along<.001)return;
  const shiftX=dx/along*13,shiftY=dy/along*9;
  g.save();g.translate(x+shiftX,y+shiftY);g.scale(dir,1);g.rotate(.08*Math.sin(time));
  ellipse(g,3,1,8.5,2.3,'rgba(67,57,43,.17)');
  path(g,[[-12,-5],[-5,-5],[7,-2]],'#766045',1.6);
  path(g,[[-6,-10],[8,-9],[6,-3],[-5,-4]],'#795d43',1.2,'#c8a46f');
  if(loaded){ellipse(g,.7,-11,4.8,3.4,'#e6c797','#9e8763');}
  ellipse(g,4,-1,2.4,2.7,'#4f5245','#514e42');g.restore();
}
function wharfSign(g:G){
  const [x,y]=chartPoint(21.25,33.35);
  g.save();g.translate(x,y);
  path(g,[[-12,0],[-12,-29]],'#745d3e',3.5);path(g,[[12,2],[12,-26]],'#745d3e',3.5);
  path(g,[[-16,-37],[16,-33],[16,-14],[-16,-18]],'#665236',1.8,'#e6c58a');
  path(g,[[-13,-34],[12,-31]],'#f6dea9',1.1);
  for(let i=0;i<3;i++)path(g,[[-9,-28+i*3],[8-i*3,-26+i*3]],'#97774b',1);
  g.restore();
}
function vacantSite(g:G,bridge:boolean){
  const points=bridge ? [[18.7,21.22],[21.2,21.22],[21.2,21.79],[18.7,21.79]] : [[28.1,24.03],[28.97,24.03],[28.97,24.96],[28.1,24.96]];
  const hull=points.map(p=>chartPoint(p[0]!,p[1]!));
  g.save();g.setLineDash([6,6]);path(g,[...hull,hull[0]!],'rgba(109,85,51,.8)',2);g.restore();
}
function route(g:G,line:readonly XY[],color:string,dash:number[]){
  const p=line.map(c=>chartPoint(c[0],c[1],1));
  g.save();g.setLineDash(dash);path(g,p,'rgba(250,245,218,.95)',7);path(g,p,color,3.4);g.restore();
  [p[0]!,p[p.length-1]!].forEach(([x,y])=>ellipse(g,x,y,4,3.4,color,'#fff6d9'));
}
function sails(g:G,time:number){
  // The cap is the original windmill actor. The wheel is posed about its world hub.
  const [x,y]=chartPoint(15.5,20.95,3.98);
  const angle=.24+time*.20;
  g.save();g.translate(x,y);g.transform(.96,.12,-.04,.90,0,0);g.rotate(angle);
  for(let i=0;i<4;i++){
    g.rotate(Math.PI/2);
    path(g,[[0,-2],[0,-47]],'#715c3c',2.7);
    path(g,[[1,-14],[10,-17],[13,-47],[1,-45]],'#765c3f',1.25,'#eee1ba');
    for(let j=0;j<4;j++)path(g,[[1,-20-j*6],[10+j*.5,-22-j*6]],'#a58e68',.85);
    path(g,[[5,-16],[7,-45]],'#a58e68',.8);
  }
  ellipse(g,0,0,3.6,3.6,'#997b51','#62533e');g.restore();
}
function orchard(g:G,voyage:number,third?:number){
  if(voyage===3&&!third)return;
  for(const [cx,cz] of [[29.5,25.5],[31.5,25.5],[29.5,27.5],[31.5,27.5]]){
    const [x,y]=chartPoint(cx!,cz!,1.6);
    [[-3,-4],[4,-6],[2,1]].forEach(([dx,dy])=>ellipse(g,x+dx!,y+dy!,2.1,2.1,'#bc5745','#8c5a42'));
  }
}
const quayWalk = [[21.7,31.1],[25.5,31.1],[27.5,32.25]] as const;
const marketWalk = [[24.5,18.5],[26.5,18.5],[26.5,23.6],[25.55,23.6]] as const;
export function drawLife(g:G,state:HarborSceneState,selected:HarborSpot|null,t:number,effect:SceneEvent|null,elapsed:number){
  if(!state.bridge)vacantSite(g,true);if(!state.stall)vacantSite(g,false);
  if(selected==='bridge'){route(g,oldLine,'#756a58',[10,7]);route(g,bridgeLine,'#b77f25',[]);}
  sails(g,t);orchard(g,state.voyage,state.thirdApples);wharfSign(g);
  const m=state.bridge?bridgeLine:oldLine;
  const carrier=state.inTransit ? Math.min(.98,.12+elapsed*.28) : (t/(state.bridge?12:21))%2;
  const outward=carrier<=1,at=outward?carrier:2-carrier;
  const miller=movingPoint(m,at);
  person(g,miller,t*9,'#8b9260');
  handcart(g,miller,movingPoint(m,at+(outward ? 0.02 : -0.02)),t*3,outward);
  const marketStep=(t/13+.2)%2;
  person(g,movingPoint(marketWalk,marketStep<=1?marketStep:2-marketStep),t*7,'#ac775c');
  const pierStep=(t/16+.45)%2;
  person(g,movingPoint(quayWalk,pierStep<=1?pierStep:2-pierStep),t*8,'#708a90');
  const cartStep=(t/24)%2;
  if(effect==='retail'&&elapsed<2)person(g,movingPoint(loadingLine,clamp(elapsed/2,0,1)),t*10,'#bd8451',true);
  else person(g,movingPoint(loadingLine,cartStep<=1?cartStep:2-cartStep),t*7,'#9b6e57',cartStep<=1);
  lot(g,chartPoint(24.3,32.3),state.bread,false,state.reservedBread??0);
  lot(g,chartPoint(28.8,32.6),state.apples,true,state.reservedApples??0);
  if(effect==='ship'&&elapsed<1.2) {
    const p=chartPoint(25.8+elapsed*.32,32.2+elapsed*3.1);
    paperBasket(g,p[0],p[1]-Math.sin(elapsed*Math.PI/1.2)*6,false,true);
  }
  if((effect==='bridge'||effect==='stall')&&elapsed<1.4){
    const p=chartPoint(effect==='bridge'?20:28.5,effect==='bridge'?21.5:24.5);
    g.save();g.globalAlpha=.65*(1-elapsed/1.4);g.strokeStyle='#f3d173';g.lineWidth=3;g.beginPath();g.ellipse(p[0],p[1],(35+elapsed*25),(12+elapsed*9),.12,0,Math.PI*2);g.stroke();g.restore();
  }
}
