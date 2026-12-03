export type TownDepth = 'hardware' | 'compatibility';
export type DepthPreference = 'auto' | TownDepth;
export const depthPreferenceKey = 'littlecity.tap.depthMode.v1';
export const depthLabels = { auto:'自动选择', hardware:'标准绘制', compatibility:'兼容绘制' } as const;

type Device = { brand?: string; model?: string };

/** The retail name and Google Play model numbers of the handset on which the player reproduced the defect. */
function reportedHandset(device?: Device): boolean {
  const model = typeof device?.model === 'string' ? device.model.toLowerCase().replace(/[\s_-]+/g, '') : '';
  return /^(xiaomi|小米)15$/.test(model) || /^(?:xiaomi|小米)?24129pn74[cgi]$/.test(model) ||
    ((model === '15' || model === 'dada') && /^(xiaomi|小米)$/i.test(String(device?.brand || '').trim()));
}

/** Run on the newly opened screen context, before Three initializes its GL state cache. */
export function chooseTownDepth(gl: WebGL2RenderingContext, device?: Device, preference: DepthPreference = 'auto'): TownDepth {
  if (preference !== 'auto') return preference;
  if (reportedHandset(device)) return 'compatibility';
  try { return testOcclusion(gl) ? 'hardware' : 'compatibility'; }
  catch { return 'compatibility'; }
}

function testOcclusion(gl: WebGL2RenderingContext): boolean {
  // A complete framebuffer and a nonzero DEPTH_BITS do not demonstrate working occlusion.
  // Recreate both town attachment types and check that a late far face loses to an early near face.
  const fb = gl.createFramebuffer(), rb = gl.createRenderbuffer();
  const color = gl.createTexture(), depth = gl.createTexture();
  const vs = gl.createShader(gl.VERTEX_SHADER), fs = gl.createShader(gl.FRAGMENT_SHADER), prog = gl.createProgram();
  try {
    if (!fb || !rb || !color || !depth || !vs || !fs || !prog) return false;
    gl.shaderSource(vs, `#version 300 es
uniform float z;
void main(){
  vec2 p = vec2((gl_VertexID == 1) ? 3.0 : -1.0, (gl_VertexID == 2) ? 3.0 : -1.0);
  gl_Position = vec4(p,z,1.0);
}`);
    gl.shaderSource(fs, `#version 300 es
precision highp float;
uniform vec4 paint;
out vec4 pixel;
void main(){ pixel = paint; }`);
    for (const shader of [vs, fs]) { gl.compileShader(shader); gl.attachShader(prog,shader); }
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog,gl.LINK_STATUS)) return false;
    gl.useProgram(prog);
    const z = gl.getUniformLocation(prog,'z'), paint = gl.getUniformLocation(prog,'paint');
    const width = 4, height = 2;
    gl.bindFramebuffer(gl.FRAMEBUFFER,fb);
    gl.bindTexture(gl.TEXTURE_2D,color);
    gl.texStorage2D(gl.TEXTURE_2D,1,gl.RGBA8,width,height);
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,color,0);
    gl.bindRenderbuffer(gl.RENDERBUFFER,rb);
    gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_COMPONENT24,width,height);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,rb);
    gl.bindTexture(gl.TEXTURE_2D,depth);
    gl.texStorage2D(gl.TEXTURE_2D,1,gl.DEPTH_COMPONENT24,width,height);
    gl.viewport(0,0,width,height);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    const pixels = new Uint8Array(width*height*4);
    for (const textureDepth of [false,true]) {
      if (textureDepth) gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.TEXTURE_2D,depth,0);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) return false;
      gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(0,0,width/2,height);
      gl.uniform1f(z,0.02); gl.uniform4f(paint,1,0,Number(textureDepth),1);
      gl.drawArrays(gl.TRIANGLES,0,3);
      gl.disable(gl.SCISSOR_TEST);
      gl.uniform1f(z,0.0205); gl.uniform4f(paint,0,1,0,1);
      gl.drawArrays(gl.TRIANGLES,0,3);
      pixels.fill(0);
      gl.readPixels(0,0,width,height,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
      for (let i=0; i<width*height; i++) {
        const near = i%width < width/2;
        if (pixels[4*i] !== (near ? 255 : 0) || pixels[4*i+1] !== (near ? 0 : 255) ||
            pixels[4*i+2] !== (near && textureDepth ? 255 : 0) || pixels[4*i+3] !== 255) return false;
      }
    }
    return true;
  }
  finally {
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    gl.viewport(0,0,gl.drawingBufferWidth,gl.drawingBufferHeight);
    gl.scissor(0,0,gl.drawingBufferWidth,gl.drawingBufferHeight);
    gl.useProgram(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    gl.bindRenderbuffer(gl.RENDERBUFFER,null);
    gl.bindTexture(gl.TEXTURE_2D,null);
    gl.deleteProgram(prog); gl.deleteShader(vs); gl.deleteShader(fs);
    gl.deleteFramebuffer(fb); gl.deleteRenderbuffer(rb); gl.deleteTexture(color); gl.deleteTexture(depth);
  }
}
