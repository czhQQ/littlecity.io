/* global window, document */
// Measure the on-screen contribution of specific house surfaces in a fixed,
// cold-loaded town. Merely issuing draw calls or counting faces cannot pass.
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const root = fileURLToPath(new URL('../', import.meta.url))

async function houseTriangles(code, folder) {
  const vite = await createServer({
    root, configFile:false, cacheDir:path.join(folder,'tmp/visibility-vite'),
    resolve:{ alias:{ '@':path.join(root,'src') } },
    server:{ middlewareMode:true, hmr:false, ws:false, watch:null },
    optimizeDeps:{ noDiscovery:true,include:[] },
  })
  try {
    const [{decodeTown},{terrainOf},{resolveShape},{allGenerators,allParts},{PATTERN}] = await Promise.all(
      ['world/save','terrain/terrain','resolve/index','gen/discover','gen/mesh'].map(name => vite.ssrLoadModule('/src/'+name+'.ts')))
    const decoded = decodeTown(code)
    assert.ok(decoded.world,'A real saved town is required for house visibility')
    const shape = resolveShape(decoded.world,terrainOf(decoded.world))
    const generators = allGenerators(), parts = allParts()
    const houses = [...shape.structures.values()].filter(s => s.kind === 'house')
    const roof = [], wall = []
    for (const house of houses) {
      const {mesh} = generators.build(house,shape,parts)
      for (let v = 0; v < mesh.pattern.length; v += 3) {
        const pattern = mesh.pattern[v]
        const group = [PATTERN.shingles,PATTERN.thatch].includes(pattern) ? roof :
          [PATTERN.plaster,PATTERN.brick].includes(pattern) ? wall : null
        if (group) group.push(mesh.inkId[v]+':'+mesh.position.subarray(v*3,v*3+9).join(','))
      }
    }
    return {roof,wall,houses:houses.length}
  } finally { await vite.close() }
}

export async function checkHouseVisibility(page, folder, label, code, depthFault, citySha256) {
  const reference = await houseTriangles(code,folder)
  const result = await page.evaluate(({reference,depthFault}) => {
    const env = window.GameGlobal.littleCityEnvironment, view = env.__lc.view, renderer = env.__lcRenderer
    const ro = new Set(reference.roof), wa = new Set(reference.wall)
    const captured = new Set(), targets = new Set()
    const draw = renderer.render
    let signals, affectedDepthPasses = 0
    const gameDraw = view.render
    view.render = function(s) { signals = s; return gameDraw.call(this,s) }
    try {
      for (let i = 0; !signals && i < 8; i++) window.q.tick()
    } finally { view.render = gameDraw }
    if (!signals) throw Error('No game frame after reopening the saved town')
    renderer.render = function(scene,camera) {
      const materials = new Map(), target = renderer.getRenderTarget()
      if (camera.isOrthographicCamera && camera.near > 1 && !scene.overrideMaterial) {
        scene.traverse(o => {
          const g = o.geometry
          if (!o.visible || !g?.attributes.slot) return
          captured.add(g)
          targets.add([target?.textures?.length ?? 0,target?.texture?.internalFormat || target?.texture?.format,
            target?.depthTexture?.type ?? (target?.depthBuffer ? 'renderbuffer' : 'default')].join('/'))
          const multiOutput = target?.textures.length > 1 || target?.texture?.internalFormat === 'RGBA16UI'
          if ((depthFault === 'mrt' && multiOutput) || (depthFault === 'texture' && target?.depthTexture)) {
            const m = o.material
            if (!materials.has(m)) materials.set(m,[m.depthTest,m.depthWrite])
            m.depthTest = false
            m.depthWrite = false
          }
        })
      }
      if (materials.size) affectedDepthPasses++
      try { return draw.call(this,scene,camera) }
      finally { for (const [m,flags] of materials) [m.depthTest,m.depthWrite] = flags }
    }
    function snapshot() {
      gameDraw.call(view,signals)
      const c = document.createElement('canvas')
      c.width = window.q.screen.width
      c.height = window.q.screen.height
      const ctx = c.getContext('2d')
      ctx.drawImage(window.q.screen,0,0)
      return {w:c.width,h:c.height,pixels:ctx.getImageData(0,0,c.width,c.height).data,png:c.toDataURL()}
    }
    function measure(a,b) {
      const map = document.createElement('canvas')
      map.width = a.w
      map.height = a.h
      const ctx = map.getContext('2d'), mask = ctx.createImageData(a.w,a.h)
      const bins = Array(8*12).fill(0)
      let changed = 0
      for (let p = 0; p < a.pixels.length; p += 4) {
        const delta = Math.max(Math.abs(a.pixels[p]-b.pixels[p]), Math.abs(a.pixels[p+1]-b.pixels[p+1]),
          Math.abs(a.pixels[p+2]-b.pixels[p+2]))
        if (delta <= 20) continue
        changed++
        const i = p/4, x = i%a.w, y = Math.floor(i/a.w)
        bins[Math.floor(y/a.h*12)*8+Math.floor(x/a.w*8)]++
        mask.data.set([238,59,50,255],p)
      }
      ctx.putImageData(mask,0,0)
      return {changed,fraction:changed/(a.w*a.h),bins:bins.filter(n => n >= a.w*a.h*0.00004).length,mask:map.toDataURL()}
    }
    const groups = {roof:[],wall:[]}
    try {
      const base = snapshot()
      for (const geometry of captured) {
        const {position,color,ink} = geometry.attributes
        const count = Math.min(geometry.drawRange.count,position.count)
        for (let v = 0; v < count; v += 3) {
          const pattern = color.array[4*v+3]
          if (![2,12,13,15].includes(pattern)) continue
          const offset = 3*v, key = ink.array[2*v]+':'+position.array.subarray(offset,offset+9).join(',')
          const group = ro.has(key) ? groups.roof : wa.has(key) ? groups.wall : null
          if (group) group.push({position,offset})
        }
      }
      const parts = {}
      for (const [kind,triangles] of Object.entries(groups)) {
        const attributes = new Map()
        for (const {position,offset} of triangles) {
          if (!attributes.has(position)) attributes.set(position,position.array.slice())
          // Collapse each identified triangle onto one of its actual vertices.
          // Everything else, including terrain, actors and all other houses' details, stays intact.
          position.array.copyWithin(offset+3,offset,offset+3)
          position.array.copyWithin(offset+6,offset,offset+3)
        }
        try {
          for (const attr of attributes.keys()) { attr.clearUpdateRanges(); attr.needsUpdate = true }
          const hidden = snapshot()
          parts[kind] = {...measure(base,hidden),triangles:triangles.length,hidden:hidden.png}
        } finally {
          for (const [attr,original] of attributes) {
            attr.array.set(original)
            attr.clearUpdateRanges()
            attr.needsUpdate = true
          }
        }
      }
      const restored = snapshot()
      const restoredExactly = base.pixels.every((v,i) => v === restored.pixels[i])
      return {image:base.png,w:base.w,h:base.h,parts,restoredExactly,affectedDepthPasses,targets:[...targets]}
    } finally { renderer.render = draw }
  },{reference,depthFault})
  const writeImage = (name,data) => writeFile(path.join(folder,label+'-'+name+'.png'),Buffer.from(data.split(',')[1],'base64'))
  await writeImage('河畔实景',result.image)
  delete result.image
  for (const [kind,part] of Object.entries(result.parts)) {
    const name = kind === 'roof' ? '屋顶' : '墙面'
    await writeImage(name+'可见区',part.mask)
    await writeImage('移除'+name,part.hidden)
    delete part.mask
    delete part.hidden
  }
  const report = {...result,citySha256,houses:reference.houses,depthFault,referenceTriangles:{roof:reference.roof.length,wall:reference.wall.length}}
  await writeFile(path.join(folder,label+'-房屋可见度.json'),JSON.stringify(report,null,2)+'\n')
  return report
}

export function assertHouseVisibility(report) {
  const { roof,wall } = report.parts
  if (report.depthFault === 'texture') {
    assert.ok(report.affectedDepthPasses > 0,'The sampleable-depth fault must actually affect a town pass')
  }
  assert.ok(report.restoredExactly,'Restoring the marked house faces must restore the actual screenshot pixel for pixel')
  assert.ok(report.houses >= 45,'The river fixture must contain the expected residential areas')
  for (const [kind,part] of Object.entries(report.parts)) {
    assert.ok(part.triangles >= report.referenceTriangles[kind]*0.98,'The live town must contain the expected '+kind+' triangles')
    assert.ok(part.bins >= 6,'Visible house '+kind+' surfaces must span multiple areas of town')
  }
  // In the fixed, centred river fixture, normal 1.0.4 has 1.02% roof and
  // 0.42% wall coverage. A depthless town still draws the very same triangles
  // but exposes zero pixels from either. Allow camera and driver rasterization variation.
  assert.ok(roof.fraction >= 0.003,'The screenshot must show a substantial area of real house roofs')
  assert.ok(wall.fraction >= 0.001,'The screenshot must show a substantial area of real house walls')
}
