import { fileURLToPath } from 'node:url'
import { normalizePath } from 'vite'

/** Adapt vertex uploads and large non-indexed draws for the Tap native bridge. */
export function tapVertexUploads() {
  const modulePath = normalizePath(fileURLToPath(import.meta.resolve('three')))
  const adapter = normalizePath(fileURLToPath(new URL('../taptap/vertex-upload.js',import.meta.url)))
  const triangleDraw = normalizePath(fileURLToPath(new URL('../taptap/triangle-draw.js',import.meta.url)))
  const attributes = /function WebGLAttributes\(\s*gl\s*\)\s*\{/g
  const completeUpload = /gl\.bufferSubData\(\s*bufferType,\s*0,\s*array\s*\)/g
  const rangedUpload = /gl\.bufferSubData\(\s*bufferType,\s*range\.start\s*\*\s*array\.BYTES_PER_ELEMENT,\s*array,\s*range\.start,\s*range\.count\s*\)/g
  const setupAttributes = /function setupVertexAttributes\( object, material, program, geometry \)/g
  const ordinaryOffset = /\( size \/ programAttribute\.locationSize \) \* i \* bytesPerElement,/g
  const interleavedOffset = /\( offset \+ \( size \/ programAttribute\.locationSize \) \* i \) \* bytesPerElement,/g
  const bindingApi = /disableUnusedAttributes: disableUnusedAttributes(?=\s*\})/g
  const directDraw = /renderer\.render\( drawStart, drawCount \);/g
  let applied = false
  return {
    name:'taptap-vertex-uploads',
    enforce:'pre',
    transform(source,id) {
      if (normalizePath(id) !== modulePath) return null
      if ([attributes,completeUpload,rangedUpload,setupAttributes,ordinaryOffset,interleavedOffset,bindingApi,directDraw]
        .some(pattern=>[...source.matchAll(pattern)].length !== 1)) {
        throw Error('Review TapTap vertex uploads and draws against the installed Three.js WebGL backend.')
      }
      applied = true
      return `import { createTapVertexUpload } from ${JSON.stringify(adapter)};\n` +
        `import { drawTapTriangles, TAP_TRIANGLE_VERTICES } from ${JSON.stringify(triangleDraw)};\n` + source
        .replace(attributes,'$&\nconst uploadVertex = createTapVertexUpload(gl);')
        .replace(completeUpload,'uploadVertex(bufferType, 0, array, 0, array.length)')
        .replace(rangedUpload,'uploadVertex(bufferType, range.start * array.BYTES_PER_ELEMENT, array, range.start, range.count)')
        .replace(setupAttributes,'function setupVertexAttributes( object, material, program, geometry, vertexBase = 0 )')
        .replace(ordinaryOffset,'(vertexBase * size + (size / programAttribute.locationSize) * i) * bytesPerElement,')
        .replace(interleavedOffset,'(vertexBase * stride + offset + (size / programAttribute.locationSize) * i) * bytesPerElement,')
        .replace(bindingApi,'$&, setTapVertexBase: setupVertexAttributes')
        // The town pool uses per-vertex attributes for every input, including the slot. Other
        // meshes can use gl_VertexID or instance divisors and keep Three's normal draw path.
        .replace(directDraw,`if (drawStart + drawCount > TAP_TRIANGLE_VERTICES && renderer === bufferRenderer &&
          object.isMesh && !material.wireframe && geometry.attributes.slot && geometry.attributes.ink) {
          drawTapTriangles(drawStart, drawCount, renderer.render,
            base => bindingStates.setTapVertexBase(object, material, program, geometry, base));
        } else { $& }`)
    },
    buildEnd(error) {
      if (!error && !applied) throw Error('The TapTap build did not process the Three.js renderer.')
    },
  }
}
