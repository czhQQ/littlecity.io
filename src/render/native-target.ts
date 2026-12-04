import * as THREE from 'three';
import { CELL_H, SIZE_X, SIZE_Z } from '@/core/grid';
import { project, type CameraFrame } from './camera';

/** Exercise the allocated town framebuffer, at its actual resolution. A complete framebuffer
 * alone does not show that writes reached both attachments or that a late far face lost. */
export function verifyNativeTarget(renderer: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget, checkDepth = true): boolean {
  const previous = renderer.getRenderTarget();
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1,-1,0, 3,-1,0, -1,3,0], 3));
  const mrt = target.textures.length === 2;
  const material = new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: 'in vec3 position; uniform float z; void main(){gl_Position=vec4(position.xy,z,1.);}',
    fragmentShader: `precision highp float; uniform float z; uniform float middle;
      layout(location=0) out vec4 color;
      ${mrt ? 'layout(location=1) out vec4 id;' : ''}
      void main(){
        bool nearFace=z<0.;
        if(nearFace && gl_FragCoord.x>=middle) discard;
        ${checkDepth ? '' : 'if(!nearFace && gl_FragCoord.x<middle) discard;'}
        color=nearFace?vec4(1.,0.,0.,1.):vec4(0.,1.,0.,1.);
        ${mrt ? 'id=nearFace?vec4(0.,0.,1.,1.):vec4(1.,0.,1.,1.);' : ''}
      }`,
    uniforms: { z: { value: -0.001 }, middle: { value: target.width / 2 } },
    depthTest: checkDepth, depthWrite: checkDepth, blending: THREE.NoBlending,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  const scene = new THREE.Scene().add(mesh), camera = new THREE.Camera();
  try {
    const gl = renderer.getContext();
    renderer.setRenderTarget(target);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) return false;
    renderer.clear(true, true, false);
    renderer.render(scene, camera);
    material.uniforms.z!.value = 0.001;
    material.uniformsNeedUpdate = true;
    renderer.render(scene, camera);
    const pixel = new Uint8Array(4);
    for (let i = 0; i < target.textures.length; i++) {
      for (const right of [false, true]) {
        const x = Math.floor(target.width * (right ? 0.75 : 0.25));
        const y = Math.floor(target.height * (right ? 0.25 : 0.75));
        pixel.fill(17);
        renderer.readRenderTargetPixels(target, x, y, 1, 1, pixel, undefined, i);
        const expectRed = i === 0 ? !right : right;
        if (pixel[0] !== Number(expectRed) * 255 || pixel[1] !== (i === 0 && right ? 255 : 0)
            || pixel[2] !== (i === 1 ? 255 : 0) || pixel[3] !== 255) return false;
      }
    }
    return true;
  } catch { return false; }
  finally {
    renderer.setRenderTarget(previous);
    geometry.dispose();
    material.dispose();
  }
}

type Target = { draw: THREE.WebGLRenderTarget; out: THREE.WebGLRenderTarget };

/** Inspect real geometry on scanlines through visible land. Paper and its slab shadow lie on
 * one known colour segment. A town contributes both opaque ink IDs and paint outside that segment.
 * A camera aimed away from the land, or an unsupported readback, supplies no negative evidence. */
export function inspectTownPixels(renderer: THREE.WebGLRenderer, target: Target, frame: CameraFrame,
  heights: Uint8Array, paper: THREE.Vector3, ink: THREE.Vector3, shadow: number): 'visible' | 'no-ids' | 'blank' | 'unknown' {
  const { width, height } = target.draw;
  const rows = new Map<number, number>();
  for (let z = 1; z < SIZE_Z; z += 3) for (let x = 1; x < SIZE_X; x += 3) {
    const land = heights[z * SIZE_X + x]!;
    if (!land) continue;
    const [sx, sy] = project(frame, [x + 0.5, land * CELL_H, z + 0.5], width, height);
    if (sx < 2 || sx >= width - 2 || sy < 2 || sy >= height - 2) continue;
    rows.set(Math.floor(sy * 6 / height), height - 1 - Math.floor(sy));
  }
  if (!rows.size) return 'unknown';
  const color = new Uint8Array(width * 4), ids = new Uint8Array(width * 4);
  const dr = ink.x - paper.x, dg = ink.y - paper.y, db = ink.z - paper.z;
  const norm = dr * dr + dg * dg + db * db || 1;
  const mrt = target.out === target.draw;
  let painted = 0, identified = 0;
  try {
    for (const row of rows.values()) {
      color.fill(17); ids.fill(17);
      renderer.readRenderTargetPixels(target.draw, 0, row, width, 1, color, undefined, 0);
      renderer.readRenderTargetPixels(target.out, 0, row, width, 1, ids, undefined, mrt ? 1 : 0);
      if (color.every(v => v === 17) || ids.every(v => v === 17)) return 'unknown';
      for (let j = 0; j < color.length; j += 4) {
        if (color[j]! + color[j+1]! + color[j+2]! <= 3) continue;
        const r = color[j]! / 255 - paper.x, g = color[j+1]! / 255 - paper.y, b = color[j+2]! / 255 - paper.z;
        const t = Math.max(0, Math.min(shadow, (r * dr + g * dg + b * db) / norm));
        if (Math.max(Math.abs(r-t*dr), Math.abs(g-t*dg), Math.abs(b-t*db)) < 3 / 255) continue;
        painted++;
        if (ids[j+2] || ids[j+3]) identified++;
        if (identified >= 4) return 'visible';
      }
    }
  } catch { return 'unknown'; }
  return painted >= 4 ? 'no-ids' : 'blank';
}
