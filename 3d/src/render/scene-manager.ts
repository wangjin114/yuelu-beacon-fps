import * as THREE from "three";
import { supplyCase } from "./machinery.ts";
import type {
  EnemyInstance,
  EnergyOrb,
  GearSpawn,
  MovingDeck,
  ProjectileSpec,
  StageConfig,
  SupplySpawn,
  Vec3
} from "../types.ts";
import { HIP_FOV } from "./weapon-motion.ts";
import type { MaterialLibrary } from "./materials.ts";
import { buildStageLandmarks, type StageLandmarkHandles } from "./landmarks.ts";
import {
  createEnemyMesh,
  createOrbMesh,
  syncEnemyMesh,
  syncOrbMesh,
  type EnemyMeshHandle,
  type OrbMeshHandle
} from "./enemy-meshes.ts";
import { TacticalOpticsPipeline, type OpticsFrameState, type QualityPresetSpec } from "./optics.ts";
import { TacticalAtmosphereSystem } from "./atmosphere.ts";

interface SparkParticle {
  mesh: THREE.Mesh;
  vel: Vec3;
  life: number;
  gravity: boolean;
}

interface PickupVisual {
  id: number;
  kind: "supply" | "gear";
  mesh: THREE.Group;
  baseY: number;
}

function buildSandbagGeometry(sides: number, rings: number): THREE.BufferGeometry {
  const geometry = new THREE.SphereGeometry(1, sides, rings).rotateX(Math.PI / 2);
  const positions = geometry.getAttribute("position");
  // Flatten the broad faces and pinch the fabric at the two sewn ends.
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i);
    const y = positions.getY(i);
    const z = positions.getZ(i);
    const end = Math.abs(z) ** 6;
    positions.setXYZ(i,
      0.5 * Math.sign(x) * Math.abs(x) ** 0.56,
      0.5 * Math.sign(y) * Math.abs(y) ** 0.55 * (1 - 0.46 * end) + 0.08 * end,
      0.5 * Math.sign(z) * Math.abs(z) ** 0.8
    );
  }
  geometry.computeVertexNormals();
  return geometry;
}

export class TacticalSceneManager {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly optics: TacticalOpticsPipeline;
  public readonly atmosphere: TacticalAtmosphereSystem;
  private readonly mats: MaterialLibrary;

  private stageGroup: THREE.Group | null = null;
  private currentTheme: StageConfig["theme"] = "mountain";
  private landmarks: StageLandmarkHandles | null = null;
  private deckMeshes = new Map<string, THREE.Group>();
  private enemyHandles = new Map<number, EnemyMeshHandle>();
  private orbHandles = new Map<number, OrbMeshHandle>();
  private projectileMeshes = new Map<number, THREE.Mesh>();
  private pickupVisuals: PickupVisual[] = [];
  private sparks: SparkParticle[] = [];

  private wardenGateMesh: THREE.Object3D | null = null;
  private bossGateMesh: THREE.Object3D | null = null;
  private laserBeam: THREE.Line;
  private laserDot: THREE.Mesh;
  private muzzleLight: THREE.PointLight;
  private blastLight: THREE.PointLight;
  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private currentStageIndex = 0;

  private readonly sparkGeo = new THREE.BoxGeometry(0.08, 0.08, 0.08);
  private readonly bulletGeo = new THREE.BoxGeometry(0.85, 0.055, 0.055);
  private readonly pulseGeo = new THREE.BoxGeometry(2.6, 0.09, 0.09);
  private readonly rocketGeo = new THREE.CylinderGeometry(0.09, 0.11, 0.65, 8);
  private readonly ringGeo = new THREE.TorusGeometry(1, 0.12, 8, 36);
  private readonly towerUpperGeo = new THREE.BoxGeometry(0.45, 0.9, 27);
  private readonly towerBandGeo = new THREE.BoxGeometry(0.45, 0.42, 27);
  private readonly sharedGeometries: Set<THREE.BufferGeometry>;
  private readonly tracerMats = new Map<string, THREE.MeshBasicMaterial>();

  constructor(canvas: HTMLCanvasElement, mats: MaterialLibrary) {
    this.mats = mats;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: "high-performance"
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.info.autoReset = false;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(HIP_FOV, 16 / 9, 0.08, 420);

    this.optics = new TacticalOpticsPipeline(this.renderer);
    this.atmosphere = new TacticalAtmosphereSystem(this.renderer);
    this.scene.add(this.atmosphere.root);

    this.hemiLight = new THREE.HemisphereLight(0xbfd8ef, 0x2a2421, 0.72);
    this.scene.add(this.hemiLight);

    // Tactical weapon laser sight beam + pinpoint dot (How to Fish Attachments._laserSight)
    const laserGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(),
      new THREE.Vector3()
    ]);
    this.laserBeam = new THREE.Line(
      laserGeo,
      new THREE.LineBasicMaterial({
        color: "#4bf7c2",
        transparent: true,
        opacity: 0.34,
        depthWrite: false
      })
    );
    this.laserBeam.frustumCulled = false;
    this.laserBeam.visible = false;
    this.laserDot = new THREE.Mesh(
      new THREE.SphereGeometry(0.036, 10, 10),
      new THREE.MeshBasicMaterial({
        color: "#9dffe0",
        transparent: true,
        opacity: 0.95,
        depthWrite: false
      })
    );
    this.laserDot.visible = false;
    this.scene.add(this.laserBeam, this.laserDot);

    this.sunLight = new THREE.DirectionalLight(0xffcf99, 1.85);
    this.sunLight.position.set(-40, 65, 32);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 5;
    this.sunLight.shadow.camera.far = 220;
    const d = 55;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.muzzleLight = new THREE.PointLight(0xffcb7d, 0, 9);
    this.scene.add(this.muzzleLight);

    this.blastLight = new THREE.PointLight(0xff944d, 0, 26);
    this.scene.add(this.blastLight);

    this.rocketGeo.rotateZ(-Math.PI / 2);
    this.ringGeo.rotateX(Math.PI / 2);
    this.sharedGeometries = new Set<THREE.BufferGeometry>([
      this.sparkGeo,
      this.bulletGeo,
      this.pulseGeo,
      this.rocketGeo,
      this.ringGeo,
      this.towerUpperGeo,
      this.towerBandGeo
    ]);
  }

  private getTracerMaterial(colorHex: string, opacity = 1): THREE.MeshBasicMaterial {
    const key = `${colorHex}|${opacity}`;
    let mat = this.tracerMats.get(key);
    if (!mat) {
      mat = new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: opacity < 1,
        opacity
      });
      this.tracerMats.set(key, mat);
    }
    return mat;
  }

  private disposeSubtree(root: THREE.Object3D): void {
    const sharedMats = this.mats.sharedMaterials;
    const cachedTracers = new Set<THREE.Material>(this.tracerMats.values());
    root.traverse(node => {
      if (node instanceof THREE.InstancedMesh) node.dispose();
      const maybeMesh = node as THREE.Mesh | THREE.Line | THREE.Sprite;
      if ("geometry" in maybeMesh && maybeMesh.geometry && !this.sharedGeometries.has(maybeMesh.geometry)) {
        maybeMesh.geometry.dispose();
      }
      if ("material" in maybeMesh && maybeMesh.material) {
        const matList = Array.isArray(maybeMesh.material) ? maybeMesh.material : [maybeMesh.material];
        for (const m of matList) {
          if ((m as THREE.SpriteMaterial).userData?.disposableLabel && (m as THREE.SpriteMaterial).map) {
            (m as THREE.SpriteMaterial).map?.dispose();
          }
          if (!sharedMats.has(m) && !cachedTracers.has(m)) {
            m.dispose();
          }
        }
      }
    });
  }

  public resize(width: number, height: number): void {
    this.optics.applySize(this.renderer, width, height);
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
  }

  public beginFrame(): void {
    this.renderer.info.reset();
  }

  public cycleQuality(): QualityPresetSpec {
    return this.optics.cycleQuality(this.renderer);
  }

  public getQualityPreset(): QualityPresetSpec {
    return this.optics.getPreset();
  }

  public getRenderTelemetry(): { drawCalls: number; triangles: number; qualityLabel: string } {
    return {
      drawCalls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
      qualityLabel: this.optics.getPreset().label
    };
  }

  public triggerShockwave(origin: Vec3, colorHex = "#6eeeff", power = 1.0, duration = 0.62): void {
    this.optics.triggerShockwave(origin, colorHex, power, duration);
    this.atmosphere.triggerBlastWake(origin, power);
  }

  public spawnPlasmaBolt(
    start: Vec3,
    end: Vec3,
    variant: "pulse" | "scatter" | "orb" = "pulse"
  ): void {
    this.atmosphere.spawnPlasmaInductionBolt(start, end, variant);
  }

  public loadStage(
    stage: StageConfig,
    decks: MovingDeck[],
    enemies: EnemyInstance[],
    supplies: SupplySpawn[],
    gear: GearSpawn[]
  ): void {
    this.clearStage();
    this.currentStageIndex = stage.index;
    this.currentTheme = stage.theme;
    this.atmosphere.configureStage(stage, 0);
    const root = new THREE.Group();
    this.stageGroup = root;
    this.scene.add(root);

    // 1. Call of Duty atmospheric lighting & fog per stage
    if (stage.theme === "mountain") {
      this.scene.fog = new THREE.FogExp2("#b1907f", 0.0085);
      this.sunLight.color.set("#ffddae");
      this.sunLight.intensity = 2.1;
      this.hemiLight.color.set("#dce5f4");
      this.hemiLight.groundColor.set("#72675f");
    } else if (stage.theme === "factory") {
      this.scene.fog = new THREE.FogExp2("#243c48", 0.018);
      this.sunLight.color.set("#b1d6f2");
      this.sunLight.intensity = 1.05;
      this.hemiLight.color.set("#7284a8");
      this.hemiLight.groundColor.set("#483228");
    } else if (stage.theme === "ridge") {
      this.scene.fog = new THREE.FogExp2("#182942", 0.009);
      this.sunLight.color.set("#b8d8ff");
      this.sunLight.intensity = 1.55;
      this.hemiLight.color.set("#7ca4d4");
      this.hemiLight.groundColor.set("#192231");
    } else {
      this.scene.fog = new THREE.FogExp2("#395463", 0.0082);
      this.sunLight.color.set("#ffdca8");
      this.sunLight.intensity = 1.95;
      this.hemiLight.color.set("#9ec7d6");
      this.hemiLight.groundColor.set("#20343d");
    }

    const daylight = stage.theme === "mountain" || stage.theme === "river";
    const panorama = daylight ? this.mats.daylight : this.mats.twilight;
    this.scene.background = panorama;
    this.scene.environment = panorama;
    this.scene.environmentIntensity = stage.theme === "factory" ? 0.37 : daylight ? 0.52 : 0.62;
    this.scene.backgroundIntensity = daylight ? 0.9 : stage.theme === "factory" ? 0.1 : 0.23;
    this.scene.backgroundRotation.y = this.scene.environmentRotation.y = 0.44;

    // 2. Landmarks & Roadways
    this.landmarks = buildStageLandmarks(stage, this.mats);
    root.add(this.landmarks.group);

    // 3. Detailed Tactical Cover Props, Mezzanine Catwalks & Architectural Pillars
    const bagGeo = buildSandbagGeometry(10, 6);
    const distantBagGeo = buildSandbagGeometry(8, 4);
    const rebarLoopGeo = new THREE.TorusGeometry(0.08, 0.018, 6, 12, Math.PI);

    for (const b of stage.boxes) {
      if (b.tag === "railing" || b.tag === "deck") continue;
      const sx = b.maxX - b.minX;
      const sy = b.maxY - b.minY;
      const sz = b.maxZ - b.minZ;
      const cx = (b.minX + b.maxX) * 0.5;
      const cy = (b.minY + b.maxY) * 0.5;
      const cz = (b.minZ + b.maxZ) * 0.5;

      if (b.tag === "catwalk") {
        const cwGroup = new THREE.Group();
        const deckSlab = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), this.mats.steel);
        deckSlab.position.set(cx, cy, cz);
        deckSlab.castShadow = true;
        deckSlab.receiveShadow = true;
        cwGroup.add(deckSlab);

        // Helper to build safety handrail + kickboard + stanchions along a Z edge span [x0, x1]
        const addCatwalkRailSpan = (x0: number, x1: number, railZ: number): void => {
          const spanLen = x1 - x0;
          if (spanLen <= 0.2) return;
          const midX = (x0 + x1) * 0.5;
          const kickBoard = new THREE.Mesh(new THREE.BoxGeometry(spanLen, 0.16, 0.06), this.mats.hazard);
          kickBoard.position.set(midX, b.maxY + 0.08, railZ);
          const topRail = new THREE.Mesh(new THREE.BoxGeometry(spanLen, 0.06, 0.06), this.mats.steel);
          topRail.position.set(midX, b.maxY + 0.96, railZ);
          const midRail = new THREE.Mesh(new THREE.BoxGeometry(spanLen, 0.045, 0.045), this.mats.gunmetal);
          midRail.position.set(midX, b.maxY + 0.52, railZ);
          cwGroup.add(kickBoard, topRail, midRail);

          for (let px = x0 + 0.35; px <= x1 - 0.25; px += 3.1) {
            const stanchion = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.98, 0.06), this.mats.darkSteel);
            stanchion.position.set(px, b.maxY + 0.49, railZ);
            cwGroup.add(stanchion);
          }
          const endPost = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.98, 0.07), this.mats.darkSteel);
          endPost.position.set(x1 - 0.08, b.maxY + 0.49, railZ);
          cwGroup.add(endPost);
        };

        const outerRailZ = b.minZ < 0 ? b.minZ + 0.09 : b.maxZ - 0.09;
        const innerRailZ = b.minZ < 0 ? b.maxZ - 0.09 : b.minZ + 0.09;
        addCatwalkRailSpan(b.minX, b.maxX, outerRailZ);

        // Leave a clean docking gateway if a vertical cargo lift (axis === "y") boards here
        const dockingLift = decks.find(
          d => d.axis === "y" && d.baseX > b.minX && d.baseX < b.maxX
        );
        if (dockingLift) {
          const gateMinX = dockingLift.baseX - dockingLift.widthX * 0.5 - 0.35;
          const gateMaxX = dockingLift.baseX + dockingLift.widthX * 0.5 + 0.35;
          addCatwalkRailSpan(b.minX, gateMinX, innerRailZ);
          addCatwalkRailSpan(gateMaxX, b.maxX, innerRailZ);
          for (const gx of [gateMinX, gateMaxX]) {
            const bollard = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.04, 0.12), this.mats.hazard);
            bollard.position.set(gx, b.maxY + 0.52, innerRailZ);
            cwGroup.add(bollard);
          }
        } else {
          addCatwalkRailSpan(b.minX, b.maxX, innerRailZ);
        }

        const spanStep = Math.max(4.5, sx / 4);
        for (let lx = b.minX + 0.8; lx <= b.maxX - 0.5; lx += spanStep) {
          for (const lz of [b.minZ + 0.35, b.maxZ - 0.35]) {
            const col = new THREE.Mesh(new THREE.BoxGeometry(0.26, b.minY, 0.26), this.mats.darkSteel);
            col.position.set(lx, b.minY * 0.5, lz);
            const pad = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.16, 0.48), this.mats.concrete);
            pad.position.set(lx, 0.08, lz);
            cwGroup.add(col, pad);
          }
        }
        root.add(cwGroup);
        continue;
      }

      if (b.tag === "pillar") {
        const pGroup = new THREE.Group();
        pGroup.position.set(cx, 0, cz);
        const base = new THREE.Mesh(new THREE.BoxGeometry(sx * 1.18, 0.45, sz * 1.18), this.mats.stone);
        base.position.y = 0.225;
        const shaftMat = b.material === "steel" ? this.mats.darkSteel : this.mats.brick;
        const shaft = new THREE.Mesh(new THREE.BoxGeometry(sx * 0.92, sy - 0.75, sz * 0.92), shaftMat);
        shaft.position.y = sy * 0.5;
        shaft.castShadow = true;
        shaft.receiveShadow = true;
        const collar = new THREE.Mesh(new THREE.BoxGeometry(sx * 1.02, 0.22, sz * 1.02), this.mats.hazard);
        collar.position.y = 1.25;
        const cap = new THREE.Mesh(new THREE.BoxGeometry(sx * 1.16, 0.35, sz * 1.16), this.mats.stone);
        cap.position.y = sy - 0.17;
        pGroup.add(base, shaft, collar, cap);
        root.add(pGroup);
        continue;
      }

      if (b.material === "sandbag") {
        // Multi-course staggered rounded sandbag bunker + timber stakes
        const sbGroup = new THREE.Group();
        sbGroup.position.set(cx, b.minY, cz);
        const rows = Math.max(3, Math.round(sy / 0.26));
        const rowH = sy / rows;
        const cols = Math.max(2, Math.round(sz / 0.83));
        const pitch = sz / cols;
        const count = (rows * cols + Math.floor(rows / 2)) * 2;
        const bags = new THREE.InstancedMesh(bagGeo, this.mats.sandbag, count);
        const distantRows = new THREE.InstancedMesh(distantBagGeo, this.mats.sandbag, rows);
        const pose = new THREE.Object3D();
        const tint = new THREE.Color();
        let index = 0;
        for (let r = 0; r < rows; r++) {
          const stagger = (r % 2) * 0.5;
          pose.position.set(0, (r + 0.5) * rowH, 0);
          pose.rotation.set(0, 0, 0);
          pose.scale.set(sx, rowH * 1.06, sz * (0.98 + 0.025 * stagger));
          pose.updateMatrix();
          distantRows.setMatrixAt(r, pose.matrix);
          for (let c = 0; c < cols + (r % 2); c++) {
            const left = Math.max(0, c - stagger) * pitch;
            const right = Math.min(cols, c + 1 - stagger) * pitch;
            for (const side of [-1, 1]) {
              const seed = (r * 37 + c * 13 + side + 1) % 11;
              pose.position.set(side * sx * 0.247, (r + 0.5) * rowH, (left + right - sz) * 0.5);
              pose.rotation.set((seed - 5) * 0.006, (seed - 5) * 0.012, 0);
              pose.scale.set(sx * 0.51, rowH * 1.08, (right - left) * 1.02);
              pose.updateMatrix();
              bags.setMatrixAt(index, pose.matrix);
              tint.setRGB(0.79 + seed * 0.019, 0.78 + seed * 0.017, 0.72 + seed * 0.017);
              bags.setColorAt(index++, tint);
            }
          }
        }
        bags.castShadow = true;
        bags.receiveShadow = true;
        distantRows.castShadow = true;
        const pile = new THREE.LOD();
        pile.addLevel(bags, 0);
        pile.addLevel(distantRows, 38, 0.1);
        sbGroup.add(pile);
        for (const stakeZ of [-sz * 0.36, 0, sz * 0.36]) {
          const stake = new THREE.Mesh(new THREE.BoxGeometry(0.08, sy * 0.95, 0.08), this.mats.bark);
          stake.position.set(-sx * 0.46, sy * 0.47, stakeZ);
          sbGroup.add(stake);
        }
        root.add(sbGroup);
        continue;
      }

      if (b.material === "brick") {
        // Heritage Campus Brick & Granite Coping Low Wall + End Piers
        const brGroup = new THREE.Group();
        brGroup.position.set(cx, b.minY, cz);
        const plinth = new THREE.Mesh(new THREE.BoxGeometry(sx * 1.08, 0.2, sz * 1.02), this.mats.stone);
        plinth.position.y = 0.1;
        const wallBody = new THREE.Mesh(
          new THREE.BoxGeometry(sx * 0.9, Math.max(0.2, sy - 0.32), sz * 0.94),
          this.mats.brick
        );
        wallBody.position.y = 0.2 + (sy - 0.32) * 0.5;
        wallBody.castShadow = true;
        wallBody.receiveShadow = true;
        const coping = new THREE.Mesh(new THREE.BoxGeometry(sx * 1.1, 0.13, sz * 1.04), this.mats.stone);
        coping.position.y = sy - 0.065;

        for (const endSide of [-1, 1]) {
          const pier = new THREE.Mesh(
            new THREE.BoxGeometry(sx * 1.06, sy + 0.06, 0.42),
            this.mats.brick
          );
          pier.position.set(0, (sy + 0.06) * 0.5, endSide * (sz * 0.5 - 0.21));
          const pierCap = new THREE.Mesh(new THREE.BoxGeometry(sx * 1.16, 0.1, 0.5), this.mats.stone);
          pierCap.position.set(0, sy + 0.09, endSide * (sz * 0.5 - 0.21));
          brGroup.add(pier, pierCap);
        }
        brGroup.add(plinth, wallBody, coping);
        root.add(brGroup);
        continue;
      }

      if (b.material === "crate") {
        const cargo = supplyCase(this.mats);
        cargo.position.set(cx, b.minY, cz);
        cargo.scale.set(sx / 1.4, sy / 1.25, sz / 1.4);
        root.add(cargo);
        continue;
      }

      // Default Tactical Concrete Cover -> Sloped Jersey Barrier with Rebar Loops & Hazard Plate
      const jbGroup = new THREE.Group();
      jbGroup.position.set(cx, b.minY, cz);
      const profile = new THREE.Shape([
        [-0.50, 0], [0.50, 0], [0.50, 0.16], [0.29, 0.54], [0.29, 0.94],
        [0.25, 1], [-0.25, 1], [-0.29, 0.94], [-0.29, 0.54], [-0.50, 0.16]
      ].map(([x, y]) => new THREE.Vector2(x * sx, y * sy)));
      const body = new THREE.Mesh(new THREE.ExtrudeGeometry(profile, {
        depth: sz, bevelEnabled: false
      }).translate(0, 0, -sz / 2), this.mats.concrete);
      body.castShadow = true;
      body.receiveShadow = true;

      const hazardPlate = new THREE.Mesh(
        new THREE.BoxGeometry(0.04, 0.16, Math.min(sz * 0.7, 1.8)),
        this.mats.hazard
      );
      hazardPlate.position.set(-sx * 0.29 - 0.016, sy * 0.72, 0);

      for (const lz of [-sz * 0.28, sz * 0.28]) {
        const loop = new THREE.Mesh(rebarLoopGeo, this.mats.darkSteel);
        loop.position.set(0, sy, lz);
        loop.rotation.y = Math.PI / 2;
        jbGroup.add(loop);
      }

      jbGroup.add(body, hazardPlate);
      root.add(jbGroup);
    }

    // 4. Sloped Ramps & Jump Ramps with Side Steel Stringer Curbs
    for (const r of stage.ramps) {
      const dx = r.maxX - r.minX;
      const dy = r.endY - r.startY;
      const hypot = Math.hypot(dx, dy);
      const sz = r.maxZ - r.minZ;
      const angle = Math.atan2(dy, dx);
      const mat = r.material === "stone" ? this.mats.stone : this.mats.steel;

      const rampGroup = new THREE.Group();
      rampGroup.position.set(
        (r.minX + r.maxX) * 0.5,
        (r.startY + r.endY) * 0.5,
        (r.minZ + r.maxZ) * 0.5
      );
      rampGroup.rotation.z = angle;

      const tread = new THREE.Mesh(new THREE.BoxGeometry(hypot, 0.24, sz), mat);
      tread.position.y = -0.12;
      tread.receiveShadow = true;
      rampGroup.add(tread);

      const isBridgeRamp = Math.max(r.startY, r.endY) > 1.2;
      for (const side of [-1, 1]) {
        const railZ = side * (sz * 0.5 - 0.07);
        const stringer = new THREE.Mesh(
          new THREE.BoxGeometry(hypot, 0.34, 0.14),
          this.mats.hazard
        );
        stringer.position.set(0, 0.04, railZ);
        rampGroup.add(stringer);

        if (isBridgeRamp) {
          const topRail = new THREE.Mesh(new THREE.BoxGeometry(hypot, 0.06, 0.06), this.mats.steel);
          topRail.position.set(0, 0.9, railZ);
          const midRail = new THREE.Mesh(new THREE.BoxGeometry(hypot, 0.045, 0.045), this.mats.gunmetal);
          midRail.position.set(0, 0.5, railZ);
          rampGroup.add(topRail, midRail);

          for (let lx = -hypot * 0.46; lx <= hypot * 0.47; lx += 2.6) {
            const post = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.92, 0.06), this.mats.darkSteel);
            post.position.set(lx, 0.46, railZ);
            rampGroup.add(post);
          }
        }
      }
      root.add(rampGroup);
    }

    // 5. Detailed Moving Gondola / River Ferry / Cargo Lift Decks
    const deckBeaconMat = new THREE.MeshBasicMaterial({ color: "#ffc266" });
    for (const d of decks) {
      const deckGroup = new THREE.Group();
      const plate = new THREE.Mesh(
        new THREE.BoxGeometry(d.widthX, d.thickness, d.widthZ),
        this.mats.steel
      );
      plate.position.set(0, -d.thickness * 0.5, 0);
      plate.receiveShadow = true;
      deckGroup.add(plate);

      // Side pontoons / structural bumper beams + open stanchion safety railings
      if (d.axis === "y") {
        // Vertical cargo lift: railings on -X/+X sides, keeping -Z/+Z catwalk boarding edges open
        for (const side of [-1, 1]) {
          const railX = side * (d.widthX * 0.5 - 0.08);
          const bumper = new THREE.Mesh(
            new THREE.CylinderGeometry(0.22, 0.22, d.widthZ * 0.96, 10),
            this.mats.darkSteel
          );
          bumper.rotation.x = Math.PI / 2;
          bumper.position.set(side * (d.widthX * 0.5 + 0.06), -d.thickness * 0.65, 0);
          const kick = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.16, d.widthZ), this.mats.hazard);
          kick.position.set(railX, 0.08, 0);
          const topRail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.07, d.widthZ), this.mats.steel);
          topRail.position.set(railX, 0.85, 0);
          const midRail = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.05, d.widthZ), this.mats.gunmetal);
          midRail.position.set(railX, 0.46, 0);
          deckGroup.add(bumper, kick, topRail, midRail);

          for (const pz of [-d.widthZ * 0.44, 0, d.widthZ * 0.44]) {
            const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.86, 0.08), this.mats.gunmetal);
            post.position.set(railX, 0.43, pz);
            deckGroup.add(post);
          }
          const cornerLight = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 8), deckBeaconMat);
          cornerLight.position.set(railX, 0.94, -d.widthZ * 0.44);
          deckGroup.add(cornerLight);
        }
      } else {
        for (const side of [-1, 1]) {
          const railZ = side * (d.widthZ * 0.5 - 0.08);
          const pontoon = new THREE.Mesh(
            new THREE.CylinderGeometry(0.24, 0.24, d.widthX * 0.96, 10),
            this.mats.darkSteel
          );
          pontoon.rotation.z = Math.PI / 2;
          pontoon.position.set(0, -d.thickness * 0.65, side * (d.widthZ * 0.5 + 0.08));
          const kick = new THREE.Mesh(new THREE.BoxGeometry(d.widthX, 0.16, 0.1), this.mats.hazard);
          kick.position.set(0, 0.08, railZ);
          const topRail = new THREE.Mesh(new THREE.BoxGeometry(d.widthX, 0.07, 0.08), this.mats.steel);
          topRail.position.set(0, 0.85, railZ);
          const midRail = new THREE.Mesh(new THREE.BoxGeometry(d.widthX, 0.05, 0.06), this.mats.gunmetal);
          midRail.position.set(0, 0.46, railZ);
          deckGroup.add(pontoon, kick, topRail, midRail);

          for (const px of [-d.widthX * 0.44, 0, d.widthX * 0.44]) {
            const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.86, 0.08), this.mats.gunmetal);
            post.position.set(px, 0.43, railZ);
            deckGroup.add(post);
          }
          const cornerLight = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 8), deckBeaconMat);
          cornerLight.position.set(-d.widthX * 0.46, 0.94, railZ);
          deckGroup.add(cornerLight);
        }
      }
      deckGroup.position.set(d.x, d.y, d.z);
      root.add(deckGroup);
      this.deckMeshes.set(d.id, deckGroup);
    }

    // 6. Framed Energy Forcefield Barriers (Emitter Pylons + Laser Containment Bars)
    const buildForcefieldGate = (gateX: number, height: number): THREE.Group => {
      const g = new THREE.Group();
      g.position.set(gateX + 0.3, 0, 0);
      const fieldMat = new THREE.MeshBasicMaterial({
        color: "#ff6b5b",
        transparent: true,
        opacity: 0.18,
        side: THREE.DoubleSide,
        depthWrite: false
      });
      const beamMat = new THREE.MeshBasicMaterial({ color: "#ff9b85" });
      const curtain = new THREE.Mesh(new THREE.PlaneGeometry(stage.halfWidthZ * 2, height), fieldMat);
      curtain.rotation.y = Math.PI / 2;
      curtain.position.y = height * 0.5;
      g.add(curtain);

      for (const yBar of [0.8, 2.2, 3.6, height - 0.3]) {
        const bar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.07, stage.halfWidthZ * 2), beamMat);
        bar.position.y = yBar;
        g.add(bar);
      }
      for (const side of [-1, 1]) {
        const pylon = new THREE.Mesh(
          new THREE.BoxGeometry(0.55, height + 0.4, 0.55),
          this.mats.darkSteel
        );
        pylon.position.set(0, (height + 0.4) * 0.5, side * (stage.halfWidthZ - 0.1));
        g.add(pylon);
      }
      return g;
    };

    if (stage.warden) {
      this.wardenGateMesh = buildForcefieldGate(stage.warden.barrierX, 5.4);
      root.add(this.wardenGateMesh);
    }
    this.bossGateMesh = buildForcefieldGate(stage.barrierX, 6.0);
    root.add(this.bossGateMesh);

    // 7. Pickups (Supplies & Special Gear)
    this.rebuildPickups(stage, supplies, gear);

    // 8. Enemies & Bosses
    for (const enemy of enemies) {
      const h = createEnemyMesh(enemy, stage.index, this.mats);
      root.add(h.root);
      root.add(h.laserLine);
      this.enemyHandles.set(enemy.id, h);
    }
  }

  public rebuildPickups(stage: StageConfig, supplies: SupplySpawn[], gear: GearSpawn[]): void {
    if (!this.stageGroup) return;
    for (const p of this.pickupVisuals) {
      this.stageGroup.remove(p.mesh);
      this.disposeSubtree(p.mesh);
    }
    this.pickupVisuals = [];

    for (const s of supplies) {
      const g = new THREE.Group();
      const isAmmo = s.type === "ammo";
      if (isAmmo) {
        // NATO .50-Caliber Steel Ammo Can + Lid + Latch + Brass Rounds
        const canBody = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.38, 0.34), this.mats.oliveArmor);
        const canLid = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.08, 0.38), this.mats.darkSteel);
        canLid.position.y = 0.19;
        const latch = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.14, 0.1), this.mats.goldTrim);
        latch.position.set(0.32, 0.12, 0);
        const handleBar = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.05, 0.08), this.mats.steel);
        handleBar.position.y = 0.26;
        g.add(canBody, canLid, latch, handleBar);
      } else {
        // Hexagonal Glowing Tactical Shield Battery Cell
        const capTop = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.08, 6), this.mats.darkSteel);
        capTop.position.y = 0.22;
        const capBot = capTop.clone();
        capBot.position.y = -0.22;
        const coreCell = new THREE.Mesh(
          new THREE.CylinderGeometry(0.22, 0.22, 0.38, 6),
          new THREE.MeshBasicMaterial({ color: "#72f7dc" })
        );
        g.add(capTop, capBot, coreCell);
      }

      const tag = this.mats.makeLabelSprite(
        isAmmo ? `弹药 +${s.amount}` : "护盾单元 +1",
        isAmmo ? "#ffd485" : "#9af7de",
        "rgba(10,20,28,0.85)",
        0.52
      );
      tag.position.y = 0.72;
      g.add(tag);
      g.position.set(s.x, s.y, s.z);
      this.stageGroup.add(g);
      this.pickupVisuals.push({ id: s.id, kind: "supply", mesh: g, baseY: s.y });
    }

    for (const item of gear) {
      const g = new THREE.Group();
      const accent =
        item.type === "rocket"
          ? "#ffbe6b"
          : item.type === "guard"
            ? "#8ef5e4"
            : item.type === "slow"
              ? "#d5adff"
              : stage.special?.color ?? "#b0d9ff";
      const labelText =
        item.type === "rocket"
          ? "单兵火箭筒 ×1"
          : item.type === "guard"
            ? "中南校徽战术盾"
            : item.type === "slow"
              ? "战术缓速力场"
              : `${stage.special?.label ?? "特殊武器"}`;

      // Open Military Ordnance Case + Propped Lid + Glowing Ordnance Core
      const caseBase = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.28, 0.62), this.mats.darkSteel);
      caseBase.position.y = -0.08;
      const foamBed = new THREE.Mesh(
        new THREE.BoxGeometry(0.88, 0.06, 0.52),
        new THREE.MeshBasicMaterial({ color: accent })
      );
      foamBed.position.y = 0.07;
      const openLid = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.08, 0.62), this.mats.gunmetal);
      openLid.position.set(0, 0.26, 0.28);
      openLid.rotation.x = -1.05;
      const displayProp = new THREE.Mesh(
        item.type === "rocket"
          ? new THREE.CylinderGeometry(0.08, 0.08, 0.78, 10)
          : new THREE.OctahedronGeometry(0.18, 0),
        this.mats.goldTrim
      );
      if (item.type === "rocket") displayProp.rotation.z = Math.PI / 2;
      displayProp.position.y = 0.2;

      const tag = this.mats.makeLabelSprite(labelText, accent, "rgba(10,20,30,0.9)", 0.68);
      tag.position.y = 0.92;
      g.add(caseBase, foamBed, openLid, displayProp, tag);
      g.position.set(item.x, item.y, item.z);
      this.stageGroup.add(g);
      this.pickupVisuals.push({ id: item.id, kind: "gear", mesh: g, baseY: item.y });
    }
  }

  public spawnSparks(pos: Vec3, colorHex: string, count = 8, speedScale = 1, gravity = true): void {
    this.atmosphere.emitGpuSparks(
      pos,
      colorHex,
      Math.max(8, Math.round(count * 1.8)),
      3.8 * speedScale,
      0
    );
    if (!this.stageGroup) return;
    const mat = new THREE.MeshBasicMaterial({ color: colorHex });
    const meshCount = Math.min(count, 6);
    for (let i = 0; i < meshCount; i++) {
      const mesh = new THREE.Mesh(this.sparkGeo, mat);
      mesh.position.set(pos.x, pos.y, pos.z);
      const theta = Math.random() * Math.PI * 2;
      const phi = (Math.random() - 0.3) * Math.PI;
      const spd = (2.5 + Math.random() * 6.5) * speedScale;
      this.stageGroup.add(mesh);
      this.sparks.push({
        mesh,
        vel: {
          x: Math.cos(theta) * Math.cos(phi) * spd,
          y: Math.abs(Math.sin(phi)) * spd + 1.2,
          z: Math.sin(theta) * Math.cos(phi) * spd
        },
        life: 0.22 + Math.random() * 0.28,
        gravity
      });
    }
  }

  public flashMuzzle(pos: Vec3, color = "#ffcb7d"): void {
    this.muzzleLight.color.set(color);
    this.muzzleLight.position.set(pos.x, pos.y, pos.z);
    this.muzzleLight.intensity = 4.2;
  }

  public flashExplosion(pos: Vec3): void {
    this.blastLight.position.set(pos.x, pos.y + 0.6, pos.z);
    this.blastLight.intensity = 14;
    this.triggerShockwave(pos, "#ffa35c", 1.18, 0.7);
    this.spawnSparks(pos, "#ffb866", 30, 2.3, true);
  }

  public updateFrame(params: {
    eyePos: Vec3;
    lookDir: Vec3;
    cameraRoll?: number;
    fov: number;
    laserOrigin?: Vec3 | null;
    laserTarget?: Vec3 | null;
    laserAds?: boolean;
    decks: MovingDeck[];
    enemies: EnemyInstance[];
    orbs: EnergyOrb[];
    projectiles: ProjectileSpec[];
    supplies: SupplySpawn[];
    gear: GearSpawn[];
    wardenDone: boolean;
    bossDone: boolean;
    endingTime: number;
    timeSec: number;
    dt: number;
    playerPos?: Vec3;
    playerSpeed?: number;
    instantFov?: boolean;
    onArcStrike?: (pos: Vec3) => void;
  }): void {
    const {
      eyePos,
      lookDir,
      cameraRoll = 0,
      fov,
      laserOrigin = null,
      laserTarget = null,
      laserAds = false,
      decks,
      enemies,
      orbs,
      projectiles,
      supplies,
      gear,
      wardenDone,
      bossDone,
      endingTime,
      timeSec,
      dt,
      playerPos = eyePos,
      playerSpeed = 0,
      instantFov = false,
      onArcStrike
    } = params;

    // Camera pose, tactical roll tilt & SmoothDamp ADS FOV
    this.camera.position.set(eyePos.x, eyePos.y, eyePos.z);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(eyePos.x + lookDir.x, eyePos.y + lookDir.y, eyePos.z + lookDir.z);
    if (Math.abs(cameraRoll) > 0.0001) {
      this.camera.rotateZ(cameraRoll);
    }
    if (instantFov) {
      if (Math.abs(this.camera.fov - fov) > 0.01) {
        this.camera.fov = fov;
        this.camera.updateProjectionMatrix();
      }
    } else if (Math.abs(this.camera.fov - fov) > 0.03) {
      this.camera.fov += (fov - this.camera.fov) * (1 - Math.exp(-dt * 19));
      this.camera.updateProjectionMatrix();
    }

    const preset = this.optics.getPreset();
    this.atmosphere.update({
      timeSec,
      dt,
      camera: this.camera,
      playerPos,
      playerSpeed,
      moteScale: preset.moteScale,
      enableArcFaults: preset.enableArcFaults,
      onArcStrike
    });

    // Live tactical PEQ-15 laser beam + pinpoint dot on world/bridge/enemy surface
    if (laserOrigin && laserTarget) {
      this.laserBeam.visible = true;
      this.laserDot.visible = true;
      const posAttr = this.laserBeam.geometry.getAttribute("position") as THREE.BufferAttribute;
      posAttr.setXYZ(0, laserOrigin.x, laserOrigin.y, laserOrigin.z);
      posAttr.setXYZ(1, laserTarget.x, laserTarget.y, laserTarget.z);
      posAttr.needsUpdate = true;
      (this.laserBeam.material as THREE.LineBasicMaterial).opacity = laserAds ? 0.46 : 0.25;
      this.laserDot.position.set(
        laserTarget.x - lookDir.x * 0.03,
        laserTarget.y - lookDir.y * 0.03,
        laserTarget.z - lookDir.z * 0.03
      );
      const dist = Math.hypot(
        laserTarget.x - eyePos.x,
        laserTarget.y - eyePos.y,
        laserTarget.z - eyePos.z
      );
      const dotScale = THREE.MathUtils.clamp(0.75 + dist * 0.035, 0.75, 2.4);
      this.laserDot.scale.setScalar(dotScale);
    } else {
      this.laserBeam.visible = false;
      this.laserDot.visible = false;
    }

    // Keep directional shadow frustum centered near player
    this.sunLight.position.set(eyePos.x - 24, 52, 26);
    this.sunLight.target.position.set(eyePos.x + 16, 0, 0);

    // Decay transient lights
    this.muzzleLight.intensity = Math.max(0, this.muzzleLight.intensity - dt * 42);
    this.blastLight.intensity = Math.max(0, this.blastLight.intensity - dt * 28);

    if (this.landmarks) {
      if (this.landmarks.waterMesh && this.mats.water.bumpMap) {
        this.mats.water.bumpMap.offset.set(timeSec * 0.009, timeSec * 0.013);
      }
      for (const fan of this.landmarks.fans) fan.rotation.z = timeSec * 1.65;
    }

    // Sync moving decks
    for (const d of decks) {
      const m = this.deckMeshes.get(d.id);
      if (m) m.position.set(d.x, d.y, d.z);
    }

    // Sync barriers
    if (this.wardenGateMesh) this.wardenGateMesh.visible = !wardenDone;
    if (this.bossGateMesh) this.bossGateMesh.visible = !bossDone;

    // Sync pickups
    const supplyIds = new Set(supplies.map(s => s.id));
    const gearIds = new Set(gear.map(g => g.id));
    for (const p of this.pickupVisuals) {
      const active = p.kind === "supply" ? supplyIds.has(p.id) : gearIds.has(p.id);
      p.mesh.visible = active;
      if (active) {
        p.mesh.position.y = p.baseY + Math.sin(timeSec * 3.5 + p.id) * 0.1;
        p.mesh.rotation.y = timeSec * 1.1;
      }
    }

    // Sync enemies & bosses
    for (const enemy of enemies) {
      const h = this.enemyHandles.get(enemy.id);
      if (h) syncEnemyMesh(h, enemy, this.currentStageIndex, timeSec);
    }

    // Sync Bridge Warden energy orbs
    const activeOrbIds = new Set(orbs.map(o => o.id));
    for (const [id, handle] of this.orbHandles.entries()) {
      if (!activeOrbIds.has(id)) {
        this.stageGroup?.remove(handle.group);
        this.stageGroup?.remove(handle.laser);
        this.disposeSubtree(handle.group);
        this.disposeSubtree(handle.laser);
        this.orbHandles.delete(id);
      }
    }
    for (const orb of orbs) {
      let handle = this.orbHandles.get(orb.id);
      if (!handle && this.stageGroup) {
        handle = createOrbMesh();
        handle.id = orb.id;
        this.stageGroup.add(handle.group);
        this.stageGroup.add(handle.laser);
        this.orbHandles.set(orb.id, handle);
      }
      if (handle) syncOrbMesh(handle, orb, timeSec);
    }

    // Sync 3D projectiles, shockwave rings & Twin-Tower laser walls
    const activeProjIds = new Set(projectiles.map(p => p.id));
    for (const [id, mesh] of this.projectileMeshes.entries()) {
      if (!activeProjIds.has(id)) {
        this.stageGroup?.remove(mesh);
        this.projectileMeshes.delete(id);
      }
    }
    for (const proj of projectiles) {
      let mesh = this.projectileMeshes.get(proj.id);
      if (!mesh && this.stageGroup) {
        if (proj.ringOrigin) {
          mesh = new THREE.Mesh(this.ringGeo, this.getTracerMaterial(proj.color));
        } else if (proj.towerLane) {
          const geo = proj.towerLane === "upper" ? this.towerUpperGeo : this.towerBandGeo;
          mesh = new THREE.Mesh(geo, this.getTracerMaterial(proj.color, 0.88));
        } else {
          const geo = proj.rocket
            ? this.rocketGeo
            : proj.weapon === "pulse"
              ? this.pulseGeo
              : this.bulletGeo;
          mesh = new THREE.Mesh(geo, this.getTracerMaterial(proj.color));
        }
        this.stageGroup.add(mesh);
        this.projectileMeshes.set(proj.id, mesh);
      }

      if (mesh) {
        if (proj.ringOrigin && proj.ringRadius !== undefined) {
          mesh.position.set(proj.ringOrigin.x, 0.25, proj.ringOrigin.z);
          mesh.scale.set(proj.ringRadius, proj.ringRadius, 1);
        } else if (proj.towerLane) {
          mesh.position.set(proj.pos.x, proj.pos.y, 0);
        } else {
          mesh.position.set(proj.pos.x, proj.pos.y, proj.pos.z);
          const target = {
            x: proj.pos.x + proj.vel.x,
            y: proj.pos.y + proj.vel.y,
            z: proj.pos.z + proj.vel.z
          };
          mesh.lookAt(target.x, target.y, target.z);
          mesh.rotateY(-Math.PI / 2);
        }
      }
    }

    // Ceasefire Tower finale pulse ring
    if (this.landmarks?.exitPulseRing) {
      if (endingTime > 0) {
        const s = 1 + endingTime * 14;
        this.landmarks.exitPulseRing.scale.set(s, s, 1);
        (this.landmarks.exitPulseRing.material as THREE.MeshBasicMaterial).opacity = Math.max(
          0,
          0.85 * (1 - endingTime / 2.1)
        );
      } else {
        (this.landmarks.exitPulseRing.material as THREE.MeshBasicMaterial).opacity = 0;
      }
    }

    // Update sparks
    for (const sp of this.sparks) {
      sp.mesh.position.x += sp.vel.x * dt;
      sp.mesh.position.y += sp.vel.y * dt;
      sp.mesh.position.z += sp.vel.z * dt;
      if (sp.gravity) sp.vel.y -= 14 * dt;
      sp.life -= dt;
    }
    this.sparks = this.sparks.filter(sp => {
      if (sp.life <= 0) {
        this.stageGroup?.remove(sp.mesh);
        (sp.mesh.material as THREE.Material).dispose();
        return false;
      }
      return true;
    });
  }

  public render(opticsState?: Partial<OpticsFrameState>): void {
    this.optics.renderWorld(this.renderer, this.scene, this.camera, {
      timeSec: opticsState?.timeSec ?? 0,
      dt: opticsState?.dt ?? 0.016,
      theme: this.currentTheme,
      damagePulse: opticsState?.damagePulse ?? 0,
      shieldRatio: opticsState?.shieldRatio ?? 1,
      shieldActive: opticsState?.shieldActive ?? false
    });
  }

  private clearStage(): void {
    if (this.stageGroup) {
      this.scene.remove(this.stageGroup);
      this.disposeSubtree(this.stageGroup);
      this.stageGroup = null;
    }
    this.deckMeshes.clear();
    this.enemyHandles.clear();
    this.orbHandles.clear();
    this.projectileMeshes.clear();
    this.pickupVisuals = [];
    this.sparks = [];
    this.wardenGateMesh = null;
    this.bossGateMesh = null;
  }
}
