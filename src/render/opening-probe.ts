import * as THREE from 'three';

/** Reproduce a pool mesh's native attribute layout on a single triangle. ANGLE can finish
 * linking a program but still build the input layout and specialize its draw on first use. */
export function poolProbe(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  g.setAttribute('normal', new THREE.Int8BufferAttribute([0, 127, 0, 0, 0, 127, 0, 0, 0, 127, 0, 0], 4, true));
  g.setAttribute('color', new THREE.Uint8BufferAttribute(new Uint8Array(12).fill(128), 4, true));
  g.setAttribute('ink', new THREE.Uint16BufferAttribute(new Uint16Array(6), 2));
  g.setAttribute('slot', new THREE.Uint16BufferAttribute(new Uint16Array(3), 1));
  return g;
}

/** Poll without forcing the just-submitted offscreen draw to finish on the render thread. */
export async function waitDraw(gl: WebGL2RenderingContext, cancelled: () => boolean): Promise<void> {
  const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  if (!fence) return;
  try {
    gl.flush();
    while (!cancelled() && gl.clientWaitSync(fence, 0, 0) === gl.TIMEOUT_EXPIRED) {
      await new Promise<void>((done) => setTimeout(done, 16));
    }
  } finally { gl.deleteSync(fence); }
}
