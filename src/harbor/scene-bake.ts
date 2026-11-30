// Development-only plate renderer. Open scene-bake.html through Vite, then call harborBake(bridge, stall, ship).
// The shipping game draws these plates locally and has no runtime WebGL requirement.
import { TerrainBuilder, TownBuilder } from '@/scenario/builder';
import { emptyWorld } from '@/world/world';
import { resolveTown } from '@/resolve';
import { createTownView } from '@/render';
import { createSignals } from '@/life/signals';
import { ShipBody } from '@/life/ships/body';
import { rotationY, translation, multiply } from '@/core/mat4';
import { artHeight, plateWidth, harborCamera, shipAt } from './scene-layout';

const seed = 7401;
function village(bridge: boolean, stall: boolean) {
  const land = new TerrainBuilder(seed);
  for (let z = 0; z < 46; z++) {
    for (let x = 0; x < 48; x++) {
      const shore = 31 + 2.3 * Math.sin(x * .12) + 1.8 * Math.sin(x * .33);
      if (z > shore || (x < 5 && z > 23)) continue;
      const high = (Math.sin(x * .18) + .7 * Math.cos(z * .31)) * 1.6 + (10 - z) * .36;
      land.set(x, z, z < 12 ? Math.max(1, Math.round(high + 1)) : 1);
    }
  }
  // The river opens inland from the western bay; either bank remains connected behind the mill.
  land.water(0,23,20,25).water(16,22,20,24).water(19,16,20,23).water(20,14,21,17);
  land.water(18,23,19,25);
  // A long timber quay crosses a clean open seafront.
  land.rect(20,29,31,33,1).rect(29,23,33,29,1).water(19,34,34,44);
  const terrain = land.build();
  const b = new TownBuilder(emptyWorld(seed),terrain,'merchant-harbor');
  b.stack('windmill',15,20,{floors:4}).garden(11,15,15,18);
  const streets=new Map<string,'path'|'plaza'>();
  function paving(type:'path'|'plaza', x0:number,z0:number,x1:number,z1:number){
    for(let x=x0;x<=x1;x++) for(let z=z0;z<=z1;z++) if(b.ground(x,z)) streets.set(x+','+z,type);
  }
  for(const [x,z,x1,z1] of [[13,19,18,19],[16,21,18,21],[18,13,18,22],[18,13,23,13],[23,13,23,24],[21,21,26,21],[26,17,26,26],[22,26,27,26],[22,26,22,33],[28,25,28,31],[25,31,25,33]]) paving('path',x!,z!,x1!,z1!);
  for(const [x,z,x1,z1] of [[24,17,30,20],[24,23,28,25],[21,30,31,32]]) paving('plaza',x!,z!,x1!,z1!);
  b.house(25,15,{w:3,d:2,floors:2,color:2}).house(27,15,{floors:1,color:2});
  b.house(30,17,{w:2,d:2,floors:2,color:4});
  b.house(24,21,{w:2,d:1,floors:2,color:6});
  b.house(28,20,{w:2,d:2,floors:2,color:1});
  b.house(21,27,{w:2,d:2,floors:2,color:2});
  b.house(23,28,{w:2,d:2,floors:3,color:4});
  b.house(34,25,{w:2,d:2,floors:2,color:0});
  b.house(18,28,{w:2,d:2,floors:2,color:7});
  b.house(13,20,{w:2,d:2,floors:1,color:3});
  b.house(16,15,{w:2,d:2,floors:1,color:4});
  b.house(21,11,{w:2,d:2,floors:3,color:1});
  b.house(26,12,{w:3,d:2,floors:2,color:7});
  b.house(29,12,{w:2,d:2,floors:2,color:3});
  b.house(13,12,{w:2,d:2,floors:2,color:7});
  b.house(10,19,{w:2,d:2,floors:2,color:1});
  b.house(32,18,{w:2,d:2,floors:1,color:0});
  b.house(33,23,{w:2,d:3,floors:2,color:3});
  b.house(15,28,{w:2,d:2,floors:1,color:6});
  b.house(12,27,{w:2,d:2,floors:2,color:2});
  b.house(16,30,{w:2,d:2,floors:2,color:4});
  for(const x of [29,31,33]) for(const z of [25,27]) b.put('tree',x,z);
  b.house(24,7,{w:2,d:2,floors:2,color:4}).house(27,6,{w:2,d:2,floors:2,color:2});
  b.house(19,8,{w:2,d:2,floors:1,color:1}).house(31,6,{w:2,d:2,floors:1,color:7});
  for(const [pos,kind] of streets){
    const [x,z]=pos.split(',').map(Number);
    if(b.onTerrain(x!,z!)===b.ground(x!,z!)) b.floor(kind,x!,z!);
  }
  b.fill('dock',21,34,31,34).fill('dock',22,35,29,35);
  b.put('stall',25,24,{rot:2,color:2});
  if (stall) b.put('stall',28,24,{rot:2,color:6});
  if (bridge) for(let x=19;x<=20;x++) b.block('arch',x,0,21);
  for (const [x,z] of [[31,15],[33,15],[35,15],[31,13],[33,13],[35,13],[32,29],[30,29],[32,31],[30,31],[14,14],[16,13],[17,12],[10,24],[25,11],[31,10],[16,9],[13,9],[34,20],[35,22],[10,28]]) {
    if(b.ground(x!,z!)) b.put('tree',x!,z!);
  }
  // Country above the working waterfront.
  for(let z=1;z<11;z+=2) for(let x=6;x<43;x+=3) {
    if ((x*7+z*3)%8<5 && b.ground(x,z)>0 && b.ground(x,z)===b.onTerrain(x,z)) b.put('tree',x,z);
  }
  return resolveTown(b.world, terrain);
}
const canvas = document.querySelector('canvas')!;
canvas.width=plateWidth; canvas.height=artHeight; canvas.style.width=plateWidth+'px'; canvas.style.height=artHeight+'px';
const view = createTownView(canvas,{pixelRatio:1,ink:'full',preserveDrawingBuffer:true});
view.resize(plateWidth,artHeight);
view.setCamera(harborCamera);
const signals = createSignals(seed); signals.hold('day'); signals.holdSeason('summer'); signals.holdWeather('clear');
let boat: ShipBody | undefined;
let previous = '';
async function harborBake(bridge=false,stall=false,showBoat=false) {
  const version = String(bridge)+String(stall);
  if(version!==previous){
    boat?.release(); boat=undefined;
    const town=village(bridge,stall);
    view.setTown(town.shape,town.dressing);
    // Trading ships, their stock and workers are animated by the game against its actual state.
    for(const actor of town.dressing.actors) if(actor.type!=='mill-cap'){
      view.stage.instance(actor.id)?.setVisible(false);
    }
    // These props are placed in every town. In the full game the seasonal systems hide them in summer.
    for(const prop of town.dressing.props) if(prop.type.startsWith('festival-')){
      view.stage.instance(prop.id)?.setVisible(false);
    }
    view.drawSeen?.();
    previous=version;
  }
  if(showBoat&&!boat){
    const hull=multiply(translation(shipAt[0],0.4,shipAt[1]),rotationY(1.30));
    boat=new ShipBody(view.stage,'cog',2,hull,1);
    boat.brace=-0.58;
    boat.pose(hull,-0.72,1.2);
  } else if(!showBoat && boat){boat.release();boat=undefined;}
  const started=performance.now();
  do{
    view.render(signals);
    if(view.started?.()!==false && !view.pending()) break;
    if(performance.now()-started>90000) throw new Error('Rendering timeout');
    await new Promise<void>(r=>setTimeout(r,55));
  }while(true);
  view.render(signals);
  return canvas.toDataURL('image/png');
}
Object.assign(window,{harborBake});
