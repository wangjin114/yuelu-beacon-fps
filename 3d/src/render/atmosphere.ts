import * as THREE from "three";
import type { StageConfig, Vec3 } from "../types.ts";

// ============================================================================
// Ported & adapted from Hollow Wake orpheus-air.js & orpheus-induction.js:
// 1. 64^3 Procedural Data3DTexture octave-spline curl field (zero external assets)
// 2. GPU suspended atmospheric motes physically displaced by player velocity wake & blasts
// 3. GPU instanced screen-space stretched sparks with analytic parabolic floor rebound
// 4. Stage electrical arc faults (jagged ionized ribbon + coronal glare + dynamic PointLight)
// 5. 3-strand branching view-facing plasma induction arc ribbons (pulse / scatter / orbs)
// ============================================================================

function createSeededRng(seedInit: number): () => number {
  let seed = seedInit >>> 0;
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function buildFlowField3D(random: () => number): THREE.Data3DTexture {
  const n = 64;
  const voxels = n * n * n;
  const packed = new Uint8Array(voxels * 4);
  const sum = new Float32Array(voxels);
  const spline = new Float32Array(n);

  for (let channel = 0; channel < 3; channel++) {
    sum.fill(0);
    let amp = 1;
    for (let m = 4; m <= n; m *= 2) {
      const lut = Float32Array.from({ length: m * m * m }, () => random() * 2 - 1);
      const mask = m - 1;
      const m2 = m * m;
      const scale = m / n;
      for (let x = 0; x < n; x++) {
        const f = (x * scale) % 1;
        spline[x] = f * f * (3 - 2 * f);
      }
      for (let z = 0, index = 0; z < n; z++) {
        const iz = (z * scale) | 0;
        const za = iz * m2;
        const zb = ((iz + 1) & mask) * m2;
        const fz = spline[z];
        for (let y = 0; y < n; y++) {
          const iy = (y * scale) | 0;
          const ya = iy * m;
          const yb = ((iy + 1) & mask) * m;
          const fy = spline[y];
          const A = za + ya;
          const B = za + yb;
          const C = zb + ya;
          const D = zb + yb;
          for (let x = 0; x < n; x++, index++) {
            const j = (x * scale) | 0;
            const k = (j + 1) & mask;
            const fx = spline[x];
            const v0 = lut[A + j] + (lut[A + k] - lut[A + j]) * fx;
            const v1 = lut[B + j] + (lut[B + k] - lut[B + j]) * fx;
            const v2 = lut[C + j] + (lut[C + k] - lut[C + j]) * fx;
            const v3 = lut[D + j] + (lut[D + k] - lut[D + j]) * fx;
            sum[index] += ((v0 + (v1 - v0) * fy) * (1 - fz) + (v2 + (v3 - v2) * fy) * fz) * amp;
          }
        }
      }
      amp *= channel === 0 ? 0.68 : 0.55;
    }
    for (let i = 0; i < voxels; i++) {
      packed[i * 4 + channel] = Math.min(255, Math.max(0, 127.5 + sum[i] * 91));
      if (channel === 0) {
        packed[i * 4 + 3] = Math.min(
          255,
          Math.max(0, 128 + (sum[i] - sum[(i & ~4032) | ((i + 128) & 4032)]) * 140)
        );
      }
    }
  }

  const tex = new THREE.Data3DTexture(packed, n, n, n);
  tex.wrapS = tex.wrapT = tex.wrapR = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

function makeInstancedQuadGeometry(instanceCount: number): THREE.InstancedBufferGeometry {
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute(
    "position",
    new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)
  );
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  geo.instanceCount = instanceCount;
  return geo;
}

interface ArcFaultSite {
  x: number;
  y: number;
  z: number;
  nextTime: number;
  repeatRemaining: number;
  minInterval: number;
  maxInterval: number;
}

interface ActivePlasmaBolt {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  light: THREE.PointLight;
  life: number;
  maxLife: number;
}

export interface StageAtmospherePalette {
  coolTint: THREE.Vector3;
  warmTint: THREE.Vector3;
  windBias: THREE.Vector3;
  opacity: number;
  arcFrequencyScale: number;
}

export function getStageAtmospherePalette(theme: StageConfig["theme"]): StageAtmospherePalette {
  switch (theme) {
    case "factory":
      return {
        coolTint: new THREE.Vector3(0.72, 0.88, 0.96),
        warmTint: new THREE.Vector3(1.0, 0.78, 0.52),
        windBias: new THREE.Vector3(0.12, 0.08, 0.04),
        opacity: 0.92,
        arcFrequencyScale: 1.0
      };
    case "ridge":
      return {
        coolTint: new THREE.Vector3(0.78, 0.93, 1.0),
        warmTint: new THREE.Vector3(0.70, 0.98, 0.92),
        windBias: new THREE.Vector3(-0.45, 0.06, 0.62),
        opacity: 0.78,
        arcFrequencyScale: 0.55
      };
    case "river":
      return {
        coolTint: new THREE.Vector3(0.76, 0.90, 1.0),
        warmTint: new THREE.Vector3(1.0, 0.75, 0.50),
        windBias: new THREE.Vector3(-0.25, 0.05, 0.78),
        opacity: 0.84,
        arcFrequencyScale: 0.68
      };
    case "mountain":
    default:
      return {
        coolTint: new THREE.Vector3(0.82, 0.89, 0.98),
        warmTint: new THREE.Vector3(1.0, 0.84, 0.56),
        windBias: new THREE.Vector3(0.22, 0.05, -0.18),
        opacity: 0.72,
        arcFrequencyScale: 0.28
      };
  }
}

export interface AtmosphereUpdateParams {
  timeSec: number;
  dt: number;
  camera: THREE.PerspectiveCamera;
  playerPos: Vec3;
  playerSpeed: number;
  moteScale: number;
  enableArcFaults: boolean;
  onArcStrike?: (pos: Vec3) => void;
}

const MAX_MOTES = 2800;
const SPARK_CAP = 512;
const ARC_SEGMENTS = 36;
const PLASMA_POOL_SIZE = 8;

export class TacticalAtmosphereSystem {
  public readonly root = new THREE.Group();

  private readonly supported3D: boolean;
  private readonly rng = createSeededRng(0xe67ab3);
  private readonly flowTex: THREE.Data3DTexture | null;

  // Shared uniforms
  private readonly uClock = { value: 0 };
  private readonly uScreenH = { value: 720 };
  private readonly uAnchorX = { value: 0 };
  private readonly uWearer = { value: new THREE.Vector4(0, 1.2, 0, 0) };
  private readonly uDraft = { value: new THREE.Vector4(0, 0, 0, 0) };
  private readonly uImpulse = { value: new THREE.Vector4(0, 0, 0, 0) };
  private readonly uBlastOrigin = { value: new THREE.Vector4(0, 0, 0, 0) };
  private readonly uDischarge = { value: new THREE.Vector4(0, 0, 0, 0) };
  private readonly uCoolTint = { value: new THREE.Vector3(0.82, 0.89, 0.98) };
  private readonly uWarmTint = { value: new THREE.Vector3(1.0, 0.84, 0.56) };
  private readonly uWindBias = { value: new THREE.Vector3(0.2, 0.05, -0.15) };
  private readonly uMoteOpacity = { value: 0.75 };

  // Dust motes
  private readonly dustGeo = new THREE.BufferGeometry();
  private dustPoints: THREE.Points | null = null;

  // GPU parabolic bouncing sparks
  private readonly sparkGeo: THREE.InstancedBufferGeometry;
  private readonly sparkOrigins: THREE.InstancedBufferAttribute;
  private readonly sparkVelocities: THREE.InstancedBufferAttribute;
  private readonly sparkColors: THREE.InstancedBufferAttribute;
  private readonly sparkMesh: THREE.Mesh;
  private sparkCursor = 0;

  // Electrical arc fault channel & bloom
  private readonly arcGeo: THREE.InstancedBufferGeometry;
  private readonly arcEndsA: THREE.InstancedBufferAttribute;
  private readonly arcEndsB: THREE.InstancedBufferAttribute;
  private readonly arcCableMesh: THREE.Mesh;
  private readonly arcGlareMesh: THREE.Mesh;
  private readonly arcFaultLight: THREE.PointLight;
  private arcSites: ArcFaultSite[] = [];
  private activeTheme: StageConfig["theme"] = "mountain";

  // 3-Strand Branching Plasma Induction Arc Pool (orpheus-induction.js)
  private readonly plasmaGeo: THREE.BufferGeometry;
  private readonly plasmaPool: ActivePlasmaBolt[] = [];
  private plasmaCursor = 0;

  private blastPulse = 0;
  private readonly tmpColor = new THREE.Color();

  constructor(renderer: THREE.WebGLRenderer) {
    this.root.name = "TacticalAtmosphere";
    this.supported3D = Boolean(renderer.capabilities?.isWebGL2);
    this.flowTex = this.supported3D ? buildFlowField3D(this.rng) : null;

    // 1. Suspended 3D curl-advected motes inside a wrapping 72m x 9m x 28m volume around player
    const positions = new Float32Array(MAX_MOTES * 3);
    const grains = new Float32Array(MAX_MOTES * 4);
    for (let i = 0; i < MAX_MOTES; i++) {
      positions[i * 3] = (this.rng() - 0.5) * 72;
      positions[i * 3 + 1] = 0.12 + this.rng() * 8.4;
      positions[i * 3 + 2] = (this.rng() - 0.5) * 28;
      grains[i * 4] = this.rng();
      grains[i * 4 + 1] = this.rng();
      grains[i * 4 + 2] = this.rng();
      grains[i * 4 + 3] = this.rng();
    }
    this.dustGeo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    this.dustGeo.setAttribute("grain", new THREE.BufferAttribute(grains, 4));

    if (this.supported3D && this.flowTex) {
      const dustMat = new THREE.ShaderMaterial({
        uniforms: {
          clock: this.uClock,
          screenH: this.uScreenH,
          anchorX: this.uAnchorX,
          field3D: { value: this.flowTex },
          wearer: this.uWearer,
          draft: this.uDraft,
          impulse: this.uImpulse,
          blastOrigin: this.uBlastOrigin,
          discharge: this.uDischarge,
          coolTint: this.uCoolTint,
          warmTint: this.uWarmTint,
          windBias: this.uWindBias,
          moteOpacity: this.uMoteOpacity
        },
        vertexShader: /* glsl */ `
          uniform float clock, screenH, anchorX;
          uniform highp sampler3D field3D;
          uniform vec4 wearer, draft, impulse, blastOrigin, discharge;
          uniform vec3 coolTint, warmTint, windBias;
          attribute vec4 grain;
          varying vec4 vFleck;
          varying vec3 vTint;

          void main() {
            // Wrap X seamlessly within [-36, +36] around camera anchorX along the 260m corridor
            float wrappedLocalX = mod(position.x - anchorX + 36.0, 72.0) - 36.0;
            vec3 basePos = vec3(anchorX + wrappedLocalX, position.y, position.z);
            basePos += windBias * mod(clock * (0.45 + 0.35 * grain.y) + grain.w * 24.0, 12.0) * 0.18;

            float p = grain.w * 67.0 + clock * (0.27 + 0.26 * grain.y);
            vec3 q = basePos + 0.14 * vec3(2.1 * sin(p), cos(p * 1.6), sin(p * 1.37));
            vec3 curl = textureLod(field3D, basePos * 0.16 + vec3(0.016, -0.021, 0.036) * clock, 0.0).grb - 0.5;
            q += curl * 0.42;

            // Player movement wake & vortex swirl (Hollow Wake orpheus-air.js)
            vec3 back = q - wearer.xyz;
            float gap = length(back);
            float displaced = impulse.x * 0.085 * exp(-gap * 0.95);
            vec2 trail = q.xz - draft.xy;
            float spin = dot(trail, trail);
            q.xz += (draft.zw * 0.068 + vec2(trail.y, -trail.x) * displaced) * exp(-1.1 * spin - abs(back.y) * 0.7);
            q += back * displaced / max(gap, 0.02);

            // Combat blast / shield shockwave radial displacement
            if (impulse.y > 0.001) {
              vec3 fromBlast = q - blastOrigin.xyz;
              float bDist = length(fromBlast);
              float front = bDist - 7.5 * (1.0 - impulse.y);
              float push = impulse.y * 0.65 * exp(-front * front * 0.95);
              q += fromBlast * (push / max(bDist, 0.04));
            }

            vec3 eye = (modelViewMatrix * vec4(q, 1.0)).xyz;
            float d = -eye.z;
            if (d < 0.18 || d > 34.0) {
              gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
              gl_PointSize = 1.0;
              vFleck = vec4(0.0);
              vTint = vec3(0.0);
              return;
            }

            float radius = 0.00055 + 0.0031 * grain.x * grain.x;
            float size = screenH * projectionMatrix[1][1] * radius / max(0.25, d);
            float halo = 1.0 - smoothstep(0.2, 2.1, d);
            float px = max(1.6, size + halo * (0.004 + 0.009 * grain.z) * screenH);
            float flicker = 0.38 + 0.62 * pow(abs(cos(p * 1.71 + 6.0 * grain.z)), 8.0);
            float fade = smoothstep(0.22, 0.85, d) * (1.0 - smoothstep(18.0, 33.0, d));

            vec3 arcBoost = vec3(0.32, 0.65, 0.95) * (discharge.w / (0.35 + dot(discharge.xyz - q, discharge.xyz - q)));
            gl_Position = projectionMatrix * vec4(eye, 1.0);
            gl_PointSize = min(38.0, px);
            vFleck = vec4(fade * flicker * min(1.0, (size + 0.62) / px), halo, grain.z, p);
            vTint = mix(coolTint, warmTint, grain.z * grain.z) + arcBoost;
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float moteOpacity;
          varying vec4 vFleck;
          varying vec3 vTint;
          void main() {
            vec2 p = gl_PointCoord * 2.0 - 1.0;
            float d = dot(p, p);
            if (d > 1.0) discard;
            vec2 r = vec2(cos(vFleck.w), sin(vFleck.w));
            float dr = dot(p, r);
            float core = exp(-d * 3.2) * (0.5 + 0.51 * exp(-11.0 * dr * dr));
            float co = 1.0 - smoothstep(0.67, 1.0, d);
            float a = mix(core, co * (0.11 + 0.11 * d), vFleck.y);
            gl_FragColor = vec4(vTint, a * vFleck.x * moteOpacity);
          }
        `,
        transparent: true,
        depthWrite: false,
        depthTest: true,
        blending: THREE.AdditiveBlending
      });
      this.dustPoints = new THREE.Points(this.dustGeo, dustMat);
      this.dustPoints.frustumCulled = false;
      this.dustPoints.renderOrder = 5;
      this.dustPoints.onBeforeRender = rendererRef => {
        const rt = rendererRef.getRenderTarget();
        this.uScreenH.value = rt ? rt.height : rendererRef.domElement.height;
      };
      this.root.add(this.dustPoints);
    }

    // 2. GPU Analytic Parabolic-Bouncing Sparks (Hollow Wake orpheus-air.js)
    this.sparkGeo = makeInstancedQuadGeometry(SPARK_CAP);
    this.sparkOrigins = new THREE.InstancedBufferAttribute(new Float32Array(SPARK_CAP * 4), 4);
    this.sparkVelocities = new THREE.InstancedBufferAttribute(new Float32Array(SPARK_CAP * 4), 4);
    this.sparkColors = new THREE.InstancedBufferAttribute(new Float32Array(SPARK_CAP * 4), 4);
    this.sparkOrigins.setUsage(THREE.DynamicDrawUsage);
    this.sparkVelocities.setUsage(THREE.DynamicDrawUsage);
    this.sparkColors.setUsage(THREE.DynamicDrawUsage);
    this.sparkGeo.setAttribute("origin", this.sparkOrigins);
    this.sparkGeo.setAttribute("velocity", this.sparkVelocities);
    this.sparkGeo.setAttribute("energy", this.sparkColors);

    const sparkMat = new THREE.ShaderMaterial({
      uniforms: {
        clock: this.uClock,
        screenH: this.uScreenH
      },
      vertexShader: /* glsl */ `
        uniform float clock, screenH;
        attribute vec4 origin, velocity, energy;
        varying vec4 vPlume;
        varying vec2 vShape;
        void main() {
          float age = clock - origin.w;
          float ttl = velocity.w;
          if (age < 0.0 || age >= ttl || ttl <= 0.001) {
            gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
            return;
          }
          vec3 v = velocity.xyz;
          float floorY = energy.w;
          float heightAboveFloor = max(0.0, origin.y - floorY - 0.016);
          float impact = (v.y + sqrt(max(0.0, v.y * v.y + 19.62 * heightAboveFloor))) / 9.81;
          vec3 q = origin.xyz + age * v;
          q.y -= 4.905 * age * age;
          v.y -= 9.81 * age;
          float life = 1.0 - age / ttl;
          if (age > impact) {
            float t = age - impact;
            q.xz -= v.xz * t * 0.38;
            v.xz *= 0.62;
            float rebound = (9.81 * impact - velocity.y) * 0.28;
            q.y = floorY + 0.018 + t * (rebound - 4.905 * t);
            v.y = rebound - 9.81 * t;
            life *= 0.45;
          }
          vec3 eye = (modelViewMatrix * vec4(q, 1.0)).xyz;
          float d = -eye.z;
          if (d < 0.2 || d > 52.0 || q.y < floorY - 0.1) {
            gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
            return;
          }
          vec3 dv = mat3(modelViewMatrix) * v;
          vec2 pen = dv.xy + dv.z * eye.xy / d;
          float speed = length(pen);
          vec2 dir = speed > 0.0001 ? pen / speed : vec2(0.0, 1.0);
          float radius = 0.0034;
          float wide = max(radius, d * 0.92 / max(1.0, screenH * projectionMatrix[1][1]));
          float trail = wide + min(0.13, speed * 0.011);
          eye.xy += pen * (-0.004) + dir * (trail * position.x) + vec2(-dir.y, dir.x) * wide * position.y * 2.3;
          gl_Position = projectionMatrix * vec4(eye, 1.0);

          vec3 c = mix(
            energy.rgb * vec3(1.0, 0.24 + 0.84 * life, 0.14 + 0.88 * life * life),
            vec3(1.0),
            0.32 * life * life * life
          );
          c *= mix(1.15, 5.4, life);
          vPlume = vec4(c, min(1.0, radius / wide) * smoothstep(0.0, 0.16, life) * (1.0 - smoothstep(32.0, 52.0, d)));
          vShape = position.xy;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec4 vPlume;
        varying vec2 vShape;
        void main() {
          float cut = 1.0 - smoothstep(0.65, 1.0, abs(vShape.x));
          float a = exp(-vShape.y * vShape.y * 5.0) * cut * mix(0.1, 0.95, 0.5 + 0.5 * vShape.x);
          a += exp(-24.0 * (vShape.x - 0.57) * (vShape.x - 0.57) - 7.0 * vShape.y * vShape.y) * 0.57;
          gl_FragColor = vec4(vPlume.rgb, a * vPlume.a);
        }
      `,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending
    });
    this.sparkMesh = new THREE.Mesh(this.sparkGeo, sparkMat);
    this.sparkMesh.frustumCulled = false;
    this.sparkMesh.renderOrder = 6;
    this.root.add(this.sparkMesh);

    // 3. Electrical Arc Fault Ionized Channel + Coronal Air Glare + Reflected PointLight
    this.arcGeo = makeInstancedQuadGeometry(ARC_SEGMENTS);
    this.arcEndsA = new THREE.InstancedBufferAttribute(new Float32Array(ARC_SEGMENTS * 4), 4);
    this.arcEndsB = new THREE.InstancedBufferAttribute(new Float32Array(ARC_SEGMENTS * 4), 4);
    this.arcEndsA.setUsage(THREE.DynamicDrawUsage);
    this.arcEndsB.setUsage(THREE.DynamicDrawUsage);
    this.arcGeo.setAttribute("a", this.arcEndsA);
    this.arcGeo.setAttribute("b", this.arcEndsB);

    const cableMat = new THREE.ShaderMaterial({
      uniforms: { discharge: this.uDischarge },
      vertexShader: /* glsl */ `
        uniform vec4 discharge;
        attribute vec4 a, b;
        varying vec3 vF;
        void main() {
          vec3 p = (modelViewMatrix * vec4(a.xyz, 1.0)).xyz;
          vec3 q = (modelViewMatrix * vec4(b.xyz, 1.0)).xyz;
          vec2 v = normalize(q.xy - p.xy + vec2(0.00001));
          vec3 x = mix(p, q, position.x * 0.5 + 0.5);
          x.xy += vec2(-v.y, v.x) * position.y * a.w;
          gl_Position = projectionMatrix * vec4(x, 1.0);
          vF = vec3(position.y, b.w, discharge.w);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vF;
        void main() {
          float u = vF.x * vF.x;
          gl_FragColor = vec4(
            vec3(0.35, 0.80, 1.32) * (8.5 * exp(-u * 42.0) + 0.28 * exp(-u * 3.0)),
            vF.y * min(1.0, vF.z)
          );
        }
      `,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending
    });
    this.arcCableMesh = new THREE.Mesh(this.arcGeo, cableMat);
    this.arcCableMesh.frustumCulled = false;
    this.arcCableMesh.visible = false;
    this.arcCableMesh.renderOrder = 6;

    const glareGeo = makeInstancedQuadGeometry(1);
    const glareMat = new THREE.ShaderMaterial({
      uniforms: { discharge: this.uDischarge },
      vertexShader: /* glsl */ `
        uniform vec4 discharge;
        varying vec2 vUvW;
        void main() {
          vec4 q = modelViewMatrix * vec4(discharge.xyz, 1.0);
          q.xy += position.xy * vec2(0.55, 0.26);
          gl_Position = projectionMatrix * q;
          vUvW = position.xy;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec4 discharge;
        varying vec2 vUvW;
        void main() {
          vec2 s = vUvW * vec2(2.1, 1.0);
          float u = dot(s, s);
          float shape = 2.4 * exp(-u * 220.0) + 0.15 * exp(-u * 8.0) + 0.036 * exp(-u * 2.0)
            + 0.13 * exp(-vUvW.y * vUvW.y * 650.0 - vUvW.x * vUvW.x * 5.0);
          gl_FragColor = vec4(vec3(0.48, 0.84, 1.35) * shape, min(1.6, discharge.w));
        }
      `,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending
    });
    this.arcGlareMesh = new THREE.Mesh(glareGeo, glareMat);
    this.arcGlareMesh.frustumCulled = false;
    this.arcGlareMesh.visible = false;
    this.arcGlareMesh.renderOrder = 6;

    this.arcFaultLight = new THREE.PointLight(0x8ee2ff, 0, 12, 2);
    this.root.add(this.arcCableMesh, this.arcGlareMesh, this.arcFaultLight);

    // 4. 3-Strand Branching View-Facing Plasma Induction Filaments (orpheus-induction.js)
    const N = 72;
    const verts: number[] = [];
    const bands: number[] = [];
    const inds: number[] = [];
    for (let strand = 0; strand < 3; strand++) {
      const base = verts.length / 3;
      for (let j = 0; j <= N; j++) {
        for (const side of [-1, 1]) {
          verts.push(0, 0, 0);
          bands.push(j / N, side, strand);
        }
        const k = base + j * 2;
        if (j < N) inds.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
      }
    }
    this.plasmaGeo = new THREE.BufferGeometry();
    this.plasmaGeo.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
    this.plasmaGeo.setAttribute("band", new THREE.Float32BufferAttribute(bands, 3));
    this.plasmaGeo.setIndex(inds);

    for (let i = 0; i < PLASMA_POOL_SIZE; i++) {
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          origin: { value: new THREE.Vector3() },
          contact: { value: new THREE.Vector3() },
          coreCol: { value: new THREE.Vector3(3.1, 6.4, 7.2) },
          coronaCol: { value: new THREE.Vector3(0.05, 0.35, 0.82) },
          power: { value: 0 },
          seed: { value: i * 17.3 }
        },
        vertexShader: /* glsl */ `
          uniform vec3 origin, contact;
          uniform float power, seed;
          attribute vec3 band;
          varying vec3 vFlux;

          float field(float v) {
            float id = floor(v);
            float w = smoothstep(0.0, 1.0, fract(v));
            return mix(fract(sin(id) * 4375.1), fract(sin(id + 1.0) * 4375.1), w) - 0.5;
          }

          void main() {
            vec3 travel = contact - origin;
            float span = length(travel);
            float s = band.x;
            float relay = band.z;
            float n = seed + 32.7 * relay + power * 1.35;
            vec3 warp = vec3(field(s * 12.0 + n), field(s * 14.0 - n), field(s * 8.0 + n));
            warp += 0.42 * vec3(field(s * 41.0 + n), field(s * 71.0 + n), field(s * 68.0 - n));
            float curve = sin(3.14159265 * s) * min(0.28, 0.045 * span);
            vec3 path = origin + travel * s + warp * curve * (0.32 + 0.94 * relay);
            vec3 tangent = normalize(cross(travel, cameraPosition - path) + vec3(0.00001));
            float radius = (0.058 - 0.012 * relay) * (0.68 + 0.32 * power) * (1.0 + s * 0.45);
            gl_Position = projectionMatrix * viewMatrix * vec4(path + tangent * band.y * radius, 1.0);
            vFlux = band;
          }
        `,
        fragmentShader: /* glsl */ `
          uniform vec3 coreCol, coronaCol;
          uniform float power, seed;
          varying vec3 vFlux;
          void main() {
            float x = vFlux.x;
            float y = abs(vFlux.y);
            float branch = vFlux.z;
            float f = max(0.0, power - 0.17 * branch);
            float light = f * f * (1.0 - 0.36 * branch) * (0.84 + 0.16 * sin(x * 66.0 + seed + power * 30.0));
            float a = exp(-y * y * 64.0);
            float b = exp(-y * y * 5.4);
            vec3 col = coreCol * a + coronaCol * b;
            gl_FragColor = vec4(col * light, 1.0);
          }
        `,
        transparent: true,
        depthWrite: false,
        depthTest: true,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide
      });
      const mesh = new THREE.Mesh(this.plasmaGeo, mat);
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.renderOrder = 6;
      const light = new THREE.PointLight(0x65d4ff, 0, 6.5, 2);
      this.root.add(mesh, light);
      this.plasmaPool.push({ mesh, mat, light, life: 0, maxLife: 0.22 });
    }
  }

  public configureStage(stage: StageConfig, timeSec = 0): void {
    this.activeTheme = stage.theme;
    const pal = getStageAtmospherePalette(stage.theme);
    this.uCoolTint.value.copy(pal.coolTint);
    this.uWarmTint.value.copy(pal.warmTint);
    this.uWindBias.value.copy(pal.windBias);
    this.uMoteOpacity.value = pal.opacity;

    // Reset transient GPU buffers
    this.sparkColors.array.fill(0);
    this.sparkVelocities.array.fill(0);
    this.sparkColors.needsUpdate = true;
    this.sparkVelocities.needsUpdate = true;
    this.uDischarge.value.w = 0;
    this.arcCableMesh.visible = false;
    this.arcGlareMesh.visible = false;
    this.arcFaultLight.intensity = 0;
    for (const bolt of this.plasmaPool) {
      bolt.life = 0;
      bolt.mesh.visible = false;
      bolt.light.intensity = 0;
    }

    // Build stage-authentic electrical fault / relay sites along the X corridor
    this.arcSites = [];
    const stepX = stage.theme === "factory" ? 26 : stage.theme === "river" ? 38 : 48;
    const minWait = stage.theme === "factory" ? 2.6 : 5.2;
    const maxWait = stage.theme === "factory" ? 6.4 : 11.5;
    for (let x = 22; x < stage.endX - 18; x += stepX) {
      const side = ((x / stepX) | 0) % 2 === 0 ? -1 : 1;
      const z = side * (stage.theme === "factory" ? 6.4 : 7.2);
      const y = stage.theme === "factory" ? 3.8 + (this.rng() - 0.5) * 0.8 : 4.2;
      this.arcSites.push({
        x,
        y,
        z,
        nextTime: timeSec + 0.6 + this.rng() * 4.5,
        repeatRemaining: 0,
        minInterval: minWait,
        maxInterval: maxWait
      });
    }
  }

  public emitGpuSparks(
    origin: Vec3,
    colorHex: string,
    count = 16,
    force = 4.2,
    floorY = 0
  ): void {
    this.tmpColor.set(colorHex);
    const now = this.uClock.value;
    const total = Math.min(count, 96);
    for (let j = 0; j < total; j++) {
      const i = this.sparkCursor++ % SPARK_CAP;
      const ang = this.rng() * Math.PI * 2;
      const yDir = -0.35 + this.rng() * 1.35;
      const speed = force * (0.35 + this.rng() * 0.85);
      const side = Math.sqrt(Math.max(0.02, 1 - Math.min(0.98, yDir * yDir))) * speed;
      const hot = 0.45 + this.rng() * 0.9;
      const ttl = 0.22 + this.rng() * 0.58;
      this.sparkOrigins.setXYZW(i, origin.x, origin.y, origin.z, now + this.rng() * 0.018);
      this.sparkVelocities.setXYZW(i, Math.cos(ang) * side, yDir * speed + 1.2, Math.sin(ang) * side, ttl);
      this.sparkColors.setXYZW(
        i,
        this.tmpColor.r * hot,
        this.tmpColor.g * hot,
        this.tmpColor.b * hot,
        floorY
      );
    }
    this.sparkOrigins.needsUpdate = true;
    this.sparkVelocities.needsUpdate = true;
    this.sparkColors.needsUpdate = true;
  }

  public triggerBlastWake(origin: Vec3, strength = 1.0): void {
    this.uBlastOrigin.value.set(origin.x, origin.y, origin.z, 1);
    this.blastPulse = Math.max(this.blastPulse, Math.min(1.4, strength));
  }

  public spawnPlasmaInductionBolt(
    start: Vec3,
    end: Vec3,
    variant: "pulse" | "scatter" | "orb" = "pulse"
  ): void {
    const slot = this.plasmaPool[this.plasmaCursor++ % PLASMA_POOL_SIZE];
    const u = slot.mat.uniforms;
    (u.origin.value as THREE.Vector3).set(start.x, start.y, start.z);
    (u.contact.value as THREE.Vector3).set(end.x, end.y, end.z);
    u.seed.value = (this.uClock.value * 31.7 + this.plasmaCursor * 13.71) % 500;
    if (variant === "scatter") {
      (u.coreCol.value as THREE.Vector3).set(4.8, 3.6, 1.9);
      (u.coronaCol.value as THREE.Vector3).set(0.85, 0.34, 0.06);
      slot.light.color.setHex(0xffb469);
      slot.maxLife = 0.16;
    } else if (variant === "orb") {
      (u.coreCol.value as THREE.Vector3).set(2.8, 6.8, 5.9);
      (u.coronaCol.value as THREE.Vector3).set(0.08, 0.72, 0.58);
      slot.light.color.setHex(0x6effdf);
      slot.maxLife = 0.2;
    } else {
      (u.coreCol.value as THREE.Vector3).set(3.3, 6.73, 7.4);
      (u.coronaCol.value as THREE.Vector3).set(0.03, 0.30, 0.76);
      slot.light.color.setHex(0x65d4ff);
      slot.maxLife = 0.24;
    }
    slot.life = slot.maxLife;
    slot.mesh.visible = true;
    slot.light.position.set(end.x, end.y, end.z).lerp(new THREE.Vector3(start.x, start.y, start.z), 0.12);
    slot.light.intensity = 7.5;
  }

  private strikeArcFault(site: ArcFaultSite, now: number): void {
    let n = 0;
    const signZ = Math.sign(site.z) || 1;
    const interval = (lo: number, hi: number) => lo + (hi - lo) * this.rng();
    const jag = (
      x0: number,
      y0: number,
      z0: number,
      dx: number,
      dy: number,
      dz: number,
      width: number,
      count: number,
      power: number
    ) => {
      let rx = x0;
      let ry = y0;
      let rz = z0;
      for (let i = 1; i <= count && n < ARC_SEGMENTS; i++) {
        const u = i / count;
        const spread = 0.022 * Math.sin(Math.PI * u) * power;
        const x = x0 + dx * u + interval(-spread, spread);
        const y = y0 + dy * u + interval(-spread, spread) - 0.032 * power * Math.sin(Math.PI * u);
        const z = z0 + dz * u + interval(-spread, spread);
        this.arcEndsA.setXYZW(n, rx, ry, rz, width);
        this.arcEndsB.setXYZW(n, x, y, z, power);
        n++;
        rx = x;
        ry = y;
        rz = z;
      }
    };

    jag(site.x, site.y, site.z, 0.14, 0.19, -signZ * 0.18, 0.018, 18, 1.15);
    jag(site.x + 0.05, site.y + 0.06, site.z - 0.05 * signZ, -0.11, 0.09, signZ * 0.15, 0.009, 11, 0.65);
    jag(site.x, site.y, site.z, -0.08, -0.09, -signZ * 0.09, 0.008, 7, 0.48);
    this.arcEndsA.needsUpdate = true;
    this.arcEndsB.needsUpdate = true;

    this.uDischarge.value.set(site.x, site.y, site.z, interval(6.2, 9.8));
    this.emitGpuSparks({ x: site.x, y: site.y, z: site.z }, "#8ce6ff", 18, 3.8, 0);
    void now;
  }

  public update(params: AtmosphereUpdateParams): void {
    const { timeSec, dt, camera, playerPos, playerSpeed, moteScale, enableArcFaults, onArcStrike } = params;
    const reset = timeSec < this.uClock.value - 0.5;
    this.uClock.value = timeSec;
    this.uAnchorX.value = camera.position.x;

    if (this.dustPoints) {
      const drawCount = Math.floor(Math.max(0, Math.min(1.25, moteScale)) * (MAX_MOTES / 1.25));
      this.dustGeo.setDrawRange(0, Math.min(MAX_MOTES, drawCount));
      this.dustPoints.visible = drawCount > 0;
    }

    // Damped player draft wake (Hollow Wake orpheus-air.js)
    const dx = playerPos.x - this.uWearer.value.x;
    const dz = playerPos.z - this.uWearer.value.z;
    if (reset || dx * dx + dz * dz > 9) {
      this.uDraft.value.set(playerPos.x, playerPos.z, 0, 0);
    } else if (dt > 0) {
      const k = 1 - Math.exp(-3.4 * dt);
      this.uDraft.value.x += (playerPos.x - this.uDraft.value.x) * k;
      this.uDraft.value.y += (playerPos.z - this.uDraft.value.y) * k;
      this.uDraft.value.z += (Math.max(-8, Math.min(8, dx / dt)) - this.uDraft.value.z) * k;
      this.uDraft.value.w += (Math.max(-8, Math.min(8, dz / dt)) - this.uDraft.value.w) * k;
    }
    this.uWearer.value.set(playerPos.x, playerPos.y + 1.05, playerPos.z, 0);

    this.blastPulse = Math.max(0, this.blastPulse - dt * 2.1);
    this.uImpulse.value.set(playerSpeed, this.blastPulse, 0, 0);

    // Decay electrical arc fault discharge & trigger nearby corridor sites
    this.uDischarge.value.w *= Math.exp(-dt * 34);
    if (enableArcFaults && this.activeTheme !== "mountain") {
      for (const site of this.arcSites) {
        if (timeSec < site.nextTime) continue;
        if (site.repeatRemaining <= 0) {
          site.repeatRemaining = 2 + Math.floor(this.rng() * 3);
        }
        const distToCam = Math.abs(site.x - camera.position.x);
        if (distToCam < 38) {
          this.strikeArcFault(site, timeSec);
          onArcStrike?.({ x: site.x, y: site.y, z: site.z });
        }
        site.repeatRemaining--;
        const nextWait =
          site.repeatRemaining > 0
            ? 0.08 + this.rng() * 0.14
            : site.minInterval + this.rng() * (site.maxInterval - site.minInterval);
        site.nextTime = timeSec + nextWait;
      }
    }

    const glareVis = this.uDischarge.value.w > 0.035;
    this.arcGlareMesh.visible = glareVis;
    this.arcCableMesh.visible = this.uDischarge.value.w > 0.32;
    this.arcFaultLight.position.set(
      this.uDischarge.value.x,
      this.uDischarge.value.y - 0.1,
      this.uDischarge.value.z * 0.92
    );
    this.arcFaultLight.intensity = glareVis ? this.uDischarge.value.w * 1.15 : 0;

    // Update 3-strand plasma induction bolts
    for (const bolt of this.plasmaPool) {
      if (bolt.life <= 0) continue;
      bolt.life = Math.max(0, bolt.life - dt);
      const norm = bolt.life / Math.max(0.01, bolt.maxLife);
      bolt.mat.uniforms.power.value = norm;
      bolt.mesh.visible = norm > 0.02;
      bolt.light.intensity = 8.5 * norm * norm * norm;
    }
  }

  public dispose(): void {
    this.flowTex?.dispose();
    this.dustGeo.dispose();
    if (this.dustPoints) (this.dustPoints.material as THREE.Material).dispose();
    this.sparkGeo.dispose();
    (this.sparkMesh.material as THREE.Material).dispose();
    this.arcGeo.dispose();
    (this.arcCableMesh.material as THREE.Material).dispose();
    this.arcGlareMesh.geometry.dispose();
    (this.arcGlareMesh.material as THREE.Material).dispose();
    this.plasmaGeo.dispose();
    for (const bolt of this.plasmaPool) bolt.mat.dispose();
  }
}
