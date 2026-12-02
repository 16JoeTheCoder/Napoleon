// First-person viewmodel + heightfield terrain shaders.
// Both are flat-shaded via dFdx/dFdy (no normal attribute, no normal export) and both
// author colour directly — `THREE.ColorManagement` is disabled project-wide.

/** Viewmodel: attached to the camera, drawn last with depthTest off so it never clips
 *  into the battlefield. Lit brighter than the world so iron sights stay readable. */
export const VM_VERT = /* glsl */ `
precision highp float;
varying vec3 vWorld;
varying vec3 vView;
varying vec2 vUv;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  vUv = uv;
  vec4 mv = viewMatrix * world;
  vView = -mv.xyz;
  gl_Position = projectionMatrix * mv;
}
`;

export const VM_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D uPalette;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSky;
uniform vec3 uGround;
varying vec3 vWorld;
varying vec3 vView;
varying vec2 vUv;
void main() {
  vec3 n = normalize(cross(dFdx(vWorld), dFdy(vWorld))) * (gl_FrontFacing ? 1.0 : -1.0);
  vec3 col = texture2D(uPalette, vUv).rgb;
  float diff = max(dot(n, uSunDir), 0.0);
  vec3 amb = mix(uGround, uSky, n.y * 0.5 + 0.5);
  vec3 v = normalize(vView);
  float rim = pow(1.0 - max(dot(n, v), 0.0), 2.0) * 0.18;
  // first-person boost: the hands are always in shade-free key light
  vec3 lit = col * (amb * 0.85 + uSunColor * (diff * 0.75 + 0.35)) + rim;
  gl_FragColor = vec4(lit, 1.0);
}
`;

/** Terrain: one merged 121x121 heightfield grid, colour blended by height + slope. */
export const TERRAIN_VERT = /* glsl */ `
precision highp float;
varying vec3 vWorld;
varying float vDepth;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  vDepth = length(world.xyz - cameraPosition);
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

export const TERRAIN_FRAG = /* glsl */ `
precision highp float;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSky;
uniform vec3 uGround;
uniform vec3 uFogColor;
uniform float uFogNear;
uniform float uFogFar;
varying vec3 vWorld;
varying float vDepth;

vec3 groundPalette(float h, float slope) {
  // permanent red-stained mud in the churned low ground, ochre on the rises, rock on slopes
  vec3 mud = vec3(0.30, 0.22, 0.16);
  vec3 grass = vec3(0.33, 0.36, 0.19);
  vec3 ochre = vec3(0.52, 0.44, 0.27);
  vec3 rock = vec3(0.38, 0.36, 0.34);
  vec3 c = mix(mud, grass, smoothstep(-1.0, 2.5, h));
  c = mix(c, ochre, smoothstep(3.0, 9.0, h));
  c = mix(c, rock, smoothstep(0.45, 0.95, slope));
  return c;
}

void main() {
  vec3 dx = dFdx(vWorld);
  vec3 dz = dFdy(vWorld);
  vec3 n = normalize(cross(dx, dz)) * (gl_FrontFacing ? 1.0 : -1.0);
  float slope = 1.0 - abs(n.y);
  vec3 col = groundPalette(vWorld.y, slope);
  float diff = max(dot(n, uSunDir), 0.0);
  vec3 amb = mix(uGround, uSky, n.y * 0.5 + 0.5);
  vec3 lit = col * (amb * 0.8 + uSunColor * diff * 0.8);
  float fd = clamp((vDepth - uFogNear) / max(uFogFar - uFogNear, 1.0), 0.0, 1.0);
  lit = mix(lit, uFogColor, fd * fd * (3.0 - 2.0 * fd));
  gl_FragColor = vec4(lit, 1.0);
}
`;
