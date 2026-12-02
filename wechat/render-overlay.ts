import * as THREE from 'three';

type HudUpdate = boolean | { y: number; h: number };

/** Composite the transparent WeChat 2D canvas onto the town's existing WebGL context. */
export function createOverlay(renderer: THREE.WebGLRenderer) {
  const scene = new THREE.Scene();
  const camera = new THREE.Camera();
  const geometry = new THREE.PlaneGeometry(2, 2);
  const material = new THREE.ShaderMaterial({
    uniforms: { hud: { value: null } },
    vertexShader: `varying vec2 pixels;
      void main() {
        pixels = vec2(uv.x, 1.0 - uv.y);
        gl_Position = vec4(position.xy, 0.0, 1.0);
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
        // A moving climate slider updates one horizontal band. Reading contiguous
        // rows keeps the restore copy and the GPU upload to one transfer each.
        const partial = typeof dirty === 'object' && !reallocate && source === canvas;
        const top = partial ? Math.max(0, Math.floor(dirty.y)) : 0;
        const end = partial ? Math.min(height, Math.ceil(dirty.y + dirty.h)) : height;
        const rgba = context.getImageData(0, top, width, end - top).data;
        const bytes = new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength);
        if (reallocate || !texture) {
          texture?.dispose();
          texture = new THREE.DataTexture(bytes, width, height);
          texture.minFilter = texture.magFilter = THREE.LinearFilter;
          material.uniforms.hud!.value = texture;
          texture.needsUpdate = true;
        } else if (partial) {
          texture.image.data!.set(bytes, top * width * 4);
          strip.image = { data: bytes, width, height: end - top };
          renderer.copyTextureToTexture(strip, texture, null, destination.set(0, top));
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
      strip.dispose();
      texture?.dispose();
      material.dispose();
      geometry.dispose();
    },
  };
}
