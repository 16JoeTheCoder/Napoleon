// Rigid 7/8-bone RGBA32F instanced shader (soldiers, corpses, riderless horses).
//  - Exporter-immune packing: uv1.x = boneId + stumpId * 16 (+0.25 shako flag)
//  - texel 2b = [px,py,pz,1], texel 2b+1 = [qx,qy,qz,qw]; shortest-path nlerp
//  - limbMask dismemberment via clip-space discard (never NaN); stump caps use exact inverse visibility
//  - flat normals from dFdx/dFdy
export const BONE_VERT = /* glsl */ `
precision highp float;
precision highp int;
precision highp sampler2D;

uniform sampler2D uBones;
uniform float uClipStart[8];
uniform float uClipFrames[8];
uniform float uClipLoop[8];
uniform vec3 uPivots[8];

attribute vec2 aBone;
attribute vec4 aData; // animId, phase, limbMask, factionId (-1 => hidden)

varying vec3 vWorld;
varying vec2 vUv;
varying float vFaction;
varying float vDepth;

void main() {
  uint code = uint(aBone.x + 0.5);
  uint boneId = code & 15u;
  uint stumpId = code >> 4u;
  float shakoF = aBone.x - floor(aBone.x + 0.5);
  uint mask = uint(aData.z + 0.5);
  bool hidden = aData.w < -0.5;
#ifdef SOLDIER
  if ((mask & (1u << boneId)) == 0u) hidden = true;
  if (stumpId > 0u && (mask & (1u << stumpId)) != 0u) hidden = true;
  if (shakoF > 0.1 && (mask & 128u) != 0u) hidden = true;
#endif

  int clip = int(aData.x + 0.5);
  float start = uClipStart[clip];
  float frames = uClipFrames[clip];
  bool looping = uClipLoop[clip] > 0.5;
  float ph = aData.y;
  float f = looping ? fract(ph) * frames : clamp(ph, 0.0, 1.0) * (frames - 1.0);
  float f0 = floor(f);
  float t = f - f0;
  float f1 = looping ? mod(f0 + 1.0, frames) : min(f0 + 1.0, frames - 1.0);
  int b2 = int(boneId) * 2;
  int r0 = int(start + f0);
  int r1 = int(start + f1);
  vec4 p0 = texelFetch(uBones, ivec2(b2, r0), 0);
  vec4 q0 = texelFetch(uBones, ivec2(b2 + 1, r0), 0);
  vec4 p1 = texelFetch(uBones, ivec2(b2, r1), 0);
  vec4 q1 = texelFetch(uBones, ivec2(b2 + 1, r1), 0);
  if (dot(q0, q1) < 0.0) q1 = -q1;
  vec4 q = normalize(mix(q0, q1, t));
  vec3 bonePos = mix(p0.xyz, p1.xyz, t);
  vec3 v = position - uPivots[int(boneId)];
  v = v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v) + bonePos;

  vec4 world = modelMatrix * instanceMatrix * vec4(v, 1.0);
  vWorld = world.xyz;
  vUv = uv;
  vFaction = aData.w;
  vDepth = length(world.xyz - cameraPosition);
  if (hidden) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  } else {
    gl_Position = projectionMatrix * viewMatrix * world;
  }
}
`;

export const BONE_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D uPalette;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSky;
uniform vec3 uGround;
uniform vec3 uFogColor;
uniform float uFogNear;
uniform float uFogFar;
uniform vec3 uCoat[3];
uniform vec3 uTrousers[3];
uniform vec3 uFacings[3];
uniform vec3 uPlume[3];
uniform vec3 uCollar[3];
varying vec3 vWorld;
varying vec2 vUv;
varying float vFaction;
varying float vDepth;

void main() {
  vec3 n = normalize(cross(dFdx(vWorld), dFdy(vWorld))) * (gl_FrontFacing ? 1.0 : -1.0);
  vec3 col = texture2D(uPalette, vUv).rgb;
#ifdef SOLDIER
  int cell = int(floor(vUv.x * 16.0)) + 16 * int(floor(vUv.y * 16.0));
  int fi = int(clamp(vFaction + 0.5, 0.0, 2.0));
  if (cell == 0) col = uCoat[fi];
  else if (cell == 1) col = uTrousers[fi];
  else if (cell == 3) col = uPlume[fi];
  else if (cell == 4) col = uFacings[fi];
  else if (cell == 16) col = uCollar[fi];
#endif
  float diff = max(dot(n, uSunDir), 0.0);
  vec3 amb = mix(uGround, uSky, n.y * 0.5 + 0.5);
  vec3 lit = col * (amb * 0.75 + uSunColor * diff * 0.85);
  float fd = clamp((vDepth - uFogNear) / max(uFogFar - uFogNear, 1.0), 0.0, 1.0);
  lit = mix(lit, uFogColor, fd * fd * (3.0 - 2.0 * fd));
  gl_FragColor = vec4(lit, 1.0);
}
`;
