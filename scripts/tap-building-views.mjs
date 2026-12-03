/* global window, document */
// Per-house image coverage, independently identified by the original generators.
// Geometries from different houses are masked together only if their projected bounds do not overlap.
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const root = fileURLToPath(new URL('../',import.meta.url))

async function manifest(code,folder) {
  const vite = await createServer({root,configFile:false,cacheDir:path.join(folder,'tmp/views-vite'),
    resolve:{alias:{'@':path.join(root,'src')}},server:{middlewareMode:true,hmr:false,ws:false,watch:null},
    optimizeDeps:{noDiscovery:true,include:[]}})
  try {
    const [{decodeTown},{terrainOf},{resolveShape},{allGenerators,allParts},{MeshBuilder},{roofRegions},{keyX,keyY,keyZ}] =
      await Promise.all(['world/save','terrain/terrain','resolve/index','gen/discover','gen/mesh','resolve/facts/roofs.fact','core/grid']
        .map(s=>vite.ssrLoadModule('/src/'+s+'.ts')))
    const w=decodeTown(code).world, terrain=terrainOf(w), shape=resolveShape(w,terrain)
    const gen=allGenerators(),parts=allParts(), regions=roofRegions(shape.facts).byStructure
    const houses=[],structures={}
    for (const s of shape.structures.values()) {
      structures[s.kind]=(structures[s.kind]||0)+1
      if (s.kind!=='house') continue
      const builder=new MeshBuilder({ink:s.id}), {mesh}=gen.build(s,shape,parts)
      const wall=builder.inkOf('walls'), roofs=new Set(), flats=new Set()
      for (const r of regions.get(s.id)||[]) {
        roofs.add(builder.inkOf('roof'+r.index));flats.add(builder.inkOf('terrace'+r.index))
      }
      const partsByName={roof:[],wall:[],terrace:[]},bounds=[Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity]
      for(let v=0;v<mesh.pattern.length;v+=3) {
        for(let j=v*3;j<v*3+9;j++){
          const axis=j%3,x=mesh.position[j]
          bounds[axis]=Math.min(bounds[axis],x);bounds[axis+3]=Math.max(bounds[axis+3],x)
        }
        const ink=mesh.inkId[v],kind=ink===wall?'wall':roofs.has(ink)?'roof':flats.has(ink)?'terrace':null
        if(kind)partsByName[kind].push(ink+':'+mesh.position.subarray(v*3,v*3+9).join(','))
      }
      const cells=s.cells.map(c=>[keyX(c),keyY(c),keyZ(c)])
      houses.push({id:s.id,role:shape.roles.get(s.id)?.role||'dwelling',color:s.color,cells,bounds,...partsByName})
    }
    return {seed:w.seed,blocks:w.blocks.size,structures,supports:shape.supports?.size ?? shape.supports?.length,houses}
  } finally { await vite.close() }
}

export const buildingViews = [
  {name:'全岛',yaw:45,pitch:35,zoom:0.50,target:[31,1,29.5]},
  {name:'低角度',yaw:126,pitch:17,zoom:0.78,target:[26,2,26]},
  {name:'近景',yaw:126,pitch:17,zoom:1.22,target:[24,2,25]},
  {name:'反向',yaw:306,pitch:17,zoom:0.78,target:[26,2,26]},
]

export async function measureBuildingViews(page,folder,code,{label,citySha256,modes=['normal'],views=buildingViews}) {
  const reference=await manifest(code,folder)
  const meta=await page.evaluate(({houses})=>{
    const {__lc:{view},__lcRenderer:renderer}=window.GameGlobal.littleCityEnvironment
    const q=window.q, render=view.render, draw=renderer.render, surfaces=new Map(), captures=new Set()
    let signal, mode='normal', exceed=0, depthFaults=0
    const targets=new Map()
    view.render=function(s){signal=s;return render.call(view,s)}
    try { for(let i=0;!signal&&i<8;i++)q.tick() } finally { view.render=render }
    if(!signal)throw Error('No rendered game frame')
    renderer.render=function(scene,cam) {
      const restore=new Map(),counts=new Map(),rt=renderer.getRenderTarget()
      if (rt && cam.isOrthographicCamera && cam.near>1 && !scene.overrideMaterial) {
        scene.traverse(o=>{
          const g=o.geometry
          if(!o.visible||!g?.attributes.slot)return
          captures.add(g)
          const descriptor={w:rt.width,h:rt.height,colors:rt.textures.length,
            colorType:rt.texture.type,depth:rt.depthTexture?.type??(rt.depthBuffer?'renderbuffer':'none')}
          targets.set(JSON.stringify(descriptor),descriptor)
          if(mode==='depthless') {
            const m=o.material
            if(!restore.has(m))restore.set(m,[m.depthTest,m.depthWrite])
            m.depthTest=false;m.depthWrite=false
          }
          if(mode==='count16' && g.drawRange.count>65535 && !counts.has(g)){
            counts.set(g,g.drawRange.count);g.drawRange.count%=65536
          }
        })
      }
      depthFaults+=restore.size?1:0;exceed+=counts.size
      try {return draw.call(renderer,scene,cam)} finally {
        for(const [m,old] of restore)[m.depthTest,m.depthWrite]=old
        for(const [g,n] of counts)g.drawRange.count=n
      }
    }
    const canvas=document.createElement('canvas');canvas.width=q.screen.width;canvas.height=q.screen.height
    const ctx=canvas.getContext('2d',{willReadFrequently:true}),w=canvas.width,h=canvas.height
    const capture=()=>{
      render.call(view,signal);ctx.drawImage(q.screen,0,0);return ctx.getImageData(0,0,w,h).data
    }
    capture()
    const keyMap=new Map()
    for(const house of houses){
      const parts={roof:[],wall:[],terrace:[]};surfaces.set(house.id,parts)
      for(const k of Object.keys(parts))for(const key of house[k])keyMap.set(key,parts[k])
    }
    const idSet=new Set([...keyMap.keys()].map(s=>Number(s.split(':',1)[0])))
    for(const g of captures){
      const {position,ink}=g.attributes,count=Math.min(g.drawRange.count,position.count)
      for(let v=0;v<count;v+=3){
        const id=ink.array[v*2]
        if(!idSet.has(id))continue
        const offset=v*3,tri=keyMap.get(id+':'+position.array.subarray(offset,offset+9).join(','))
        if(tri)tri.push({position,offset})
      }
    }
    const matched=Object.fromEntries([...surfaces].map(([id,parts])=>[id,Object.fromEntries(Object.entries(parts).map(([k,tri])=>[k,tri.length]))]))
    function onScreen(house){
      const b=house.bounds, pts=[]
      for(let x=0;x<2;x++)for(let y=0;y<2;y++)for(let z=0;z<2;z++)pts.push(view.worldToScreen([b[x*3],b[1+y*3],b[2+z*3]]))
      const size=q.host.getWindowInfo(),sx=w/size.windowWidth,sy=h/size.windowHeight
      const xs=pts.map(p=>p[0]*sx),ys=pts.map(p=>p[1]*sy),margin=5
      return [Math.max(0,Math.floor(Math.min(...xs))-margin),Math.max(0,Math.floor(Math.min(...ys))-margin),
        Math.min(w,Math.ceil(Math.max(...xs))+margin),Math.min(h,Math.ceil(Math.max(...ys))+margin)]
    }
    const overlap=(a,b)=>a[0]<b[2]&&b[0]<a[2]&&a[1]<b[3]&&b[1]<a[3]
    window.buildingViewsProbe={
      stop(){renderer.render=draw},
      sample(camera,fault){
        view.setCamera(camera);mode=fault;depthFaults=0;exceed=0;targets.clear()
        const base=capture(), image=canvas.toDataURL(), sets=[],lines=[]
        for(const house of houses){
          const rect=onScreen(house),row={id:house.id,role:house.role,rect,roof:0,wall:0,terrace:0}
          lines.push(row)
          if(rect[2]<=rect[0]||rect[3]<=rect[1])continue
          let bucket=sets.find(s=>s.every(other=>!overlap(rect,other.rect)))
          if(!bucket){bucket=[];sets.push(bucket)}
          bucket.push(row)
        }
        for(const rows of sets)for(const kind of ['roof','wall','terrace']){
          const buffers=new Map()
          for(const row of rows)for(const {position,offset} of surfaces.get(row.id)[kind]){
            if(!buffers.has(position))buffers.set(position,position.array.slice())
            position.array.copyWithin(offset+3,offset,offset+3)
            position.array.copyWithin(offset+6,offset,offset+3)
          }
          if(!buffers.size)continue
          try{
            for(const attr of buffers.keys()){attr.clearUpdateRanges();attr.needsUpdate=true}
            const hidden=capture()
            for(const row of rows){
              const [x0,y0,x1,y1]=row.rect
              for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){
                const i=(y*w+x)*4
                if(Math.abs(base[i]-hidden[i])>20||Math.abs(base[i+1]-hidden[i+1])>20||Math.abs(base[i+2]-hidden[i+2])>20)row[kind]++
              }
            }
          }finally{
            for(const [attr,original] of buffers){attr.array.set(original);attr.clearUpdateRanges();attr.needsUpdate=true}
          }
        }
        const restored=capture()
        if(!base.every((v,i)=>v===restored[i]))throw Error('Whole source frame did not restore exactly')
        return {pose:view.getCamera(),width:w,height:h,targets:[...targets.values()],
          depthFaults,count16Truncations:exceed,rows:lines,image}
      },
    }
    return matched
  },{houses:reference.houses})
  const {houses,...world}=reference
  const report={label,citySha256,...world,houses:houses.map(({roof,wall,terrace,...h})=>({...h,reference:{roof:roof.length,wall:wall.length,terrace:terrace.length},matched:meta[h.id]})),views:{}}
  try{
    for(const camera of views)for(const mode of modes){
      const r=await page.evaluate(({camera,mode})=>window.buildingViewsProbe.sample(camera,mode),{camera,mode})
      const name=camera.name+'-'+mode
      await writeFile(path.join(folder,label+'-'+name+'.png'),Buffer.from(r.image.split(',')[1],'base64'));delete r.image
      report.views[name]=r
      await writeFile(path.join(folder,label+'-逐栋.json'),JSON.stringify(report,null,2)+'\n')
      console.log(label,name,'done')
    }
  }finally{await page.evaluate(()=>window.buildingViewsProbe.stop())}
  for(const h of report.houses)for(const k of ['roof','wall','terrace'])assert.equal(h.matched[k],h.reference[k],label+' house '+h.id+' '+k+' triangles')
  return report
}

// Compare only parts the reference actually shows from this exact pose. A door
// behind another house or a naturally bare wall must not become a failed house.
export function compareBuildingViews(reference,candidate,mode='normal') {
  assert.equal(reference.seed,candidate.seed)
  assert.equal(reference.blocks,candidate.blocks)
  const placement=r=>r.houses.map(h=>[h.id,h.cells,h.reference]).sort((a,b)=>a[0]-b[0])
  assert.deepEqual(placement(reference),placement(candidate),'Reference and candidate must contain the same houses and faces')
  const views={},lost=new Set(),reduced=new Set()
  for(const camera of Object.keys(candidate.views).filter(k=>k.endsWith('-'+mode)).map(k=>k.slice(0,-mode.length-1))){
    const original=reference.views[camera+'-normal'], observed=candidate.views[camera+'-'+mode]
    assert.ok(original,'Missing healthy reference for camera '+camera)
    assert.deepEqual([original.width,original.height,original.pose],[observed.width,observed.height,observed.pose])
    if(original.targets && observed.targets) {
      const sizes=view=>[...new Set(view.targets.map(t=>t.w+'×'+t.h))].sort()
      assert.deepEqual(sizes(original),sizes(observed),'Compare the town at the same physical resolution')
    }
    const now=new Map(observed.rows.map(r=>[r.id,r])),missing=[],partial=[]
    let tested=0
    for(const row of original.rows)for(const part of ['roof','wall','terrace']){
      const before=row[part],after=now.get(row.id)[part]
      if(before<20)continue
      tested++
      const entry={id:row.id,role:row.role,part,before,after}
      if(after<=before*0.2){missing.push(entry);lost.add(row.id)}
      else if(after<=before*0.5){partial.push(entry);reduced.add(row.id)}
    }
    views[camera]={tested,missing,partial}
  }
  assert.ok(Object.keys(views).length,'No matching camera measurements')
  return {mode,lostHouses:[...lost].sort((a,b)=>a-b),reducedHouses:[...reduced].sort((a,b)=>a-b),views}
}
