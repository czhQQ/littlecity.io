import { expect, test } from 'vitest';
import { createTapVertexUpload } from '../taptap/vertex-upload.js';

type Bridge = 'standard' | 'backing' | 'prefix' | 'tail' | 'no readback' | 'read exception' | 'no buffer';
function host(mode: Bridge) {
  const previous = {}, storage = new Map<object, Uint8Array>();
  let binding: object | null = previous;
  const destination = new Uint8Array(24);
  let allocated = 0, deleted = 0, readbacks = 0;
  const inputs: ArrayBufferView[] = [];
  const bytes = (data: ArrayBufferView) => new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  const gl = {
    COPY_WRITE_BUFFER: 2, COPY_WRITE_BUFFER_BINDING: 2, STREAM_DRAW: 3,
    getParameter: () => binding,
    createBuffer: () => { allocated++; return mode === 'no buffer' ? null : {}; },
    deleteBuffer: (id: object) => { deleted++; storage.delete(id); },
    bindBuffer: (_target: number, id: object | null) => { binding = id; },
    bufferData: (_target: number, data: ArrayBufferView) => storage.set(binding!, bytes(data).slice()),
    bufferSubData(target: number, offset: number, data: ArrayBufferView) {
      expect(arguments.length).toBe(3);
      if (target === 1) inputs.push(data);
      const used = mode === 'backing' ? new Uint8Array(data.buffer)
        : mode === 'prefix' ? new Uint8Array(data.buffer, 0, data.byteLength)
        : mode === 'tail' ? new Uint8Array(data.buffer, data.byteOffset) : bytes(data);
      (target === 1 ? destination : storage.get(binding!)!).set(used, offset);
    },
    getBufferSubData: mode === 'no readback' ? undefined : (_target: number, offset: number, data: Uint8Array) => {
      readbacks++;
      if (mode === 'read exception') throw Error('unsupported');
      data.set(storage.get(binding!)!.subarray(offset, offset + data.length));
    },
  };
  return { gl, inputs, destination, counters: () => ({ allocated, deleted, readbacks, restored: binding === previous }) };
}

test.each<Bridge>(['standard','backing','prefix','tail','no readback','read exception','no buffer'])(
  'TapTap range writes on a %s bridge preserve source and destination bounds', mode => {
    const { gl, inputs, destination, counters } = host(mode);
    const upload = createTapVertexUpload(gl);
    const array = new Uint16Array([500, 600, 700, 800, 900, 1000]).subarray(1);
    upload(1, 8, array, 1, 2);
    upload(1, 4, array, 4, 1);
    const expected = new Uint8Array(24);
    expected.set(new Uint8Array(new Uint16Array([700,800]).buffer), 8);
    expected.set(new Uint8Array(new Uint16Array([1000]).buffer), 4);
    expect(destination).toEqual(expected);
    expect(inputs.map(input => input.buffer === array.buffer)).toEqual([mode === 'standard',mode === 'standard']);
    const probe = counters();
    expect(probe.restored).toBe(true);
    expect(probe.allocated).toBe(mode === 'no readback' ? 0 : 1);
    expect(probe.deleted).toBe(mode === 'no readback' || mode === 'no buffer' ? 0 : 1);
    expect(probe.readbacks).toBe(mode === 'no readback' || mode === 'no buffer' ? 0 : 1);
  },
);

test('whole standalone arrays need no probe or copy; a restored renderer checks its own context', () => {
  const first = host('standard'), restored = host('backing');
  const data = new Uint8Array([19, 31, 47, 61]);
  for (const gl of [first, restored]) {
    const upload = createTapVertexUpload(gl.gl);
    upload(1, 0, data, 0, data.length);
    expect(gl.counters().allocated).toBe(0);
    expect(gl.inputs[0]).toBe(data);
    upload(1, 6, data, 1, 2);
    expect(gl.counters().allocated).toBe(1);
    expect(gl.destination.slice(6, 8)).toEqual(new Uint8Array([31,47]));
  }
});
