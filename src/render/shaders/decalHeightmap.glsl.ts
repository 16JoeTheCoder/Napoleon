// Shrink-wrapped 3x3 RG8 heightmap-snapped blood/crater decal shader + 150-quad powder smoke shader.
// Heightmap sampling uses manual 4-tap texelFetch bilinear interpolation matching CPU Heightfield.heightFromRG8().
export const DECAL_VERT = /* glsl */ `
precision highp float;
precision highp int;
precision highp sampler2D;

uniform sampler2D uHeightTex;
uniform float uTerrainSize;
uniform float uTerrainHalf;
uniform float uGridN;
uniform float uHMin;
uniform float uHMax;

attribute vec4 aDecal; // x = worldX, y = worldZ, z = radius, w = packed(yawRad in 0..2pi + kind*8)

varying vec2 vLocal;
varying float vKind;
varying float vDepth;

float decodeRG8(vec2 rg) {
  float hi = floor(rg.r * 255.0 + 0.5);
  float lo = floor(rg.g * 255.0 + 0.5);
  return uHMin + ((hi * 256.0 + lo) / 65535.0) * (uHMax - uHMin);
}

float sampleHeight(float wx, float wz) {
  float cell = uTerrainSize / (uGridN - 1.0);
  float maxG = uGridN - 1.0001;
  float gx = clamp((wx + uTerrainHalf) / cell, 0.0, maxG);
  float gz = clamp((wz + uTerrainHalf) / cell, 0.0, maxG);
  int ix = int(floor(gx));
  int iz = int(floor(gz));
  float fx = gx - float(ix);
  float fz = gz - float(iz);
  float h00 = decodeRG8(texelFetch(uHeightTex, ivec2(ix, iz), 0).rg);
  float h10 = decodeRG8(texelFetch(uHeightTex, ivec2(ix + 1, iz), 0).rg);
  float h01 = decodeRG8(texelFetch(uHeightTex, ivec2(ix, iz + 1), 0).rg);
  float h11 = decodeRG8(texelFetch(uHeightTex, ivec2(ix + 1, iz + 1), 0).rg);
  return h00 * (1.0 - fx) * (1.0 - fz) + h10 * fx * (1.0 - fz) + h01 * (1.0 - fx) * fz + h11 * fx * fz;
}

void main() {
  float r = aDecal.z;
  if (r <= 0.001) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    vLocal = vec2(0.0);
    vKind = 0.0;
    vDepth = 0.0;
    return;
  }
  float kind = floor(aDecal.w / 8.0);
  float yaw = aDecal.w - kind * 8.0;
  float c = cos(yaw);
  float s = sin(yaw);
  // position.xz spans [-0.5, +0.5] across the 3x3 subdivided quad
  vec2 lx = position.xz * (r * 2.0);
  vec2 rot = vec2(lx.x * c - lx.y * s, lx.x * s + lx.y * c);
  float wx = aDecal.x + rot.x;
  float wz = aDecal.y + rot.y;
  float wy = sampleHeight(wx, wz) + 0.025;

  vLocal = position.xz * 2.0; // -1..+1
  vKind = kind;
  vec4 world = vec4(wx, wy, wz, 1.0);
  vDepth = length(world.xyz - cameraPosition);
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

export const DECAL_FRAG = /* glsl */ `
precision highp float;
uniform vec3 uFogColor;
uniform float uFogNear;
uniform float uFogFar;
uniform float uReduced;

varying vec2 vLocal;
varying float vKind;
varying float vDepth;

void main() {
  float d = length(vLocal);
  // ragged organic edge so puddles and scorch craters feel low-poly natural
  float ang = atan(vLocal.y, vLocal.x);
  float edge = 0.78 + 0.14 * sin(ang * 5.0 + vKind * 2.1) + 0.08 * cos(ang * 3.0);
  if (d > edge) discard;

  float k = vKind;
  // Brutality: Reduced swaps blood decals (0) to dark mud/powder (2) with zero reallocation
  if (uReduced > 0.5 && k < 0.5) k = 2.0;

  vec3 col;
  float alpha;
  if (k < 0.5) {
    // blood stain: deep arterial crimson core fading to dark rust
    col = mix(vec3(0.42, 0.04, 0.05), vec3(0.22, 0.03, 0.04), smoothstep(0.25, edge, d));
    alpha = 0.88 * (1.0 - smoothstep(edge - 0.14, edge, d));
  } else if (k < 1.5) {
    // cannon crater / scorch ring
    col = mix(vec3(0.08, 0.07, 0.06), vec3(0.24, 0.18, 0.13), smoothstep(0.35, edge, d));
    alpha = 0.85 * (1.0 - smoothstep(edge - 0.18, edge, d));
  } else {
    // mud / powder stain
    col = vec3(0.24, 0.19, 0.14);
    alpha = 0.65 * (1.0 - smoothstep(edge - 0.18, edge, d));
  }

  float fd = clamp((vDepth - uFogNear) / max(uFogFar - uFogNear, 1.0), 0.0, 1.0);
  col = mix(col, uFogColor, fd * fd * (3.0 - 2.0 * fd));
  gl_FragColor = vec4(col, alpha);
}
`;

export const SMOKE_VERT = /* glsl */ `
precision highp float;
attribute vec4 aSmoke; // x, y, z, radius
attribute vec2 aSmokeMeta; // x = alpha (0..1), y = rot

varying vec2 vUv;
varying float vAlpha;
varying float vDepth;

void main() {
  float r = aSmoke.w;
  if (r <= 0.001 || aSmokeMeta.x <= 0.002) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    vUv = vec2(0.5);
    vAlpha = 0.0;
    vDepth = 0.0;
    return;
  }
  vec3 center = aSmoke.xyz;
  vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  float c = cos(aSmokeMeta.y);
  float s = sin(aSmokeMeta.y);
  vec2 p = vec2(position.x * c - position.y * s, position.x * s + position.y * c) * r;
  vec3 worldPos = center + camRight * p.x + camUp * p.y;
  float dist = length(worldPos - cameraPosition);
  // <2m fades into smooth screen haze so puffs never clip harshly on the near plane
  float nearFade = smoothstep(0.6, 2.2, dist);
  vUv = uv;
  vAlpha = aSmokeMeta.x * nearFade;
  vDepth = dist;
  gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
}
`;

export const SMOKE_FRAG = /* glsl */ `
precision highp float;
uniform vec3 uFogColor;
uniform float uFogNear;
uniform float uFogFar;

varying vec2 vUv;
varying float vAlpha;
varying float vDepth;

void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r2 = dot(p, p);
  if (r2 > 1.0) discard;
  float soft = (1.0 - r2) * (1.0 - r2);
  float alpha = soft * vAlpha * 0.42;
  if (alpha < 0.01) discard;
  vec3 col = mix(vec3(0.74, 0.74, 0.71), uFogColor, 0.35);
  float fd = clamp((vDepth - uFogNear) / max(uFogFar - uFogNear, 1.0), 0.0, 1.0);
  col = mix(col, uFogColor, fd * 0.6);
  gl_FragColor = vec4(col, alpha);
}
`;
