// Loaded outside the city bundle to read engine intrinsics, not its window adapter.
// Three r187 tracks live GPU resources for renderer.dispose(). They also have
// explicit dispose events that remove them from the renderer's tracking sets.
class ResourceReference {
  constructor(target) {
    // The other user is the sparrow behaviour. An expired shape reference just
    // asks it to recheck its perch, so old town snapshots need never be retained.
    if (target.isBufferGeometry || target.isTexture || target.isRenderTarget) this.resource = target;
  }
  deref() { return this.resource; }
}
class ExplicitDisposal {
  register() {}
  unregister() { return false; }
}
exports.WeakRef = typeof WeakRef === 'function' ? WeakRef : ResourceReference;
exports.FinalizationRegistry = typeof FinalizationRegistry === 'function' ? FinalizationRegistry : ExplicitDisposal;
exports.Intl = typeof Intl === 'object' && Intl ? Intl : {};

function missingMethod(target, key, method) {
  if (typeof target[key] !== 'function') {
    Object.defineProperty(target, key, { value: method, writable: true, configurable: true });
  }
}
function flatten(input, depth, out) {
  for (let i = 0; i < input.length; i++) {
    if (!(i in input)) continue;
    const entry = input[i];
    if (depth > 0 && Array.isArray(entry)) flatten(entry, depth - 1, out);
    else out.push(entry);
  }
  return out;
}
missingMethod(Array.prototype, 'flat', function flat(depth) {
  return flatten(this, depth === undefined ? 1 : Math.trunc(Number(depth)), []);
});
missingMethod(Array.prototype, 'flatMap', function flatMap(callback, receiver) {
  return flatten(Array.prototype.map.call(this, callback, receiver), 1, []);
});
missingMethod(Array.prototype, 'at', function at(index) {
  const pos = Math.trunc(Number(index)) || 0;
  const i = pos < 0 ? this.length + pos : pos;
  return i >= 0 && i < this.length ? this[i] : undefined;
});
missingMethod(Object, 'fromEntries', function fromEntries(entries) {
  const out = {};
  for (const [key, value] of entries) {
    Object.defineProperty(out, key, { value, writable: true, enumerable: true, configurable: true });
  }
  return out;
});
