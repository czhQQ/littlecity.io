import { COLOR } from './surface';

/** The live town while the driver's detailed ink and surface programs link. Uses exactly the same
 * vertices, slots, depth, material IDs and ink targets as the finished drawing. */
export const openingSurface = /* glsl */ `
precision highp float;
in vec3 vN, vVN, vW, vCol;
in float vEdge;
flat in float vPat, vCut;
flat in vec2 vId;
flat in vec4 vParams;
uniform vec3 uLight, uSand, uSea, uShallow, uSeaDeep, uSeaKeep, uFoam, uInk, uSnowCol, uLamp;
uniform vec3 uCamRight;
uniform vec3 uFrost, uIce, uGrassRef, uSpringGreen, uAutumnGrass, uLeafA, uLeafB, uBlossomA;
uniform vec4 uWet, uTrees, uSeason, uSnow, uMap;
uniform sampler2D tShade;
uniform float uTime, uSlab, uSeaY, uGlow, uGround, uOpeningMovers, uOpeningCap;
#if defined(PERSP) && !defined(REVZ)
in float vLin;
flat in float vTie;
uniform vec2 uClip;
uniform float uZStep;
#endif
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oId;
${COLOR}
float hash21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float stroke(float v){float fw=max(0.01,fwidth(v));return (1.0-smoothstep(0.0,fw*1.15,abs(fract(v+0.5)-0.5)))*(1.0-smoothstep(0.17,0.55,fw));}
void main(){
#if defined(PERSP) && !defined(REVZ)
  gl_FragDepth = clamp((vLin-uClip.x)/(uClip.y-uClip.x)-vTie*uZStep*0.5,0.0,1.0);
#endif
  if (uOpeningMovers > 0.5 && vCut > 0.5) {
    vec2 q = abs(vW.xz-vec2(24.0))-vec2(24.0-uSlab);
    if (length(max(q,0.0))+min(max(q.x,q.y),0.0)>uSlab || vW.y<uSeaY-0.015) discard;
  }
  if (uOpeningCap > 0.5 && vCut < 1.5) discard;
  vec3 n = normalize(vN);
  float d = dot(n,uLight);
  float light = d>0.75?1.0:(d>0.35?0.90:(d>-0.10?0.79:(d>-0.42?0.71:0.66)));
  vec3 base = vCol;
  float seed=hash21(vId*255.0+0.71), glow=0.0;
  if (vPat==1.0 && n.y>0.9) {
    base*=mix(vec3(1),uSpringGreen/max(uGrassRef,vec3(0.01)),uSeason.x*0.4);
    base*=mix(vec3(1),uAutumnGrass/max(uGrassRef,vec3(0.01)),uSeason.z*0.65);
    base=mix(uSand,base,smoothstep(0.44,0.56,vEdge));
    base=mix(base,uFrost,uWet.w*0.4);
  }
  if (vEdge>200.5 && vEdge<204.0 && abs(vEdge-202.0)>0.4) {
    if (uTrees.y>0.0 && hash21(floor(vW.xy*16.0)+floor(vW.z*11.0))<smoothstep(seed*0.38,seed*0.38+0.6,uTrees.y)) discard;
    base=mix(base,mix(uLeafA,uLeafB,seed),smoothstep(seed*0.45,seed*0.45+0.45,uTrees.x));
    base=mix(base,uBlossomA,uTrees.z*step(0.48,seed)*0.6);
  }
  bool water = (vPat==11.0 || vPat==40.0) && n.y>0.9;
  if (water) {
    float river=vPat==40.0?smoothstep(0.25,0.8,toSrgb(vCol).r):0.0;
    base=mix(mix(uSea,uShallow,0.55*(1.0-smoothstep(0.10,1.6,vEdge))),uSeaDeep,river*0.7)*uSeaKeep;
    base=mix(base,uFoam,(1.0-smoothstep(0.035,0.13,vEdge))*0.65);
    vec2 right=normalize(uCamRight.xz);
    vec2 wp=vec2(dot(vW.xz,right)*0.59,dot(vW.xz,vec2(-right.y,right.x))*1.08);
    vec2 cell=floor(wp), local=fract(wp)-0.5;
    local-=(vec2(hash21(cell+0.19),hash21(cell+3.7))-0.5)*0.62;
    local.y+=sin(uTime*0.5+cell.x)*0.025;
    float wave=(1.0-smoothstep(0.015,0.015+max(0.012,fwidth(wp.y)),abs(local.y)))
      *(1.0-smoothstep(0.075,0.15,abs(local.x)))*step(0.73,hash21(cell+1.2));
    base=mix(base,uFoam,wave*0.32);
    base=mix(base,uIce,uSnow.w*(1.0-smoothstep(0.1,1.3,vEdge)));
    light=1.0;
  } else {
    float ink=0.0;
    if (vPat==2.0 || vPat==15.0) ink=stroke(vW.y*11.0)*0.23;
    if (vPat==4.0 || vPat==13.0) ink=stroke(vW.y*6.0)*0.18;
    if (vPat==6.0 || vPat==26.0) ink=stroke((vPat==6.0?vW.z:vW.x)*4.5)*0.16;
    base*=1.0-ink;
    base*=1.0-texture(tShade,(vW.xz-uMap.xy)*uMap.z).r*uGround*max(n.y,0.0)*0.15;
    base=mix(base,uSnowCol,uSnow.x*smoothstep(0.28,0.85,n.y));
    if (vPat==7.0 || vPat==25.0) {
      float at=hash21(vId*255.0+0.37)*0.75-vParams.z;
      glow=vPat==25.0?uGlow*vParams.x:smoothstep(at,at+0.12,uGlow)*step(0.001,uGlow)*vParams.x*(vParams.w>0.0?step(vParams.w,vW.y):1.0);
      base=mix(base,uLamp,glow);
    }
  }
  vec3 col=mix(base*light*mix(vec3(1),vec3(0.93,0.92,1.06),(1.0-light)*3.0),base,glow);
  oColor=vec4(toSrgb(uOpeningCap>0.5?mix(base*0.32,uInk,0.35):col),glow);
  oId=vec4(normalize(vVN).xy*0.5+0.5,vId);
}
`;

/** Find outlines in the same normal and ID texture, then apply the town's current daylight grade. */
export const openingComposite = /* glsl */ `
precision highp float;
in vec2 vUv;
uniform sampler2D tColor, tId;
uniform vec2 uOut;
uniform vec3 uInk, uTint, uShadeTint, uLift, uFogCol, uLightView;
uniform float uSat, uPR, uFog, uPaperAmt;
out vec4 oColor;
float edge(vec4 a,vec4 b) {
  return max(step(0.0019,max(abs(a.z-b.z),abs(a.w-b.w))),smoothstep(0.22,0.66,length(a.xy-b.xy))*0.6);
}
void main(){
  vec2 px=vec2(max(0.65,uPR*0.5))/uOut;
  vec4 sid=texture(tId,vUv), src=texture(tColor,vUv);
  float line=max(edge(sid,texture(tId,vUv+vec2(px.x,0))),edge(sid,texture(tId,vUv+vec2(0,px.y))));
  vec2 xy=sid.xy*2.0-1.0;
  float bg=1.0-step(0.0019,sid.z+sid.w);
  float facing=mix(dot(vec3(xy,sqrt(max(0.0,1.0-dot(xy,xy)))),uLightView),1.0,bg);
  vec3 g=src.rgb*mix(uShadeTint,uTint,smoothstep(-0.15,0.35,facing));
  g=mix(vec3(dot(g,vec3(0.299,0.587,0.114))),g,uSat)+uLift;
  g=mix(mix(g,src.rgb,src.a),uInk,line*0.65);
  g=mix(g,uFogCol,uFog*mix(0.43,0.35,bg)*(1.0-0.7*src.a));
  float paper=fract(52.9829189*fract(dot(floor(gl_FragCoord.xy/uPR),vec2(0.06711056,0.00583715))))-0.5;
  oColor=vec4(g+paper*0.026*uPaperAmt,1.0);
}
`;
