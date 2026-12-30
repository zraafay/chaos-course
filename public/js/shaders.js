// Custom GLSL shaders for CHAOS COURSE.
// - Sky dome: gradient sky, sun glow and drifting procedural clouds.
// - Surface shader: injected into MeshStandardMaterial for world-space grain,
//   glossy ice and a soft fresnel rim light.
// - Shield bubble: fresnel + moving bands.
import * as THREE from '/vendor/three.module.min.js';

const NOISE_GLSL = `
float ccHash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float ccNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = ccHash(i);
  float b = ccHash(i + vec2(1.0, 0.0));
  float c = ccHash(i + vec2(0.0, 1.0));
  float d = ccHash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float ccFbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * ccNoise(p);
    p = p * 2.03 + 17.1;
    a *= 0.5;
  }
  return v;
}
`;

// ---------------------------------------------------------------- sky dome
const SKY_VERT = `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const SKY_FRAG = `
uniform vec3 uTop;
uniform vec3 uHorizon;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uTime;
uniform float uClouds;
varying vec3 vDir;
${NOISE_GLSL}
void main() {
  vec3 d = normalize(vDir);
  float up = clamp(d.y, 0.0, 1.0);
  vec3 col = mix(uHorizon, uTop, pow(up, 0.55));
  // below the horizon: fall back to the horizon color, a bit darker
  col = mix(col, uHorizon * 0.82, smoothstep(0.0, -0.22, d.y));
  // sun glow and small bright disc
  float sd = max(dot(d, uSunDir), 0.0);
  col += uSunColor * (pow(sd, 380.0) * 1.6 + pow(sd, 26.0) * 0.28 + pow(sd, 4.0) * 0.07);
  // clouds on a flat sky plane that drift slowly
  if (uClouds > 0.5 && d.y > 0.015) {
    vec2 uv = d.xz / (d.y + 0.28) * 1.1 + vec2(uTime * 0.008, 0.0);
    float n = ccFbm(uv * 1.7);
    float n2 = ccFbm(uv * 3.3 + 9.0);
    float c = smoothstep(0.5, 0.82, n * 0.72 + n2 * 0.28);
    float fade = smoothstep(0.015, 0.24, d.y);
    vec3 cloud = vec3(1.0, 0.98, 0.95) * (0.88 + 0.22 * sd);
    col = mix(col, cloud, c * fade * 0.7);
  }
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export function createSky() {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTop: { value: new THREE.Color('#3a7bd5') },
      uHorizon: { value: new THREE.Color('#c9ecff') },
      uSunDir: { value: new THREE.Vector3(0.42, 0.78, 0.28).normalize() },
      uSunColor: { value: new THREE.Color('#fff3d0') },
      uTime: { value: 0 },
      uClouds: { value: 1 },
    },
    vertexShader: SKY_VERT,
    fragmentShader: SKY_FRAG,
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    fog: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(260, 32, 20), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1000;
  return mesh;
}

export function setSkyTheme(sky, topHex, horizonHex) {
  if (!sky) return;
  sky.material.uniforms.uTop.value.set(topHex);
  sky.material.uniforms.uHorizon.value.set(horizonHex);
}

// ------------------------------------------- surface shader for standard mats
// The injected GLSL is the same for every material; differences come from
// uniforms only, so one compiled program is shared by all of them.
export function applySurfaceShader(mat, opts = {}) {
  const detail = opts.detail == null ? 0.24 : opts.detail;
  const rim = opts.rim == null ? 0.05 : opts.rim;
  const ice = !!opts.ice;
  const timeU = { value: 0 };
  const detailU = { value: detail };
  const rimU = { value: rim };
  const iceU = { value: ice ? 1 : 0 };
  const rimColorU = { value: new THREE.Color(opts.rimColor == null ? 0xffffff : opts.rimColor) };
  mat.userData.shader = null;
  mat.userData.timeUniform = timeU;
  mat.userData.rimUniform = rimColorU;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uCCTime = timeU;
    shader.uniforms.uCCDetail = detailU;
    shader.uniforms.uCCRim = rimU;
    shader.uniforms.uCCIce = iceU;
    shader.uniforms.uCCRimColor = rimColorU;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCCWorld;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCCWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vCCWorld;
uniform float uCCTime;
uniform float uCCDetail;
uniform float uCCRim;
uniform float uCCIce;
uniform vec3 uCCRimColor;
${NOISE_GLSL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
float ccN = ccFbm(vCCWorld.xz * 0.55 + vCCWorld.y * 0.35);
float ccN2 = ccFbm(vCCWorld.xz * 2.6 + 11.0);
diffuseColor.rgb *= 1.0 - uCCDetail * 0.5 + uCCDetail * (ccN * 0.8 + ccN2 * 0.55);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.80, 0.94, 1.0), uCCIce * 0.35);
diffuseColor.rgb += uCCIce * 0.10 * smoothstep(0.75, 1.0, ccN2) * (0.5 + 0.5 * sin(vCCWorld.x * 4.0 + vCCWorld.z * 3.0 + uCCTime * 2.0));`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor * (0.82 + 0.34 * ccN), 0.08 + 0.10 * ccN2, uCCIce);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
{
  vec3 ccV = normalize(vViewPosition);
  float ccRim = pow(1.0 - clamp(dot(normalize(normal), ccV), 0.0, 1.0), 3.5);
  totalEmissiveRadiance += uCCRimColor * ccRim * (uCCRim + uCCIce * 0.35);
}`);
    mat.userData.shader = shader;
  };
  mat.customProgramCacheKey = () => 'cc-surface-v1';
  return mat;
}

// ---------------------------------------------------------------- shield
export function makeShieldMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 } },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
    vertexShader: `
      varying vec3 vN;
      varying vec3 vV;
      varying vec2 vUv;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal);
        vV = normalize(-mv.xyz);
        vUv = uv;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      varying vec3 vN;
      varying vec3 vV;
      varying vec2 vUv;
      void main() {
        float f = pow(1.0 - clamp(dot(normalize(vN), normalize(vV)), 0.0, 1.0), 2.2);
        float band = 0.5 + 0.5 * sin(vUv.y * 12.0 - uTime * 3.0 + f * 4.0);
        vec3 col = mix(vec3(0.25, 0.62, 1.0), vec3(0.70, 0.96, 1.0), f);
        float a = 0.07 + f * 0.55 + band * 0.06;
        gl_FragColor = vec4(col * (0.75 + 0.55 * f), a);
      }
    `,
  });
}
