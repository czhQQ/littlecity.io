import type * as THREE from 'three';
import { expect, test, vi } from 'vitest';
import { createOverlay } from '../wechat/render-overlay';

test('the HUD releases its CPU upload data and rebuilds the texture from the canvas after context restoration', () => {
  const getImageData = vi.fn((_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }));
  const canvas = { width: 120, height: 240, getContext: () => ({ getImageData }) } as unknown as HTMLCanvasElement;
  const events = new EventTarget();
  const uploaded: THREE.DataTexture[] = [];
  const patches: THREE.DataTexture[] = [];
  const renderer = {
    domElement: events,
    setRenderTarget() {},
    render(scene: THREE.Scene) {
      const plane = scene.children[0] as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
      const texture = plane.material.uniforms.hud!.value as THREE.DataTexture;
      if (texture.image.data) {
        uploaded.push(texture);
        texture.onUpdate?.(texture);
      }
    },
    copyTextureToTexture(patch: THREE.DataTexture) {
      expect(patch.image.data?.byteLength).toBe(8 * 12 * 4);
      patches.push(patch);
    },
  };
  const overlay = createOverlay(renderer as unknown as THREE.WebGLRenderer);
  overlay.draw(canvas, true);
  overlay.draw(canvas, { x: 10, y: 15, w: 8, h: 12 });
  overlay.draw(canvas, false);
  events.dispatchEvent(new Event('webglcontextrestored'));
  overlay.draw(canvas, false);
  expect(getImageData.mock.calls).toEqual([[0, 0, 120, 240], [10, 15, 8, 12], [0, 0, 120, 240]]);
  expect(uploaded).toHaveLength(2);
  expect(patches).toHaveLength(1);
  expect(uploaded[0]!.image.data).toBeNull();
  expect(patches[0]!.image.data).toBeNull();
  overlay.dispose();
});
