// Flat-shaded palette shaders for gibs (instanced, faction tinted) and merged static props
// (per-vertex prop index + state: INTACT/RUINED swap costs zero draw calls).
export const FLAT_FRAG = /* glsl */ `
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
#ifdef TINT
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

/** Instanced gib: instanceMatrix + aFaction (float). Sleeping slots are parked at scale 0. */
export const GIB_VERT = /* glsl */ `
precision highp float;
attribute float aFaction;
varying vec3 vWorld;
varying vec2 vUv;
varying float vFaction;
varying float vDepth;
void main() {
  vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  vUv = uv;
  vFaction = aFaction;
  vDepth = length(world.xyz - cameraPosition);
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

/** Merged props: aProp = (propIndex, stateWhenVisible). uState[propIndex] picks INTACT(0)/RUINED(1). */
export const PROP_VERT = /* glsl */ `
precision highp float;
uniform float uState[128];
attribute vec2 aProp;
varying vec3 vWorld;
varying vec2 vUv;
varying float vFaction;
varying float vDepth;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  vUv = uv;
  vFaction = 0.0;
  vDepth = length(world.xyz - cameraPosition);
  bool hidden = abs(uState[int(aProp.x + 0.5)] - aProp.y) > 0.5;
  if (hidden) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  } else {
    gl_Position = projectionMatrix * viewMatrix * world;
  }
}
`;

/** Plain instanced prop (flags, trees, cannons): instanceMatrix, no state. */
export const INST_VERT = /* glsl */ `
precision highp float;
varying vec3 vWorld;
varying vec2 vUv;
varying float vFaction;
varying float vDepth;
void main() {
  vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  vUv = uv;
  vFaction = 0.0;
  vDepth = length(world.xyz - cameraPosition);
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;
