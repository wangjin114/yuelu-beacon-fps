import * as THREE from "three";
import type { StageConfig, Vec3 } from "../types.ts";

export type QualityTier = 0 | 1 | 2 | 3;

export interface QualityPresetSpec {
  tier: QualityTier;
  label: string;
  renderScale: number;
  maxDpr: number;
  ssaoSamples: number;
  bloomPasses: number;
  moteScale: number;
  enableArcFaults: boolean;
}

export const QUALITY_PRESETS: readonly QualityPresetSpec[] = [
  {
    tier: 0,
    label: "省电",
    renderScale: 0.78,
    maxDpr: 1.0,
    ssaoSamples: 0,
    bloomPasses: 0,
    moteScale: 0.35,
    enableArcFaults: false
  },
  {
    tier: 1,
    label: "均衡",
    renderScale: 0.92,
    maxDpr: 1.35,
    ssaoSamples: 8,
    bloomPasses: 2,
    moteScale: 0.65,
    enableArcFaults: true
  },
  {
    tier: 2,
    label: "高画质",
    renderScale: 1.0,
    maxDpr: 1.65,
    ssaoSamples: 14,
    bloomPasses: 3,
    moteScale: 1.0,
    enableArcFaults: true
  },
  {
    tier: 3,
    label: "极致",
    renderScale: 1.0,
    maxDpr: 2.0,
    ssaoSamples: 16,
    bloomPasses: 3,
    moteScale: 1.25,
    enableArcFaults: true
  }
];

export const GFX_STORAGE_KEY = "yuelu.fps.gfx";

export interface SavedGraphicsSettings {
  quality: QualityTier;
  exposure: number;
}

export function loadGraphicsSettings(storage?: Pick<Storage, "getItem"> | null): SavedGraphicsSettings {
  const store = storage === undefined ? (typeof localStorage !== "undefined" ? localStorage : null) : storage;
  if (!store) return { quality: 2, exposure: 1.0 };
  try {
    const raw = store.getItem(GFX_STORAGE_KEY);
    if (!raw) return { quality: 2, exposure: 1.0 };
    const parsed = JSON.parse(raw) as Partial<SavedGraphicsSettings>;
    const q = parsed.quality;
    const quality: QualityTier = q === 0 || q === 1 || q === 2 || q === 3 ? q : 2;
    const exp = typeof parsed.exposure === "number" && Number.isFinite(parsed.exposure)
      ? Math.max(0.7, Math.min(1.4, parsed.exposure))
      : 1.0;
    return { quality, exposure: exp };
  } catch {
    return { quality: 2, exposure: 1.0 };
  }
}

export function saveGraphicsSettings(
  settings: SavedGraphicsSettings,
  storage?: Pick<Storage, "setItem"> | null
): void {
  const store = storage === undefined ? (typeof localStorage !== "undefined" ? localStorage : null) : storage;
  if (!store) return;
  try {
    store.setItem(GFX_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore quota errors
  }
}

export interface StageOpticsProfile {
  bloomKnee: number;
  bloomStrength: number;
  ssaoStrength: number;
  vignetteStrength: number;
}

export function getStageOpticsProfile(theme: StageConfig["theme"]): StageOpticsProfile {
  switch (theme) {
    case "factory":
      return { bloomKnee: 0.78, bloomStrength: 0.24, ssaoStrength: 0.24, vignetteStrength: 0.34 };
    case "ridge":
      return { bloomKnee: 0.96, bloomStrength: 0.18, ssaoStrength: 0.20, vignetteStrength: 0.24 };
    case "river":
      return { bloomKnee: 0.92, bloomStrength: 0.21, ssaoStrength: 0.21, vignetteStrength: 0.26 };
    case "mountain":
    default:
      return { bloomKnee: 1.05, bloomStrength: 0.17, ssaoStrength: 0.19, vignetteStrength: 0.22 };
  }
}

const FULLSCREEN_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

// Ported & adapted from Hollow Wake orpheus-film.js 13-tap Vogel golden-angle HDR bloom kernel
const BLOOM_FRAGMENT = /* glsl */ `
varying vec2 vUv;
uniform sampler2D srcTex;
uniform vec2 texel;
uniform float firstPass;
uniform float knee;

float lum(vec3 c) {
  return dot(c, vec3(0.2126, 0.7152, 0.0722));
}

void main() {
  vec3 acc = vec3(0.0);
  for (int i = 0; i < 13; i++) {
    float fi = float(i);
    float ang = fi * 2.39996323;
    vec2 offset = vec2(cos(ang), sin(ang)) * (sqrt(fi) * 0.88);
    vec3 s = max(vec3(0.0), texture2D(srcTex, vUv + texel * offset).rgb);
    if (firstPass > 0.5) {
      float l = lum(s);
      float w = smoothstep(knee * 0.48, knee * 1.65, l);
      acc += min(s, vec3(12.0)) * w + s * 0.018;
    } else {
      acc += s;
    }
  }
  gl_FragColor = vec4(acc / 13.0, 1.0);
}
`;

// Ported & adapted from Hollow Wake orpheus-optics.js + orpheus-film.js:
// Linear HDR SSAO + 3-mip Bloom + 3D Shockwave Plasma Refraction + CAS + Visor Injury/Shield FX.
// Outputs linear HDR into Three.js <tonemapping_fragment> + <colorspace_fragment> so ACES tone mapping runs ONCE.
const COMPOSITE_FRAGMENT = /* glsl */ `
varying vec2 vUv;
uniform sampler2D colorBuf;
uniform sampler2D depthBuf;
uniform sampler2D bloomA;
uniform sampler2D bloomB;
uniform sampler2D bloomC;

uniform mat4 invProj;
uniform mat4 camWorld;
uniform vec2 pixel;
uniform vec2 nearFar;
uniform vec3 eyePos;
uniform vec3 waveCenter;
uniform vec3 waveTint;
uniform float waveProgress;
uniform float waveStrength;
uniform float timeSec;
uniform float sequence;
uniform float damagePulse;
uniform float shieldRatio;
uniform float shieldField;
uniform float bloomStrength;
uniform float ssaoStrength;
uniform float vignetteStrength;
uniform int ssaoSamples;
uniform float enableBloom;

float readViewDepth(vec2 uv) {
  float z = texture2D(depthBuf, uv).r;
  float near = nearFar.x;
  float far = nearFar.y;
  return (near * far) / max(0.0001, far - z * (far - near));
}

vec3 unprojectView(vec2 uv, float viewZ) {
  vec4 p = invProj * vec4(uv * 2.0 - 1.0, 1.0, 1.0);
  return p.xyz * (viewZ / max(0.0001, -p.z));
}

float hash12(vec2 p) {
  vec3 a = fract(p.xyx * vec3(0.1031, 0.1030, 0.0973));
  a += dot(a, a.yzx + 33.33);
  return fract((a.x + a.y) * a.z);
}

float cloudNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash12(i), hash12(i + vec2(1.0, 0.0)), f.x),
    mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}

float lum(vec3 c) {
  return dot(c, vec3(0.2126, 0.7152, 0.0722));
}

void main() {
  vec2 dCenter = vUv - 0.5;
  float r2 = dot(dCenter, dCenter);
  float noise = fract(hash12(gl_FragCoord.xy) + sequence);

  float z = readViewDepth(vUv);
  vec3 viewPos = unprojectView(vUv, z);
  float dist = length(viewPos);
  vec3 worldRay = normalize(mat3(camWorld) * viewPos);

  vec2 sampleUv = vUv;
  vec3 shockGlow = vec3(0.0);

  // 1. 3D Spherical Shockwave Plasma Refraction (Hollow Wake orpheus-optics.js)
  if (waveStrength > 0.001) {
    float hitDist = min(dist, 85.0);
    vec3 ws = eyePos + worldRay * hitDist;
    float radius = 0.45 + waveProgress * 11.5;
    float sdf = length(ws - waveCenter) - radius;
    float jitter = cloudNoise(ws.xz * 3.5 + ws.yy * 1.8 - timeSec * 3.6) - 0.5;
    float a = sdf + jitter * 0.26;
    float sheet = exp(-a * a * 8.5) * waveStrength;
    float wake = exp(-abs(a) * 1.65) * waveStrength;
    vec2 bendOffset = dCenter * (0.036 * sheet + 0.016 * wake * jitter);
    sampleUv = clamp(vUv - bendOffset, vec2(0.001), vec2(0.999));
    shockGlow = waveTint * (0.34 * sheet + 0.09 * wake) * (0.95 + 0.45 * jitter);
  }

  // 2. Contrast-Adaptive Sharpening + Radial Chromatic Aberration on Hit / Blast
  vec3 base = texture2D(colorBuf, sampleUv).rgb;
  vec3 left = texture2D(colorBuf, sampleUv - vec2(pixel.x, 0.0)).rgb;
  vec3 right = texture2D(colorBuf, sampleUv + vec2(pixel.x, 0.0)).rgb;
  vec3 top = texture2D(colorBuf, sampleUv + vec2(0.0, pixel.y)).rgb;
  vec3 bottom = texture2D(colorBuf, sampleUv - vec2(0.0, pixel.y)).rgb;
  vec3 neighborAvg = 0.25 * (left + right + top + bottom);
  vec3 color = mix(base, max(vec3(0.0), base * 1.14 - neighborAvg * 0.14), 0.58);

  float caAmount = 0.0012 * r2 + 0.0055 * damagePulse + 0.0024 * waveStrength;
  if (caAmount > 0.00035) {
    vec2 ca = dCenter * caAmount;
    float rCh = texture2D(colorBuf, clamp(sampleUv + ca, vec2(0.001), vec2(0.999))).r;
    float bCh = texture2D(colorBuf, clamp(sampleUv - ca, vec2(0.001), vec2(0.999))).b;
    color = max(vec3(0.0), color + vec3(rCh - base.r, 0.0, bCh - base.b) * 0.65);
  }

  // 3. Depth-Reconstructed Screen-Space Ambient Occlusion (compact radius for crisp architectural edges)
  if (ssaoSamples > 0 && z < 68.0) {
    vec3 dx = dFdx(viewPos);
    vec3 dy = dFdy(viewPos);
    vec3 n = normalize(cross(dx, dy) + vec3(1e-8));
    float occ = 0.0;
    float ang = noise * 6.2831853;
    vec2 dir2 = vec2(cos(ang), sin(ang));
    vec2 aspect = vec2(pixel.x / max(1e-6, pixel.y), 1.0);
    float invCount = 1.0 / float(ssaoSamples);
    for (int i = 0; i < 16; i++) {
      if (i >= ssaoSamples) break;
      float f = (float(i) + noise + 0.35) * invCount;
      vec2 uvOff = sampleUv + dir2 * aspect * ((0.0038 + f * f * 0.24) / max(0.65, z));
      vec3 diff = unprojectView(uvOff, readViewDepth(uvOff)) - viewPos;
      float dLen = length(diff);
      float rangeFade = max(0.0, 1.0 - dLen * 1.15);
      occ += max(0.0, dot(diff, n) / (dLen + 0.0002) - 0.11) * rangeFade;
      dir2 = mat2(-0.7373688, 0.6754903, -0.6754903, -0.7373688) * dir2;
    }
    float distFade = 1.0 - smoothstep(42.0, 68.0, z);
    float ao = max(0.36, exp(-occ * ssaoStrength * (16.0 * invCount)));
    color *= mix(1.0, ao, distFade);
  }

  // 4. Multi-Mip HDR Bloom + Warm Halation
  if (enableBloom > 0.5) {
    vec3 b0 = texture2D(bloomA, sampleUv).rgb;
    vec3 b1 = texture2D(bloomB, sampleUv).rgb;
    vec3 b2 = texture2D(bloomC, sampleUv).rgb;
    vec3 glow = (b0 * 0.48 + b1 * 0.34 + b2 * 0.24) * bloomStrength;
    vec3 halation = max(vec3(0.0), b2 - 0.38 * b0) * vec3(0.036, 0.015, 0.008) * (bloomStrength * 4.2);
    color += glow + halation;
  }

  color += shockGlow;

  // 5. Organic Visor Edge Injury Vein & CSU Riot Shield Fringe + Subtle Lens Vignette
  color *= 1.0 - vignetteStrength * r2;
  float edgeMask = smoothstep(0.06, 0.44, r2);
  float lowHpPulse = max(0.0, 0.34 - shieldRatio) * (0.55 + 0.32 * sin(timeSec * 5.2));
  float injury = damagePulse * 0.65 + lowHpPulse;
  if (injury > 0.002) {
    vec2 m = vUv * vec2(17.0, 10.5) + vec2(0.0, 0.45 * damagePulse);
    float c1 = cloudNoise(m) * 0.55 + cloudNoise(m * 2.3) * 0.32 + cloudNoise(m * 5.1) * 0.13;
    float web = smoothstep(0.58, 0.82, edgeMask * 0.38 + c1 - 0.06);
    float spill = clamp(injury * edgeMask * (0.35 + web * 1.25), 0.0, 0.82);
    color *= 1.0 - spill * vec3(0.14, 0.84, 0.82);
    color += spill * vec3(0.24, 0.012, 0.004);
  }
  if (shieldField > 0.002) {
    color += vec3(0.03, 0.18, 0.16) * shieldField * edgeMask;
  }

  gl_FragColor = vec4(max(vec3(0.0), color), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor.rgb = clamp(gl_FragColor.rgb + (noise - 0.5) * 0.012, 0.0, 1.0);
}
`;

export interface OpticsFrameState {
  timeSec: number;
  dt: number;
  theme: StageConfig["theme"];
  damagePulse: number;
  shieldRatio: number;
  shieldActive: boolean;
}

export class TacticalOpticsPipeline {
  public quality: QualityTier;
  public exposure: number;

  private supported = true;
  private width = 1280;
  private height = 720;
  private sequence = 0;

  private rawTarget: THREE.WebGLRenderTarget | null = null;
  private bloomTargets: THREE.WebGLRenderTarget[] = [];

  private readonly quadGeo = new THREE.PlaneGeometry(2, 2);
  private readonly orthoCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  private readonly bloomScene = new THREE.Scene();
  private readonly bloomMat: THREE.ShaderMaterial;

  private readonly compositeScene = new THREE.Scene();
  private readonly compositeMat: THREE.ShaderMaterial;

  // Active 3D shockwave refraction state
  private readonly waveCenter = new THREE.Vector3();
  private readonly waveTint = new THREE.Vector3(0.32, 0.86, 1.0);
  private waveAge = 99;
  private waveDuration = 0.65;
  private wavePower = 0;

  constructor(renderer: THREE.WebGLRenderer, initial?: SavedGraphicsSettings) {
    const saved = initial ?? loadGraphicsSettings();
    this.quality = saved.quality;
    this.exposure = saved.exposure;
    this.supported = Boolean(renderer.capabilities?.isWebGL2);

    this.bloomMat = new THREE.ShaderMaterial({
      uniforms: {
        srcTex: { value: null },
        texel: { value: new THREE.Vector2(1 / 640, 1 / 360) },
        firstPass: { value: 1 },
        knee: { value: 0.95 }
      },
      vertexShader: FULLSCREEN_VERTEX,
      fragmentShader: BLOOM_FRAGMENT,
      depthTest: false,
      depthWrite: false,
      toneMapped: false
    });
    this.bloomScene.add(new THREE.Mesh(this.quadGeo, this.bloomMat));

    this.compositeMat = new THREE.ShaderMaterial({
      uniforms: {
        colorBuf: { value: null },
        depthBuf: { value: null },
        bloomA: { value: null },
        bloomB: { value: null },
        bloomC: { value: null },
        invProj: { value: new THREE.Matrix4() },
        camWorld: { value: new THREE.Matrix4() },
        pixel: { value: new THREE.Vector2(1 / 1280, 1 / 720) },
        nearFar: { value: new THREE.Vector2(0.08, 420) },
        eyePos: { value: new THREE.Vector3() },
        waveCenter: { value: this.waveCenter },
        waveTint: { value: this.waveTint },
        waveProgress: { value: 0 },
        waveStrength: { value: 0 },
        timeSec: { value: 0 },
        sequence: { value: 0 },
        damagePulse: { value: 0 },
        shieldRatio: { value: 1 },
        shieldField: { value: 0 },
        bloomStrength: { value: 0.2 },
        ssaoStrength: { value: 0.2 },
        vignetteStrength: { value: 0.24 },
        ssaoSamples: { value: 14 },
        enableBloom: { value: 1 }
      },
      vertexShader: FULLSCREEN_VERTEX,
      fragmentShader: COMPOSITE_FRAGMENT,
      depthTest: false,
      depthWrite: false,
      toneMapped: true
    });
    this.compositeScene.add(new THREE.Mesh(this.quadGeo, this.compositeMat));

    if (this.supported) {
      this.allocateTargets(1280, 720);
    }
  }

  public getPreset(): QualityPresetSpec {
    return QUALITY_PRESETS[this.quality];
  }

  public cycleQuality(renderer: THREE.WebGLRenderer): QualityPresetSpec {
    this.quality = (((this.quality + 1) % 4) as QualityTier);
    this.applySize(renderer, this.width, this.height);
    saveGraphicsSettings({ quality: this.quality, exposure: this.exposure });
    return this.getPreset();
  }

  public setExposure(exposure: number): void {
    this.exposure = Math.max(0.7, Math.min(1.4, exposure));
    saveGraphicsSettings({ quality: this.quality, exposure: this.exposure });
  }

  public triggerShockwave(origin: Vec3, colorHex = "#6eeeff", power = 1.0, duration = 0.62): void {
    this.waveCenter.set(origin.x, origin.y, origin.z);
    const col = new THREE.Color(colorHex);
    this.waveTint.set(col.r, col.g, col.b);
    this.waveAge = 0;
    this.waveDuration = Math.max(0.18, duration);
    this.wavePower = Math.max(0, Math.min(1.5, power));
  }

  public applySize(renderer: THREE.WebGLRenderer, cssWidth: number, cssHeight: number): void {
    this.width = Math.max(320, Math.floor(cssWidth));
    this.height = Math.max(180, Math.floor(cssHeight));
    const preset = this.getPreset();
    const rawDpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
    const effectiveDpr = Math.min(rawDpr, preset.maxDpr) * preset.renderScale;
    renderer.setPixelRatio(effectiveDpr);
    renderer.setSize(this.width, this.height, false);

    if (!this.supported) return;
    const fbW = Math.max(160, Math.floor(this.width * effectiveDpr));
    const fbH = Math.max(90, Math.floor(this.height * effectiveDpr));
    this.allocateTargets(fbW, fbH);
  }

  private allocateTargets(fbW: number, fbH: number): void {
    try {
      if (!this.rawTarget) {
        const depthTexture = new THREE.DepthTexture(fbW, fbH, THREE.UnsignedIntType);
        this.rawTarget = new THREE.WebGLRenderTarget(fbW, fbH, {
          type: THREE.HalfFloatType,
          depthTexture,
          depthBuffer: true,
          stencilBuffer: false
        });
      } else if (this.rawTarget.width !== fbW || this.rawTarget.height !== fbH) {
        this.rawTarget.setSize(fbW, fbH);
        if (this.rawTarget.depthTexture) {
          this.rawTarget.depthTexture.needsUpdate = true;
        }
      }

      const scales = [2, 4, 8];
      for (let i = 0; i < scales.length; i++) {
        const bw = Math.max(16, Math.ceil(fbW / scales[i]));
        const bh = Math.max(16, Math.ceil(fbH / scales[i]));
        if (!this.bloomTargets[i]) {
          this.bloomTargets[i] = new THREE.WebGLRenderTarget(bw, bh, {
            type: THREE.HalfFloatType,
            depthBuffer: false,
            stencilBuffer: false
          });
        } else {
          this.bloomTargets[i].setSize(bw, bh);
        }
      }

      this.compositeMat.uniforms.colorBuf.value = this.rawTarget.texture;
      this.compositeMat.uniforms.depthBuf.value = this.rawTarget.depthTexture;
      this.compositeMat.uniforms.bloomA.value = this.bloomTargets[0].texture;
      this.compositeMat.uniforms.bloomB.value = this.bloomTargets[1].texture;
      this.compositeMat.uniforms.bloomC.value = this.bloomTargets[2].texture;
      this.compositeMat.uniforms.pixel.value.set(1 / fbW, 1 / fbH);
    } catch {
      this.supported = false;
    }
  }

  public renderWorld(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    state: OpticsFrameState
  ): void {
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12 * this.exposure;

    if (this.waveAge < this.waveDuration) {
      this.waveAge += state.dt;
    }

    const preset = this.getPreset();
    if (!this.supported || !this.rawTarget || (this.quality === 0 && this.waveAge >= this.waveDuration && state.damagePulse <= 0.01)) {
      renderer.setRenderTarget(null);
      renderer.render(scene, camera);
      return;
    }

    const profile = getStageOpticsProfile(state.theme);

    // 1. Render linear HDR 3D world + hardware depth into rawTarget
    // Note: Three.js r170 skips toneMapping & sRGB output transform automatically when renderTarget !== null.
    renderer.setRenderTarget(this.rawTarget);
    renderer.clear(true, true, false);
    renderer.render(scene, camera);

    // 2. Multi-mip HDR Bloom pyramid (13-tap golden-angle spiral)
    const activeBloomPasses = preset.bloomPasses;
    if (activeBloomPasses > 0) {
      this.bloomMat.uniforms.knee.value = profile.bloomKnee;
      for (let i = 0; i < activeBloomPasses; i++) {
        const src = i === 0 ? this.rawTarget : this.bloomTargets[i - 1];
        const dst = this.bloomTargets[i];
        this.bloomMat.uniforms.srcTex.value = src.texture;
        this.bloomMat.uniforms.texel.value.set(1 / src.width, 1 / src.height);
        this.bloomMat.uniforms.firstPass.value = i === 0 ? 1 : 0;
        renderer.setRenderTarget(dst);
        renderer.render(this.bloomScene, this.orthoCam);
      }
      if (activeBloomPasses === 2) {
        this.compositeMat.uniforms.bloomC.value = this.bloomTargets[1].texture;
      } else {
        this.compositeMat.uniforms.bloomC.value = this.bloomTargets[2].texture;
      }
    }

    // 3. Final composite to default framebuffer (tone-mapped ONCE via <tonemapping_fragment>)
    this.sequence = (this.sequence + 0.61803398875) % 1;
    const waveT = Math.min(1, this.waveAge / Math.max(0.01, this.waveDuration));
    const waveEnv = this.waveAge < this.waveDuration ? (1 - waveT) * (1 - waveT) * this.wavePower : 0;

    camera.updateMatrixWorld();
    const u = this.compositeMat.uniforms;
    (u.invProj.value as THREE.Matrix4).copy(camera.projectionMatrixInverse);
    (u.camWorld.value as THREE.Matrix4).copy(camera.matrixWorld);
    (u.nearFar.value as THREE.Vector2).set(camera.near, camera.far);
    (u.eyePos.value as THREE.Vector3).copy(camera.position);
    u.waveProgress.value = waveT;
    u.waveStrength.value = waveEnv;
    u.timeSec.value = state.timeSec;
    u.sequence.value = this.sequence;
    u.damagePulse.value = state.damagePulse;
    u.shieldRatio.value = state.shieldRatio;
    u.shieldField.value = state.shieldActive ? 1.0 : 0.0;
    u.bloomStrength.value = profile.bloomStrength;
    u.ssaoStrength.value = profile.ssaoStrength;
    u.vignetteStrength.value = profile.vignetteStrength;
    u.ssaoSamples.value = preset.ssaoSamples;
    u.enableBloom.value = activeBloomPasses > 0 ? 1 : 0;

    renderer.setRenderTarget(null);
    renderer.render(this.compositeScene, this.orthoCam);
  }

  public dispose(): void {
    this.rawTarget?.dispose();
    this.rawTarget?.depthTexture?.dispose();
    for (const bt of this.bloomTargets) bt.dispose();
    this.quadGeo.dispose();
    this.bloomMat.dispose();
    this.compositeMat.dispose();
  }
}
