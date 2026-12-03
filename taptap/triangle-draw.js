// Largest unsigned 16-bit count and a whole number of independent triangles.
export const TAP_TRIANGLE_VERTICES = 65535;

/** Shift the bound attributes, so both drawArrays arguments fit on narrow native bridges. */
export function drawTapTriangles(first, count, draw, setVertexBase) {
  let base = 0;
  try {
    while (count > 0) {
      const vertices = Math.min(count, TAP_TRIANGLE_VERTICES);
      if (first !== base) {
        base = first;
        setVertexBase(base);
      }
      draw(0, vertices);
      first += vertices;
      count -= vertices;
    }
  } finally {
    if (base !== 0) setVertexBase(0);
  }
}
