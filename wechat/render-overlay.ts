import * as THREE from 'three';
import type { HudUpdate } from './hud-paint';

/** Composite the transparent WeChat 2D canvas onto the town's existing WebGL context. */
export function createOverlay(renderer: THREE.WebGLRenderer) {
  const scene = new THREE.Scene();
  const camera = new THREE.Camera();
  // Two screen-aligned strips in one draw. The third coordinate selects the
  // upper or lower strip; its bounds change only on a full HUD repaint.
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([
    0,0,0, 1,0,0, 0,1,0, 1,1,0,
    0,0,1, 1,0,1, 0,1,1, 1,1,1,
  ], 3));
  geometry.setIndex([0,2,1, 2,3,1, 4,6,5, 6,7,5]);
  const clearRows = new THREE.Vector2(1,1);
  const material = new THREE.ShaderMaterial({
    uniforms: { hud: { value: null }, clearRows: { value: clearRows } },
    vertexShader: `uniform vec2 clearRows;
      varying vec2 pixels;
      void main() {
        vec2 ends = position.z < 0.5 ? vec2(0., clearRows.x) : vec2(clearRows.y, 1.);
        pixels = vec2(position.x, mix(ends.x, ends.y, position.y));
        gl_Position = vec4(pixels.x * 2. - 1., 1. - pixels.y * 2., 0., 1.);
      }`,
    fragmentShader: `uniform sampler2D hud;
      varying vec2 pixels;
      void main() { gl_FragColor = texture2D(hud, pixels); }`,
    depthTest: false,
    depthWrite: false,
    transparent: true,
    toneMapped: false,
  });
  const plane = new THREE.Mesh(geometry, material);
  plane.frustumCulled = false;
  scene.add(plane);
  let texture: THREE.DataTexture | null = null;
  let source: HTMLCanvasElement | null = null;
  const strip = new THREE.DataTexture();
  const destination = new THREE.Vector2();
  // The Canvas2D surface is the authoritative copy, including every partial edit.
  // Re-read it for the replacement GL context before drawing even an unchanged HUD.
  const restore = () => { source = null; };
  renderer.domElement.addEventListener('webglcontextrestored', restore);
  return {
    draw(canvas: HTMLCanvasElement, dirty: HudUpdate) {
      const { width, height } = canvas;
      if (width < 1 || height < 1) return;
      const reallocate = !texture || texture.image.width !== width || texture.image.height !== height;
      if (dirty || canvas !== source || reallocate) {
        // Typed RGBA pixels work with native Canvas and OffscreenCanvas on the
        // different WeChat renderers. Read/upload only when the UI actually changed.
        const context = canvas.getContext('2d');
        if (!context) return;
        // Both the climate slider and the flight pad provide backing-pixel bounds.
        const partial = typeof dirty === 'object' && 'x' in dirty && !reallocate && source === canvas;
        if (!partial) {
          if (typeof dirty === 'object' && 'clearRows' in dirty) {
            clearRows.set(dirty.clearRows[0] / height, dirty.clearRows[1] / height);
          } else clearRows.set(1,1);
        }
        const left = partial ? Math.max(0, Math.floor(dirty.x)) : 0;
        const right = partial ? Math.min(width, Math.ceil(dirty.x + dirty.w)) : width;
        const top = partial ? Math.max(0, Math.floor(dirty.y)) : 0;
        const end = partial ? Math.min(height, Math.ceil(dirty.y + dirty.h)) : height;
        const cols = right - left, rows = end - top;
        const rgba = context.getImageData(left, top, cols, rows).data;
        const bytes = new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength);
        if (reallocate || !texture) {
          texture?.dispose();
          texture = new THREE.DataTexture(bytes, width, height);
          texture.minFilter = texture.magFilter = THREE.LinearFilter;
          texture.onUpdate = uploaded => { (uploaded as THREE.DataTexture).image.data = null; };
          material.uniforms.hud!.value = texture;
          texture.needsUpdate = true;
        } else if (partial) {
          strip.image = { data: bytes, width: cols, height: rows };
          try { renderer.copyTextureToTexture(strip, texture, null, destination.set(left, top)); }
          finally { strip.image.data = null; }
        } else {
          texture.image.data = bytes;
          texture.needsUpdate = true;
        }
        source = canvas;
      }
      renderer.setRenderTarget(null);
      renderer.render(scene, camera);
    },
    dispose() {
      renderer.domElement.removeEventListener('webglcontextrestored', restore);
      strip.dispose();
      texture?.dispose();
      material.dispose();
      geometry.dispose();
    },
  };
}
