import * as THREE from 'three';

export type ColorDepthFormat = 'float' | 'bytes';

function target(w: number, h: number, format: ColorDepthFormat): THREE.WebGLRenderTarget {
  return new THREE.WebGLRenderTarget(w, h, {
    format: format === 'float' ? THREE.RedFormat : THREE.RGBAFormat,
    type: format === 'float' ? THREE.FloatType : THREE.UnsignedByteType,
    minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false,
    depthBuffer: false, stencilBuffer: false, colorSpace: THREE.NoColorSpace,
  });
}

// Blend overlapping values in both orders and sample the result through an ordinary byte target.
// The floats are too close for a half-float attachment. Merely advertising an extension is insufficient.
export function colorDepthFormat(renderer: THREE.WebGLRenderer): ColorDepthFormat {
  if (!renderer.extensions.has('EXT_color_buffer_float') || !renderer.extensions.has('EXT_float_blend')) return 'bytes';
  const previous = renderer.getRenderTarget();
  const previousColor = renderer.getClearColor(new THREE.Color()), previousAlpha = renderer.getClearAlpha();
  const source = target(2, 1, 'float'), check = target(2, 1, 'bytes');
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1,-1,0,3,-1,0,-1,3,0],3));
  const vertexShader = 'in vec3 position; void main(){gl_Position=vec4(position,1.0);}';
  const write = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader,
    fragmentShader: `precision highp float; uniform bool reverse; out vec4 o;
      void main(){o=vec4((gl_FragCoord.x<1.0)==reverse ? 0.437513 : 0.437535,0.,0.,1.);}`,
    uniforms: { reverse: { value: false } }, blending: THREE.CustomBlending,
    blendEquation: THREE.MinEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    depthTest: false, depthWrite: false });
  const read = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader,
    fragmentShader: `precision highp float; uniform highp sampler2D result; out vec4 o;
      void main(){float z=texelFetch(result,ivec2(gl_FragCoord.xy),0).r;
      o=abs(z-0.437513)<0.000001?vec4(0.,1.,0.,1.):vec4(1.,0.,0.,1.);}`,
    uniforms: { result: { value: source.texture } }, depthTest: false, depthWrite: false });
  const mesh = new THREE.Mesh(geometry, write);
  mesh.frustumCulled = false;
  const scene = new THREE.Scene().add(mesh), camera = new THREE.Camera();
  try {
    renderer.setRenderTarget(source);
    renderer.setClearColor(0xffffff, 1);
    renderer.clear(true, false, false);
    renderer.render(scene, camera);
    write.uniforms.reverse!.value = true;
    write.uniformsNeedUpdate = true;
    renderer.render(scene, camera);
    mesh.material = read;
    renderer.setRenderTarget(check);
    renderer.render(scene, camera);
    const pixels = new Uint8Array(8);
    renderer.readRenderTargetPixels(check, 0, 0, 2, 1, pixels);
    return pixels[0] === 0 && pixels[1] === 255 && pixels[4] === 0 && pixels[5] === 255 ? 'float' : 'bytes';
  } catch { return 'bytes'; } finally {
    renderer.setRenderTarget(previous);
    renderer.setClearColor(previousColor, previousAlpha);
    write.dispose(); read.dispose(); geometry.dispose(); source.dispose(); check.dispose();
  }
}

/** Both colour passes test this immutable nearest-fragment image. A byte-only host finds its
 * three bytes in order, throwing out fragments that lost the preceding byte(s) before the next MIN. */
export function createColorDepth(w: number, h: number, format: ColorDepthFormat) {
  const front = target(w, h, format);
  const middle = format === 'bytes' ? target(w, h, format) : null;
  return {
    front, passes: middle ? [front, middle, front] : [front],
    setSize(width: number, height: number) { front.setSize(width, height); middle?.setSize(width, height); },
    dispose() { front.dispose(); middle?.dispose(); },
  };
}

export function testColorDepth(fragment: string, format: ColorDepthFormat): string {
  const key = `uint key=uint(round(clamp(z,0.,1.)*16777215.));
    uvec3 bytes=uvec3(key>>16u,(key>>8u)&255u,key&255u);`;
  const reject = format === 'float' ? `
    if (uDepthPass < 0 && abs(z-texelFetch(uDepthImage,ivec2(gl_FragCoord.xy),0).r)>0.00000003) discard;` : `
    ${key}
    if(uDepthPass!=0){
      uvec3 best=uvec3(round(texelFetch(uDepthImage,ivec2(gl_FragCoord.xy),0).rgb*255.));
      if(bytes.r!=best.r || (uDepthPass!=1 && bytes.g!=best.g) || (uDepthPass<0 && bytes.b!=best.b)) discard;
    }`;
  // Each collection pass runs the same coverage code as the colour pass, including clipping
  // at the shore, bare leaves, and the camera-proximity dissolve. uTownIds skips colour shading.
  return fragment.replace('void main() { shadeTown(); townPixel = uTownIds ? oId : oColor; }', `
uniform int uDepthPass;
uniform highp sampler2D uDepthImage;
void main(){
#ifdef PERSP
  float z=clamp((vLin-uClip.x)/(uClip.y-uClip.x)-vTie*uZStep*0.5,0.,1.);
#else
  float z=gl_FragCoord.z;
#endif
  ${reject}
  shadeTown();
  if(uDepthPass>=0) townPixel=${format === 'float' ? 'vec4(z,0.,0.,1.)' : 'vec4(vec3(bytes)/255.,1.)'};
  else townPixel=uTownIds ? oId : oColor;
}`);
}

/** The pen, ghost, light beams and precipitation read the same 24-bit depth as the colour pass. */
export function readColorDepth(fragment: string, format: ColorDepthFormat | null): string {
  if (format === 'float') return fragment.replace('uniform sampler2D tDepth;', 'uniform highp sampler2D tDepth;');
  if (format !== 'bytes') return fragment;
  return fragment.split('texture(tDepth,').join('depthSample(tDepth,').split('texelFetch(tDepth,').join('depthFetch(tDepth,')
    .replace('uniform sampler2D tDepth;',`uniform highp sampler2D tDepth;
      vec4 decodeSceneDepth(vec4 bytes){return vec4(dot(round(bytes.rgb*255.),vec3(65536.,256.,1.))/16777215.);}
      vec4 depthSample(highp sampler2D image,vec2 uv){return decodeSceneDepth(texture(image,uv));}
      vec4 depthFetch(highp sampler2D image,ivec2 at,int level){return decodeSceneDepth(texelFetch(image,at,level));}`);
}

// Each RGBA8 channel covers one quarter of the roof-height range. The channels are
// monotone, so blending MIN still selects the highest roof in one top-down draw.
export function readGroundHeight(shader: string, format: ColorDepthFormat | null): string {
  if (format !== 'bytes') return shader;
  return shader.replace(/(texture(?:Lod)?\(tHeight,[^;\n]+?\))\.x/g, 'dot($1, vec4(0.25))');
}
