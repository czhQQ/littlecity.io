import { fileURLToPath } from 'node:url'
import { normalizePath } from 'vite'

/** Keep partial vertex uploads on the three-argument WebGL path used by native bridges. */
export function tapVertexUploads() {
  const modulePath = normalizePath(fileURLToPath(import.meta.resolve('three')))
  const adapter = normalizePath(fileURLToPath(new URL('../taptap/vertex-upload.js',import.meta.url)))
  const attributes = /function WebGLAttributes\(\s*gl\s*\)\s*\{/g
  const completeUpload = /gl\.bufferSubData\(\s*bufferType,\s*0,\s*array\s*\)/g
  const rangedUpload = /gl\.bufferSubData\(\s*bufferType,\s*range\.start\s*\*\s*array\.BYTES_PER_ELEMENT,\s*array,\s*range\.start,\s*range\.count\s*\)/g
  let applied = false
  return {
    name:'taptap-vertex-uploads',
    enforce:'pre',
    transform(source,id) {
      if (normalizePath(id) !== modulePath) return null
      if ([attributes,completeUpload,rangedUpload].some(pattern=>[...source.matchAll(pattern)].length !== 1)) {
        throw Error('Review the TapTap vertex upload adapter against the installed Three.js WebGLAttributes.')
      }
      applied = true
      return `import { createTapVertexUpload } from ${JSON.stringify(adapter)};\n` + source
        .replace(attributes,'$&\nconst uploadVertex = createTapVertexUpload(gl);')
        .replace(completeUpload,'uploadVertex(bufferType, 0, array, 0, array.length)')
        .replace(rangedUpload,'uploadVertex(bufferType, range.start * array.BYTES_PER_ELEMENT, array, range.start, range.count)')
    },
    buildEnd(error) {
      if (!error && !applied) throw Error('The TapTap build did not process the Three.js renderer.')
    },
  }
}
