// Some native WebGL bridges accept the WebGL 1 upload signature but read the
// backing buffer instead of the submitted view. Check the same attribute types
// the town uses, without changing its ARRAY_BUFFER binding.
function preservesViewBounds(gl) {
  const target = gl.COPY_WRITE_BUFFER;
  if (typeof target !== 'number' || typeof gl.COPY_WRITE_BUFFER_BINDING !== 'number' ||
      typeof gl.getBufferSubData !== 'function') return false;
  let probe, previous;
  try {
    previous = gl.getParameter(gl.COPY_WRITE_BUFFER_BINDING);
    if (previous === undefined) return false;
    probe = gl.createBuffer();
    if (!probe) return false;
    gl.bindBuffer(target, probe);
    const expected = new Uint8Array(128);
    gl.bufferData(target, new Uint8Array(expected.length), gl.STREAM_DRAW);
    const types = [Float32Array, Int8Array, Uint8Array, Uint16Array];
    for (let i = 0; i < types.length; i++) {
      const parent = new types[i]([21, 37, 53, 69, 85, 101]);
      const view = parent.subarray(1, 4);
      const destination = i * 32;
      expected.set(new Uint8Array(view.buffer, view.byteOffset, view.byteLength), destination);
      gl.bufferSubData(target, destination, view);
    }
    const actual = new Uint8Array(expected.length);
    gl.getBufferSubData(target, 0, actual);
    return expected.every((byte, i) => actual[i] === byte);
  } catch {
    return false;
  } finally {
    if (probe) {
      try { gl.bindBuffer(target, previous); } catch { /* The context can be lost during the probe. */ }
      try { gl.deleteBuffer(probe); } catch { /* A lost context owns the remaining resource. */ }
    }
  }
}

/** Created with WebGLAttributes, including after a context restoration. */
export function createTapVertexUpload(gl) {
  let supportsViews;
  return (target, dstByteOffset, array, start, count) => {
    const view = start === 0 && count === array.length ? array : array.subarray(start, start + count);
    if (view.byteOffset === 0 && view.byteLength === view.buffer.byteLength) {
      gl.bufferSubData(target, dstByteOffset, view);
      return;
    }
    supportsViews ??= preservesViewBounds(gl);
    gl.bufferSubData(target, dstByteOffset, supportsViews ? view : view.slice());
  };
}
