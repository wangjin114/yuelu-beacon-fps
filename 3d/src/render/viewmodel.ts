import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { ArsenalState, PlayerPhysicsState } from "../types.ts";
import { advanceRecoil } from "./weapon-motion.ts";
import { finishEquipment } from "./equipment-shells.ts";
import type { MaterialLibrary } from "./materials.ts";

interface ShellCasing {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  rz: number;
  life: number;
}

interface DaggerPoseChannels {
  px: number;
  py: number;
  pz: number;
  rx: number;
  ry: number;
  rz: number;
  wx: number;
  wy: number;
  wz: number;
  lpx: number;
  lpy: number;
  lpz: number;
  lrx: number;
  lry: number;
  lrz: number;
}

function zeroDaggerPose(): DaggerPoseChannels {
  return {
    px: 0,
    py: 0,
    pz: 0,
    rx: 0,
    ry: 0,
    rz: 0,
    wx: 0,
    wy: 0,
    wz: 0,
    lpx: 0,
    lpy: 0,
    lpz: 0,
    lrx: 0,
    lry: 0,
    lrz: 0
  };
}

const RIBBON_SLICES = 8;

function buildBladeRibbonGeometry(): THREE.BufferGeometry {
  const positions = new Float32Array(RIBBON_SLICES * 2 * 3);
  const colors = new Float32Array(RIBBON_SLICES * 2 * 3);
  const indices: number[] = [];
  const innerCol = new THREE.Color("#18b8b2");
  const outerCol = new THREE.Color("#ebffff");

  for (let i = 0; i < RIBBON_SLICES; i++) {
    const fade = (1 - i / (RIBBON_SLICES - 1)) ** 1.55;
    const baseIdx = i * 6;
    colors[baseIdx] = innerCol.r * fade * 0.35;
    colors[baseIdx + 1] = innerCol.g * fade * 0.35;
    colors[baseIdx + 2] = innerCol.b * fade * 0.35;
    colors[baseIdx + 3] = outerCol.r * fade;
    colors[baseIdx + 4] = outerCol.g * fade;
    colors[baseIdx + 5] = outerCol.b * fade;

    if (i < RIBBON_SLICES - 1) {
      const k = i * 2;
      indices.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geo.setIndex(indices);
  return geo;
}

function buildWatertightTantoBlade(
  spineMat: THREE.Material,
  edgeMat: THREE.Material,
  fullerMat: THREE.Material,
  toothMat: THREE.Material
): THREE.Group {
  const blade = new THREE.Group();

  // 1. Sculpted DLC gunmetal spine & ricasso (2D side profile in Z-Y plane extruded across X)
  // Shape X maps to -Z (forward length from guard 0.064 to tip 0.348), Shape Y maps to Y (height)
  const spineShape = new THREE.Shape([
    new THREE.Vector2(0.062, -0.004),
    new THREE.Vector2(0.265, -0.002),
    new THREE.Vector2(0.332, 0.011), // angled clip-point swedge meeting tip
    new THREE.Vector2(0.285, 0.022),
    new THREE.Vector2(0.062, 0.023)
  ]);
  const spineGeo = new THREE.ExtrudeGeometry(spineShape, {
    depth: 0.0064,
    bevelEnabled: true,
    bevelThickness: 0.0009,
    bevelSize: 0.0008,
    bevelSegments: 1
  });
  spineGeo.translate(0, 0, -0.0032);
  // Rotate +90 deg around Y so Shape +X (length) points strictly down -Z!
  spineGeo.rotateY(Math.PI / 2);
  const spineMesh = new THREE.Mesh(spineGeo, spineMat);

  // 2. Seamless hollow-ground cyan plasma cutting edge + chisel-tanto piercing point (zero Cone shear!)
  const edgeShape = new THREE.Shape([
    new THREE.Vector2(0.066, -0.019), // choil heel near guard
    new THREE.Vector2(0.278, -0.017), // secondary tanto yokote corner
    new THREE.Vector2(0.354, 0.012), // needle-sharp tanto point!
    new THREE.Vector2(0.332, 0.011),
    new THREE.Vector2(0.265, -0.002),
    new THREE.Vector2(0.066, -0.004)
  ]);
  const edgeGeo = new THREE.ExtrudeGeometry(edgeShape, {
    depth: 0.0028,
    bevelEnabled: true,
    bevelThickness: 0.0014,
    bevelSize: 0.0012,
    bevelSegments: 1
  });
  edgeGeo.translate(0, 0, -0.0014);
  edgeGeo.rotateY(Math.PI / 2);
  const edgeMesh = new THREE.Mesh(edgeGeo, edgeMat);

  // 3. Recessed blood-fuller groove along both flats
  const fuller = new THREE.Mesh(new THREE.BoxGeometry(0.0082, 0.005, 0.165), fullerMat);
  fuller.position.set(0, 0.009, -0.168);

  // 4. Five precision angled sawback spine teeth (extruded prism, no distorted cone)
  const toothShape = new THREE.Shape([
    new THREE.Vector2(0, 0),
    new THREE.Vector2(0.014, 0),
    new THREE.Vector2(0.004, 0.0075)
  ]);
  const toothGeo = new THREE.ExtrudeGeometry(toothShape, { depth: 0.0048, bevelEnabled: false });
  toothGeo.translate(0, 0, -0.0024);
  toothGeo.rotateY(Math.PI / 2);
  for (let ti = 0; ti < 5; ti++) {
    const tooth = new THREE.Mesh(toothGeo, toothMat);
    tooth.position.set(0, 0.0225, -0.095 - ti * 0.024);
    blade.add(tooth);
  }

  blade.add(spineMesh, edgeMesh, fuller);
  return blade;
}

export class ViewmodelController {
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public adsBlend = 0;

  private readonly rig: THREE.Group;
  private readonly rifleGroup: THREE.Group;
  private readonly rifleMagGroup: THREE.Group;
  private readonly fallingMag: THREE.Group;
  private readonly supportFingers = new THREE.Group();
  private readonly rifleBolt: THREE.Mesh;
  private readonly scatterGroup: THREE.Group;
  private readonly pulseGroup: THREE.Group;
  private readonly rocketGroup: THREE.Group;
  private readonly daggerWristPivot: THREE.Group;
  private readonly daggerGroup: THREE.Group;
  private readonly bladeRibbonMesh: THREE.Mesh;
  private readonly pierceStreakMesh: THREE.Mesh;
  private readonly rightHandGroup: THREE.Group;
  private readonly leftHandGroup: THREE.Group;
  private readonly knifeGroup: THREE.Group;
  private readonly shieldGroup: THREE.Group;
  private readonly muzzleFlash: THREE.Group;
  private readonly shellGeo = new THREE.CylinderGeometry(0.0055, 0.006, 0.028, 8);
  private readonly mats: MaterialLibrary;

  private shells: ShellCasing[] = [];
  private swayX = 0;
  private swayY = 0;
  private flashTimer = 0;
  private shieldBlend = 0;
  private adsVel = 0;
  private lastWeapon: ArsenalState["activeWeapon"] = "rifle";
  private equipPos = 0;
  private equipVel = 0;
  private fallPos = 0;
  private fallVel = 0;
  private springPos = { x: 0, y: 0, z: 0 };
  private springVel = { x: 0, y: 0, z: 0 };
  private springRot = { x: 0, y: 0, z: 0 };
  private springRotVel = { x: 0, y: 0, z: 0 };
  private prevDaggerTimer = 0;
  private curDaggerPose: DaggerPoseChannels = zeroDaggerPose();
  private chainCarryPose: DaggerPoseChannels = zeroDaggerPose();
  private daggerRebound = 0;
  private daggerReboundVel = 0;
  private readonly tmpArmMat = new THREE.Matrix4();
  private readonly tmpWristMat = new THREE.Matrix4();
  private readonly tmpArmEuler = new THREE.Euler();
  private readonly tmpWristEuler = new THREE.Euler();
  private readonly tmpVecA = new THREE.Vector3();
  private readonly tmpVecB = new THREE.Vector3();

  // Optical sight centerline height in local rig space so ADS places reticle dead-on (0, 0, -z)
  private static readonly SIGHT_Y = 0.092;

  constructor(mats: MaterialLibrary) {
    this.mats = mats;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.02, 8);

    // 3-point Call of Duty weapon showcase lighting rig
    const keyLight = new THREE.DirectionalLight(0xffe9cc, 2.65);
    keyLight.position.set(1.4, 2.6, 1.8);
    const rimLight = new THREE.DirectionalLight(0xd4e3e9, 1.2);
    rimLight.position.set(-1.8, 1.3, 0.9);
    const bounceLight = new THREE.DirectionalLight(0xffb978, 0.85);
    bounceLight.position.set(0.2, -1.6, 1.1);
    const fillLight = new THREE.HemisphereLight(0xcfe4f8, 0x3f3832, 1.38);
    this.scene.add(keyLight, rimLight, bounceLight, fillLight);

    this.rig = new THREE.Group();
    this.scene.add(this.rig);

    // =========================================================================
    // 1. Detailed Tactical Assault Rifle (QBZ-191 / M4A1 SOPMOD + EOTech EXPS3)
    // =========================================================================
    this.rifleGroup = new THREE.Group();

    // Stepped Upper & Lower Billet Receivers + Chamfered Top Cheek
    const upperReceiver = new THREE.Mesh(new RoundedBoxGeometry(0.052, 0.044, 0.28, 2, 0.005), mats.gunmetal);
    upperReceiver.position.set(0, 0.026, -0.21);
    const lowerReceiver = new THREE.Mesh(new RoundedBoxGeometry(0.048, 0.042, 0.22, 2, 0.005), mats.darkSteel);
    lowerReceiver.position.set(0, -0.015, -0.19);
    const magWell = new THREE.Mesh(new RoundedBoxGeometry(0.054, 0.046, 0.088, 2, 0.005), mats.darkSteel);
    magWell.position.set(0, -0.036, -0.275);
    const brassDeflector = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.022, 0.028), mats.gunmetal);
    brassDeflector.position.set(0.028, 0.024, -0.185);
    const forwardAssist = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.032, 8), mats.steel);
    forwardAssist.rotation.x = Math.PI / 2;
    forwardAssist.rotation.y = -0.22;
    forwardAssist.position.set(0.028, 0.018, -0.145);

    // Buffer Tube & Collapsible Tactical Buttstock
    const bufferTube = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.017, 0.16, 10), mats.darkSteel);
    bufferTube.rotation.x = Math.PI / 2;
    bufferTube.position.set(0, 0.016, -0.02);
    const stockShell = new RoundedBoxGeometry(0.044, 0.095, 0.12, 1, 0.009);
    const stockVertices = stockShell.attributes.position;
    for (let i = 0; i < stockVertices.count; i++) {
      const taper = THREE.MathUtils.smoothstep(stockVertices.getZ(i), -0.06, 0.05);
      const y = stockVertices.getY(i);
      if (y < 0) stockVertices.setY(i, y * (0.32 + 0.68 * taper));
    }
    stockShell.computeVertexNormals();
    const buttstock = new THREE.Mesh(stockShell, mats.oliveArmor);
    buttstock.position.set(0, -0.012, 0.02);
    const buttPad = new THREE.Mesh(new RoundedBoxGeometry(0.046, 0.102, 0.018, 1, 0.007), mats.polymer);
    buttPad.position.set(0, -0.012, 0.082);
    const chargingHandle = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.012, 0.028), mats.steel);
    chargingHandle.position.set(0, 0.044, -0.075);

    // Trigger Guard & Curved Trigger
    const triggerGuard = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.006, 0.058), mats.darkSteel);
    triggerGuard.position.set(0, -0.048, -0.175);
    const trigger = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.022, 0.008), mats.steel);
    trigger.position.set(0, -0.035, -0.172);
    trigger.rotation.x = 0.35;

    // Ergonomic Stippled FDE Pistol Grip
    const grip = new THREE.Mesh(new RoundedBoxGeometry(0.036, 0.108, 0.046, 2, 0.005), mats.fdeTan);
    grip.position.set(0, -0.072, -0.12);
    grip.rotation.x = 0.28;
    const gripCap = new THREE.Mesh(new RoundedBoxGeometry(0.039, 0.014, 0.05, 2, 0.005), mats.polymer);
    gripCap.position.set(0, -0.122, -0.105);
    gripCap.rotation.x = 0.28;

    // Octagonal M-LOK Ventilated Handguard + Heat Vents + Vertical Foregrip Stub
    const hgCore = new THREE.Mesh(new RoundedBoxGeometry(0.046, 0.052, 0.31, 2, 0.005), mats.gunmetal);
    hgCore.position.set(0, 0.018, -0.505);
    const hgSidePlateGeo = new THREE.BoxGeometry(0.054, 0.022, 0.042);
    for (let i = 0; i < 4; i++) {
      const rib = new THREE.Mesh(hgSidePlateGeo, mats.darkSteel);
      rib.position.set(0, 0.018, -0.39 - i * 0.068);
      this.rifleGroup.add(rib);
    }
    const angledForegrip = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.055, 0.042), mats.fdeTan);
    angledForegrip.position.set(0, -0.028, -0.49);
    angledForegrip.rotation.x = -0.18;

    // Full-Length Machined Picatinny Rail Spine + 14 Individual Cross-Slots
    const railBase = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.008, 0.57), mats.steel);
    railBase.position.set(0, 0.05, -0.355);
    this.rifleGroup.add(railBase);
    const lugGeo = new THREE.BoxGeometry(0.025, 0.005, 0.018);
    for (let i = 0; i < 14; i++) {
      const lug = new THREE.Mesh(lugGeo, mats.gunmetal);
      lug.position.set(0, 0.055, -0.095 - i * 0.038);
      this.rifleGroup.add(lug);
    }

    // Folded Backup Iron Sights (Front & Rear)
    const rearBuis = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.012, 0.038), mats.darkSteel);
    rearBuis.position.set(0, 0.061, -0.11);
    const frontBuis = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.014, 0.036), mats.darkSteel);
    frontBuis.position.set(0, 0.061, -0.625);

    // Side-Mounted AN/PEQ-15 Tactical Laser Module (Right Rail)
    const peqBody = new THREE.Mesh(new RoundedBoxGeometry(0.034, 0.024, 0.086, 2, 0.005), mats.fdeTan);
    peqBody.position.set(0.034, 0.024, -0.54);
    const peqLens = new THREE.Mesh(
      new THREE.CylinderGeometry(0.005, 0.005, 0.012, 8),
      new THREE.MeshBasicMaterial({ color: "#6ef7b2" })
    );
    peqLens.rotation.x = Math.PI / 2;
    peqLens.position.set(0.038, 0.026, -0.586);
    this.rifleGroup.add(peqBody, peqLens);

    // Fluted Barrel, Gas Block & Multi-Rib Tactical Suppressor
    const gasBlock = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.034, 0.035), mats.darkSteel);
    gasBlock.position.set(0, 0.022, -0.665);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.012, 0.16, 12), mats.steel);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.018, -0.71);
    const suppressor = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.019, 0.145, 14), mats.darkSteel);
    suppressor.rotation.x = Math.PI / 2;
    suppressor.position.set(0, 0.018, -0.825);
    const supRingGeo = new THREE.TorusGeometry(0.0195, 0.0022, 6, 14);
    for (const sz of [-0.775, -0.81, -0.845, -0.88]) {
      const ring = new THREE.Mesh(supRingGeo, mats.gunmetal);
      ring.position.set(0, 0.018, sz);
      this.rifleGroup.add(ring);
    }

    // Curved 30-Round Polymer PMAG with Brass Ammo Window & Baseplate
    this.rifleMagGroup = new THREE.Group();
    this.rifleMagGroup.position.set(0, -0.055, -0.278);
    const magUpper = new THREE.Mesh(new RoundedBoxGeometry(0.032, 0.075, 0.062, 2, 0.005), mats.fdeTan);
    magUpper.position.set(0, -0.028, 0);
    magUpper.rotation.x = -0.08;
    const magLower = new THREE.Mesh(new RoundedBoxGeometry(0.032, 0.082, 0.062, 2, 0.005), mats.fdeTan);
    magLower.position.set(0, -0.098, -0.014);
    magLower.rotation.x = -0.24;
    const magWindow = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.052, 0.018), mats.brass);
    magWindow.position.set(0, -0.072, -0.006);
    magWindow.rotation.x = -0.16;
    const magBaseplate = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.014, 0.068), mats.polymer);
    magBaseplate.position.set(0, -0.138, -0.024);
    magBaseplate.rotation.x = -0.24;
    this.rifleMagGroup.add(magUpper, magLower, magWindow, magBaseplate);
    const tape = new THREE.Mesh(new RoundedBoxGeometry(0.035, 0.022, 0.065, 1, 0.003),
      new THREE.MeshStandardMaterial({ color: "#3e948b", roughness: 0.93 }));
    tape.position.set(0, -0.107, -0.016);
    tape.rotation.x = -0.24;
    this.rifleMagGroup.add(tape);
    this.fallingMag = this.rifleMagGroup.clone();
    this.fallingMag.visible = false;
    this.rifleGroup.add(this.fallingMag);

    // Reciprocating Brass/Titanium Bolt Carrier in Ejection Port
    this.rifleBolt = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.016, 0.068), mats.brass);
    this.rifleBolt.position.set(0.022, 0.026, -0.225);

    // EOTech EXPS3 Holographic Red-Dot Sight centered strictly at y = SIGHT_Y (0.092)
    const sightGroup = this.buildHoloSight("#ff3838", 0.048, 0.042, true);
    sightGroup.position.set(0, ViewmodelController.SIGHT_Y, -0.275);

    this.rifleGroup.add(
      upperReceiver,
      lowerReceiver,
      magWell,
      brassDeflector,
      forwardAssist,
      bufferTube,
      buttstock,
      buttPad,
      chargingHandle,
      triggerGuard,
      trigger,
      grip,
      gripCap,
      hgCore,
      angledForegrip,
      rearBuis,
      frontBuis,
      gasBlock,
      barrel,
      suppressor,
      this.rifleMagGroup,
      this.rifleBolt,
      sightGroup
    );
    this.rig.add(this.rifleGroup);

    // =========================================================================
    // 2. Detailed Arc Tactical Shotgun (Stage 2 Special)
    // =========================================================================
    this.scatterGroup = new THREE.Group();
    const sgReceiver = new THREE.Mesh(new RoundedBoxGeometry(0.064, 0.078, 0.34, 2, 0.005), mats.gunmetal);
    sgReceiver.position.set(0, 0.012, -0.24);
    const sgStock = new THREE.Mesh(new RoundedBoxGeometry(0.048, 0.092, 0.16, 2, 0.005), mats.polymer);
    sgStock.position.set(0, -0.02, -0.02);
    const sgGrip = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.105, 0.048), mats.polymer);
    sgGrip.position.set(0, -0.07, -0.11);
    sgGrip.rotation.x = 0.3;

    // Over-under heavy barrel + mag tube + ventilated heatshield
    const sgBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.017, 0.52, 12), mats.steel);
    sgBarrel.rotation.x = Math.PI / 2;
    sgBarrel.position.set(0, 0.03, -0.64);
    const sgMagTube = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.48, 12), mats.darkSteel);
    sgMagTube.rotation.x = Math.PI / 2;
    sgMagTube.position.set(0, 0.0, -0.62);
    const sgPump = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.19, 10), mats.fdeTan);
    sgPump.rotation.x = Math.PI / 2;
    sgPump.position.set(0, -0.002, -0.52);

    // Glowing high-voltage arc coils & side saddle 12-gauge shells
    const arcMat = new THREE.MeshBasicMaterial({ color: "#ffbe62" });
    for (const cz of [-0.46, -0.54, -0.62, -0.7]) {
      const coil = new THREE.Mesh(new THREE.TorusGeometry(0.026, 0.0035, 6, 14), arcMat);
      coil.position.set(0, 0.016, cz);
      this.scatterGroup.add(coil);
    }
    const shellHullMat = new THREE.MeshStandardMaterial({ color: "#b82d28", roughness: 0.45 });
    for (let i = 0; i < 4; i++) {
      const sh = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.042, 8), shellHullMat);
      sh.position.set(-0.036, 0.012, -0.18 - i * 0.022);
      const brassCap = new THREE.Mesh(new THREE.CylinderGeometry(0.0075, 0.0075, 0.012, 8), mats.brass);
      brassCap.position.set(-0.036, -0.012, -0.18 - i * 0.022);
      this.scatterGroup.add(sh, brassCap);
    }

    const sgSight = this.buildHoloSight("#ffbe55", 0.054, 0.044, false);
    sgSight.position.set(0, ViewmodelController.SIGHT_Y, -0.27);
    this.scatterGroup.add(sgReceiver, sgStock, sgGrip, sgBarrel, sgMagTube, sgPump, sgSight);
    this.rig.add(this.scatterGroup);

    // =========================================================================
    // 3. Detailed Piercing Rail-Pulse Rifle (Stages 3 & 4 Special)
    // =========================================================================
    this.pulseGroup = new THREE.Group();
    const prChassis = new THREE.Mesh(new RoundedBoxGeometry(0.06, 0.076, 0.38, 2, 0.005), mats.gunmetal);
    prChassis.position.set(0, 0.012, -0.23);
    const prGrip = new THREE.Mesh(new RoundedBoxGeometry(0.036, 0.105, 0.046, 2, 0.005), mats.polymer);
    prGrip.position.set(0, -0.07, -0.12);
    prGrip.rotation.x = 0.26;
    const prCapLeft = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.24, 10), mats.oliveArmor);
    prCapLeft.rotation.x = Math.PI / 2;
    prCapLeft.position.set(-0.034, 0.006, -0.32);
    const prCapRight = prCapLeft.clone();
    prCapRight.position.x = 0.034;

    // Split Electromagnetic Accelerator Rails + 6 Glowing Toroid Coils
    for (const sy of [0.035, -0.004]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.014, 0.54), mats.darkSteel);
      rail.position.set(0, sy, -0.66);
      this.pulseGroup.add(rail);
    }
    const plasmaMat = new THREE.MeshBasicMaterial({ color: "#7df4ff" });
    const coreRod = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.012, 0.5), plasmaMat);
    coreRod.position.set(0, 0.016, -0.65);
    for (let i = 0; i < 6; i++) {
      const toroid = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.034, 0.014), plasmaMat);
      toroid.position.set(0, 0.016, -0.46 - i * 0.075);
      this.pulseGroup.add(toroid);
    }

    const prSight = this.buildHoloSight("#7cf6ff", 0.05, 0.044, true);
    prSight.position.set(0, ViewmodelController.SIGHT_Y, -0.265);
    this.pulseGroup.add(prChassis, prGrip, prCapLeft, prCapRight, coreRod, prSight);
    this.rig.add(this.pulseGroup);

    // =========================================================================
    // 4. Detailed RPG-7 Tactical Launcher + PG-7VM Shaped-Charge Warhead
    // =========================================================================
    this.rocketGroup = new THREE.Group();
    const rpgTube = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.034, 0.72, 16), mats.darkSteel);
    rpgTube.rotation.x = Math.PI / 2;
    rpgTube.position.set(0, 0.018, -0.34);
    const heatShroud = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.34, 14), mats.fdeTan);
    heatShroud.rotation.x = Math.PI / 2;
    heatShroud.position.set(0, 0.018, -0.22);
    const exhaustBell = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.054, 0.14, 14), mats.gunmetal);
    exhaustBell.rotation.x = Math.PI / 2;
    exhaustBell.position.set(0, 0.018, 0.06);
    const rpgRearGrip = new THREE.Mesh(new RoundedBoxGeometry(0.034, 0.105, 0.044, 2, 0.005), mats.fdeTan);
    rpgRearGrip.position.set(0, -0.068, -0.14);
    rpgRearGrip.rotation.x = 0.22;
    const rpgFrontGrip = new THREE.Mesh(new RoundedBoxGeometry(0.034, 0.1, 0.042, 2, 0.005), mats.polymer);
    rpgFrontGrip.position.set(0, -0.066, -0.42);

    // PG-7VM Stepped Double-Cone Shaped Charge Warhead + Piezo Nose Probe
    const warheadRear = new THREE.Mesh(new THREE.ConeGeometry(0.068, 0.14, 14), mats.oliveArmor);
    warheadRear.rotation.x = Math.PI / 2;
    warheadRear.position.set(0, 0.018, -0.75);
    const warheadFront = new THREE.Mesh(new THREE.ConeGeometry(0.068, 0.19, 14), mats.oliveArmor);
    warheadFront.rotation.x = -Math.PI / 2;
    warheadFront.position.set(0, 0.018, -0.91);
    const warheadStripe = new THREE.Mesh(new THREE.CylinderGeometry(0.069, 0.069, 0.025, 14), mats.hazard);
    warheadStripe.rotation.x = Math.PI / 2;
    warheadStripe.position.set(0, 0.018, -0.82);
    const piezoProbe = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.01, 0.075, 8), mats.steel);
    piezoProbe.rotation.x = Math.PI / 2;
    piezoProbe.position.set(0, 0.018, -1.03);

    const rpgSight = this.buildHoloSight("#ffb84d", 0.052, 0.046, false);
    rpgSight.position.set(0, ViewmodelController.SIGHT_Y, -0.31);
    this.rocketGroup.add(
      rpgTube,
      heatShroud,
      exhaustBell,
      rpgRearGrip,
      rpgFrontGrip,
      warheadRear,
      warheadFront,
      warheadStripe,
      piezoProbe,
      rpgSight
    );
    this.rig.add(this.rocketGroup);

    // =========================================================================
    // 4B. Equippable Secondary Weapon: Custom Tactical Combat Dagger (Slot [2])
    // =========================================================================
    this.daggerGroup = new THREE.Group();
    const dgGrip = new THREE.Mesh(
      new RoundedBoxGeometry(0.026, 0.036, 0.132, 2, 0.007),
      mats.polymer
    );
    dgGrip.position.set(0, 0, 0.01);
    for (const gz of [-0.032, 0.008, 0.048]) {
      const gripScale = new THREE.Mesh(
        new RoundedBoxGeometry(0.0285, 0.022, 0.022, 1, 0.004),
        mats.fdeTan
      );
      gripScale.position.set(0, -0.002, gz);
      const pin = new THREE.Mesh(
        new THREE.CylinderGeometry(0.0032, 0.0032, 0.03, 8).rotateZ(Math.PI / 2),
        mats.brass
      );
      pin.position.set(0, 0.002, gz);
      this.daggerGroup.add(gripScale, pin);
    }
    const dgPommelRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.018, 0.0048, 8, 18),
      mats.goldTrim
    );
    dgPommelRing.rotation.y = Math.PI / 2;
    dgPommelRing.position.set(0, -0.002, 0.092);
    const dgGuard = new THREE.Mesh(
      new RoundedBoxGeometry(0.034, 0.078, 0.016, 1, 0.004),
      mats.darkSteel
    );
    dgGuard.position.set(0, 0.003, -0.062);

    const dgEdgeMat = new THREE.MeshStandardMaterial({
      color: "#e6f8ff",
      emissive: "#38e8d0",
      emissiveIntensity: 0.44,
      roughness: 0.12,
      metalness: 0.86
    });
    const bladeAssembly = buildWatertightTantoBlade(
      mats.gunmetal,
      dgEdgeMat,
      mats.darkSteel,
      mats.steel
    );

    this.daggerGroup.add(dgGrip, dgPommelRing, dgGuard, bladeAssembly);
    finishEquipment(this.rifleGroup, this.scatterGroup, this.pulseGroup, this.rocketGroup, this.daggerGroup, mats);
    this.daggerGroup.position.set(0, 0, 0.022);
    this.daggerGroup.visible = false;

    // Exact blade-edge swept ribbon (sampled directly from physical guard & tip trajectory!)
    this.bladeRibbonMesh = new THREE.Mesh(
      buildBladeRibbonGeometry(),
      new THREE.MeshBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      })
    );
    this.bladeRibbonMesh.frustumCulled = false;
    this.bladeRibbonMesh.visible = false;
    this.rig.add(this.bladeRibbonMesh);

    this.pierceStreakMesh = new THREE.Mesh(
      new THREE.ConeGeometry(0.038, 0.44, 10, 1, true).rotateX(Math.PI / 2),
      new THREE.MeshBasicMaterial({
        color: "#a8fff2",
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      })
    );
    this.pierceStreakMesh.visible = false;
    this.rig.add(this.pierceStreakMesh);

    // =========================================================================
    // 5. Articulated Gloved Operator Forearms & Hands (Right Trigger + Left Support)
    // =========================================================================
    this.rightHandGroup = this.buildOperatorArm(true);
    this.rightHandGroup.position.set(0.032, -0.088, -0.055);
    this.rightHandGroup.rotation.set(0.24, -0.08, -0.12);

    // Anchor dagger wrist pivot directly inside right gloved palm so hand & handle never detach
    this.daggerWristPivot = new THREE.Group();
    this.daggerWristPivot.position.set(-0.004, -0.018, -0.054);
    this.daggerWristPivot.add(this.daggerGroup);
    this.rightHandGroup.add(this.daggerWristPivot);

    this.leftHandGroup = this.buildOperatorArm(false);
    this.leftHandGroup.position.set(-0.048, -0.042, -0.44);
    this.leftHandGroup.rotation.set(0.32, -0.46, -0.16);
    this.rig.add(this.rightHandGroup, this.leftHandGroup);

    // =========================================================================
    // 6. Multi-Petal Tactical Muzzle Flash
    // =========================================================================
    this.muzzleFlash = new THREE.Group();
    const flashMat = new THREE.MeshBasicMaterial({
      color: "#ffe39e",
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    const flashCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.055, 0), flashMat);
    flashCore.scale.set(1, 1, 3.2);
    const flashCrossA = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.025, 0.04), flashMat);
    const flashCrossB = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.22, 0.04), flashMat);
    this.muzzleFlash.add(flashCore, flashCrossA, flashCrossB);
    this.muzzleFlash.position.set(0, 0.02, -0.94);
    this.muzzleFlash.visible = false;
    this.rig.add(this.muzzleFlash);

    // =========================================================================
    // 7. Detailed Tanto Tactical Knife + Gloved Hand (V / E)
    // =========================================================================
    this.knifeGroup = new THREE.Group();
    const kHandle = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.034, 0.125), mats.fdeTan);
    const kGuard = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.064, 0.014), mats.darkSteel);
    kGuard.position.set(0, 0, -0.068);
    const kPommel = new THREE.Mesh(new THREE.TorusGeometry(0.015, 0.004, 6, 12), mats.steel);
    kPommel.rotation.y = Math.PI / 2;
    kPommel.position.set(0, 0, 0.072);
    const kBlade = new THREE.Mesh(
      new THREE.BoxGeometry(0.008, 0.038, 0.22),
      new THREE.MeshStandardMaterial({
        color: "#e2f4ff",
        emissive: "#3ecfc2",
        emissiveIntensity: 0.55,
        roughness: 0.16,
        metalness: 0.65
      })
    );
    kBlade.position.set(0, 0.004, -0.18);
    const kTip = new THREE.Mesh(
      new THREE.ConeGeometry(0.02, 0.065, 4),
      kBlade.material
    );
    kTip.rotation.x = -Math.PI / 2;
    kTip.rotation.z = Math.PI / 4;
    kTip.scale.set(0.25, 1, 1);
    kTip.position.set(0, 0.004, -0.315);
    const kGlove = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.068, 0.095), mats.gloveLeather);
    kGlove.position.set(0.01, -0.006, 0.01);
    this.knifeGroup.add(kHandle, kGuard, kPommel, kBlade, kTip, kGlove);
    this.knifeGroup.visible = false;
    this.scene.add(this.knifeGroup);

    // =========================================================================
    // 8. Chamfered Octagonal CSU Ballistic Riot Shield (F Key)
    // =========================================================================
    this.shieldGroup = new THREE.Group();
    // Center armor frame around ballistic viewport (open window in the middle!)
    const shTop = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.18, 0.042), mats.darkSteel);
    shTop.position.set(0, 0.37, 0);
    shTop.rotation.x = 0.14;
    const shBottom = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.48, 0.044), mats.darkSteel);
    shBottom.position.set(0, -0.2, 0);
    const shLeft = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.3, 0.042), mats.gunmetal);
    shLeft.position.set(-0.31, 0.14, 0);
    shLeft.rotation.y = 0.18;
    const shRight = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.3, 0.042), mats.gunmetal);
    shRight.position.set(0.31, 0.14, 0);
    shRight.rotation.y = -0.18;

    // Polycarbonate armored visor glass + bolted bezel
    const visorGlass = new THREE.Mesh(
      new THREE.BoxGeometry(0.52, 0.24, 0.018),
      new THREE.MeshBasicMaterial({
        color: "#8ef7e8",
        transparent: true,
        opacity: 0.2,
        depthWrite: false
      })
    );
    visorGlass.position.set(0, 0.15, 0);

    // Dual tactical LED strobe bars flanking viewport
    const strobeMat = new THREE.MeshBasicMaterial({ color: "#b6fff0" });
    for (const sx of [-0.28, 0.28]) {
      const led = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.16, 0.018), strobeMat);
      led.position.set(sx, 0.15, 0.025);
      this.shieldGroup.add(led);
    }

    // Raised CSU Emblem Medallion + Brass Rim
    const rimRing = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.018, 24), mats.goldTrim);
    rimRing.rotation.x = Math.PI / 2;
    rimRing.position.set(0, -0.18, 0.024);
    const emblemMat = mats.csuBadgeTex
      ? new THREE.MeshBasicMaterial({ map: mats.csuBadgeTex })
      : new THREE.MeshBasicMaterial({ color: "#2b788a" });
    const csuPlate = new THREE.Mesh(new THREE.CircleGeometry(0.125, 24), emblemMat);
    csuPlate.position.set(0, -0.18, 0.035);

    this.shieldGroup.add(shTop, shBottom, shLeft, shRight, visorGlass, rimRing, csuPlate);
    this.shieldGroup.position.set(0, -0.9, -0.52);
    this.shieldGroup.visible = false;
    this.scene.add(this.shieldGroup);
  }

  private buildOperatorArm(isRight: boolean): THREE.Group {
    const g = new THREE.Group();
    const side = isRight ? 1 : -1;
    const { sleeveFabric, gloveLeather, fdeTan, polymer, gunmetal } = this.mats;
    const batches = new Map<THREE.Material, THREE.BufferGeometry[]>();
    function piece(material: THREE.Material, geometry: THREE.BufferGeometry) {
      const batch = batches.get(material);
      if (batch) batch.push(geometry);
      else batches.set(material, [geometry]);
    }
    function pad(x: number, y: number, z: number, rx: number, ry: number, rz: number) {
      return new THREE.SphereGeometry(1, 10, 6).scale(rx, ry, rz).translate(x, y, z);
    }

    // Vary the sleeve profile along the arm so compressed folds catch the light at the cuff.
    const profile = [
      [0.027, 0.002], [0.034, 0.014], [0.031, 0.022], [0.038, 0.034],
      [0.035, 0.047], [0.044, 0.062], [0.039, 0.073], [0.046, 0.092],
      [0.043, 0.113], [0.049, 0.148], [0.051, 0.21], [0.055, 0.29]
    ];
    const sleeve = new THREE.LatheGeometry(profile.map(([r, z]) => new THREE.Vector2(r, z)), 16);
    sleeve.rotateX(Math.PI / 2).scale(1, 0.83, 1);
    const positions = sleeve.getAttribute("position");
    for (let i = 0; i < positions.count; i++) {
      const z = positions.getZ(i);
      const x = positions.getX(i);
      const y = positions.getY(i);
      positions.setXYZ(i, x + side * z * 0.17, y - 0.015 - z * 0.12, z + x * 0.24);
    }
    sleeve.computeVertexNormals();
    piece(sleeveFabric, sleeve);
    piece(gloveLeather, new THREE.CylinderGeometry(0.034, 0.032, 0.023, 20)
      .rotateX(Math.PI / 2).scale(1, 0.85, 1).translate(0, -0.015, 0.004));

    piece(gloveLeather, pad(0, -0.012, -0.038, 0.029, 0.027, 0.055));
    piece(fdeTan, pad(side * 0.015, -0.005, -0.039, 0.018, 0.024, 0.043));
    const fingerPieces: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 4; i++) {
      const z = -0.078 + i * 0.015;
      const reach = 0.035 - i * 0.002;
      const curl = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.019, -0.016, z),
        new THREE.Vector3(side * 0.007, -0.032, z - 0.003),
        new THREE.Vector3(-side * 0.017, -0.035, z - 0.003),
        new THREE.Vector3(-side * reach, -0.021, z)
      ]);
      fingerPieces.push(new THREE.TubeGeometry(curl, 6, 0.008, 7, false),
        pad(-side * reach, -0.021, z, 0.008, 0.008, 0.008));
      piece(polymer, pad(side * 0.024, -0.008, z + 0.002, 0.01, 0.012, 0.0068));
    }
    if (isRight) {
      fingerPieces.forEach(geo => piece(gloveLeather, geo));
    } else {
      this.supportFingers.position.set(-0.019, -0.016, 0);
      const knuckles = mergeGeometries(fingerPieces)!.translate(0.019, 0.016, 0);
      this.supportFingers.add(new THREE.Mesh(knuckles, gloveLeather));
      g.add(this.supportFingers);
    }
    piece(gloveLeather, pad(-side * 0.013, 0.009, -0.049, 0.013, 0.013, 0.034)
      .rotateZ(-side * 0.34));

    // The watch sits on the fabric. A dark inset and luminous hands keep the face readable in motion.
    if (!isRight) {
      piece(polymer, new THREE.CylinderGeometry(0.038, 0.036, 0.021, 20)
        .rotateX(Math.PI / 2).scale(1, 0.87, 1).translate(-0.005, -0.018, 0.037));
      const dial = (geometry: THREE.BufferGeometry) =>
        geometry.rotateX(0.41).rotateZ(0.22).translate(-0.012, 0.016, 0.038);
      piece(gunmetal, dial(new THREE.CylinderGeometry(0.018, 0.019, 0.009, 24)));
      piece(polymer, dial(new THREE.CylinderGeometry(0.0145, 0.0145, 0.002, 24).translate(0, 0.005, 0)));
      const lume = new THREE.MeshBasicMaterial({ color: "#9bddc9" });
      for (const angle of [0, Math.PI / 2, Math.PI, 3 * Math.PI / 2]) {
        piece(lume, dial(new THREE.BoxGeometry(0.0012, 0.0006, 0.003)
          .translate(0, 0.0063, 0.0108).rotateY(angle)));
      }
      piece(lume, dial(new THREE.BoxGeometry(0.0014, 0.0007, 0.010)
        .translate(0, 0.0065, 0.004).rotateY(0.64)));
      piece(lume, dial(new THREE.BoxGeometry(0.0017, 0.0007, 0.007)
        .translate(0, 0.0066, 0.0025).rotateY(-1.2)));
    }

    for (const [material, geometries] of batches) {
      g.add(new THREE.Mesh(mergeGeometries(geometries)!, material));
    }
    return g;
  }

  private buildHoloSight(
    dotColor: string,
    width: number,
    height: number,
    withHoodBolts: boolean
  ): THREE.Group {
    const g = new THREE.Group();
    const frameThick = 0.0055;
    // A continuous beveled shell leaves the aperture clear through its full depth.
    function chamferedOutline(w: number, h: number, cut: number) {
      const x = w / 2, y = h / 2;
      return [
        new THREE.Vector2(-x + cut, -y), new THREE.Vector2(x - cut, -y),
        new THREE.Vector2(x, -y + cut), new THREE.Vector2(x, y - cut),
        new THREE.Vector2(x - cut, y), new THREE.Vector2(-x + cut, y),
        new THREE.Vector2(-x, y - cut), new THREE.Vector2(-x, -y + cut)
      ];
    }
    const outline = new THREE.Shape(chamferedOutline(width + frameThick, height + frameThick, 0.0085));
    outline.holes.push(new THREE.Path(chamferedOutline(width - frameThick, height - frameThick, 0.004).reverse()));
    const housing = new THREE.Mesh(new THREE.ExtrudeGeometry(outline, {
      depth: 0.05, bevelEnabled: true, bevelSize: 0.0011, bevelThickness: 0.0016, bevelSegments: 1
    }).translate(0, 0, -0.025), this.mats.gunmetal);
    const rim = new THREE.Mesh(new THREE.ExtrudeGeometry(outline, {
      depth: 0.0015, bevelEnabled: true, bevelSize: 0.00055, bevelThickness: 0.0008, bevelSegments: 2
    }), this.mats.fdeTan);
    rim.position.z = 0.0268;
    g.add(rim);
    const base = new THREE.Mesh(new RoundedBoxGeometry(width - 0.005, 0.009, 0.058, 2, 0.002), this.mats.darkSteel);
    base.position.y = -height * 0.5 - 0.006;

    if (withHoodBolts) {
      const battTube = new THREE.Mesh(
        new THREE.CylinderGeometry(0.0075, 0.0075, 0.038, 10),
        this.mats.fdeTan
      );
      battTube.rotation.z = Math.PI / 2;
      battTube.position.set(0.006, -height * 0.5 - 0.002, -0.036);
      const qdLever = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.01, 0.038), this.mats.steel);
      qdLever.position.set(-width * 0.5 - 0.004, -height * 0.5 - 0.004, 0);
      g.add(battTube, qdLever);
    }

    const lens = new THREE.Mesh(
      new THREE.PlaneGeometry(width - frameThick * 2, height - frameThick),
      new THREE.MeshBasicMaterial({
        color: "#7ad5e6",
        transparent: true,
        opacity: 0.08,
        depthWrite: false
      })
    );
    const dot = new THREE.Mesh(
      new THREE.CircleGeometry(0.0018, 12),
      new THREE.MeshBasicMaterial({ color: dotColor, depthTest: false })
    );
    dot.position.z = 0.002;
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.0078, 0.009, 24),
      new THREE.MeshBasicMaterial({
        color: dotColor,
        transparent: true,
        opacity: 0.62,
        side: THREE.DoubleSide,
        depthTest: false
      })
    );
    ring.position.z = 0.001;

    // 4 EOTech cardinal reticle ticks around outer ring
    const tickMat = new THREE.MeshBasicMaterial({ color: dotColor, depthTest: false });
    for (const [tx, ty, tw, th] of [
      [0, 0.0102, 0.001, 0.003],
      [0, -0.0102, 0.001, 0.003],
      [0.0102, 0, 0.003, 0.001],
      [-0.0102, 0, 0.003, 0.001]
    ]) {
      const tick = new THREE.Mesh(new THREE.PlaneGeometry(tw, th), tickMat);
      tick.position.set(tx, ty, 0.0015);
      g.add(tick);
    }

    g.add(housing, base, lens, ring, dot);
    return g;
  }

  public resize(width: number, height: number): void {
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
  }

  public onMouseLook(dx: number, dy: number): void {
    this.swayX = THREE.MathUtils.clamp(this.swayX - dx * 0.00018, -0.026, 0.026);
    this.swayY = THREE.MathUtils.clamp(this.swayY + dy * 0.00018, -0.022, 0.022);
  }

  public triggerShotEffects(weapon: ArsenalState["activeWeapon"], color = "#ffe39e"): void {
    const adsScale = 1 - this.adsBlend * 0.44;
    const kickSide = (Math.random() - 0.5) * 2;

    if (weapon === "dagger") {
      this.springVel.z -= 0.95;
      this.springVel.y += 0.28;
      this.springRotVel.x -= 2.4;
      this.springRotVel.z += kickSide * 2.2;
      return;
    }

    this.flashTimer = 0.042;
    this.muzzleFlash.traverse(n => {
      if ((n as THREE.Mesh).isMesh) {
        ((n as THREE.Mesh).material as THREE.MeshBasicMaterial).color.set(color);
      }
    });
    this.muzzleFlash.rotation.z = Math.random() * Math.PI * 2;

    // Physical 2nd-order spring-damper recoil impulse (How to Fish Weapon.AddModelRecoil)
    if (weapon === "rocket") {
      this.springVel.z += 2.35 * adsScale;
      this.springVel.y += 0.52 * adsScale;
      this.springRotVel.x += 5.4 * adsScale;
      this.springRotVel.z += kickSide * 1.8 * adsScale;
    } else if (weapon === "special") {
      this.springVel.z += 1.65 * adsScale;
      this.springVel.y += 0.34 * adsScale;
      this.springVel.x += kickSide * 0.22 * adsScale;
      this.springRotVel.x += 3.8 * adsScale;
      this.springRotVel.z += kickSide * 2.1 * adsScale;
    } else {
      this.springVel.z += 1.12 * adsScale;
      this.springVel.y += 0.22 * adsScale;
      this.springVel.x += kickSide * 0.16 * adsScale;
      this.springRotVel.x += 2.65 * adsScale;
      this.springRotVel.y += kickSide * 0.65 * adsScale;
      this.springRotVel.z += kickSide * 1.65 * adsScale;
    }

    if (weapon === "rifle" || weapon === "special") {
      const casing = new THREE.Mesh(this.shellGeo, this.mats.brass);
      casing.position.copy(this.rig.position);
      casing.position.x += 0.05;
      casing.position.y += 0.02;
      casing.position.z -= 0.24;
      this.scene.add(casing);
      this.shells.push({
        mesh: casing,
        vx: 1.3 + Math.random() * 0.7,
        vy: 1.4 + Math.random() * 0.6,
        vz: 0.2 + Math.random() * 0.4,
        rx: 14 + Math.random() * 12,
        rz: 18 + Math.random() * 12,
        life: 0.45
      });
    }
  }

  public triggerDaggerSwingImpulse(heavy: boolean, dirSign: 1 | -1): void {
    // Subtle torso weight transfer only (never yank both arms rigidly via rig!)
    if (heavy) {
      this.springVel.z += 0.28; // slight pull-back coil before forward viper lunge
      this.springRotVel.x += 0.55;
    } else {
      this.springVel.x += dirSign * 0.12;
      this.springVel.z -= 0.18;
      this.springRotVel.z -= dirSign * 0.45;
    }
  }

  public triggerDaggerHitImpulse(kind: "flesh" | "armor" | "wall", heavy: boolean): void {
    if (kind === "armor" || kind === "wall") {
      // Sharp elastic blade rebound off steel armor / bridge railing
      this.daggerReboundVel += heavy ? 3.8 : 2.7;
      this.springVel.z += heavy ? 0.85 : 0.55;
      this.springRotVel.x += heavy ? 1.8 : 1.1;
    } else {
      // Meaty resistance bite on flesh/weakspot contact
      this.daggerReboundVel += heavy ? 1.65 : 1.05;
      this.springVel.z += heavy ? 0.35 : 0.18;
    }
  }

  private evaluateDaggerAttackPose(p: number, heavy: boolean, dir: number): DaggerPoseChannels {
    const ease = THREE.MathUtils.smoothstep;
    const lerp = THREE.MathUtils.lerp;
    const out = zeroDaggerPose();

    if (heavy) {
      // Right-Click Heavy Viper Lunge:
      // 1. Chamber coil & level blade dead-horizontal (0.00..0.19)
      // 2. Explosive centerline viper pierce into crosshair (0.17..0.33)
      // 3. Impact bite + 72-deg axial armor wrench (0.33..0.56)
      // 4. Crisp extraction snap & smooth settle to upright guard (0.55..1.00)
      const uCoil = ease(p, 0.0, 0.18);
      const uThrust = ease(p, 0.16, 0.32);
      const uWrench = Math.sin(ease(p, 0.31, 0.58) * Math.PI);
      const uExtract = ease(p, 0.54, 0.74);
      const uSettle = ease(p, 0.55, 1.0);
      const env = 1 - uSettle;

      const lungeSnap = uThrust * (1 - uExtract * 0.55);
      out.px = lerp(0.08 * uCoil, -0.145, uThrust) * env;
      out.py = lerp(0.062 * uCoil, 0.098, uThrust) * env - 0.024 * uExtract * env;
      out.pz = (0.115 * uCoil * (1 - uThrust) - 0.275 * lungeSnap + 0.032 * uWrench) * env;

      out.rx = lerp(-0.16 * uCoil, 0.12, uThrust) * env;
      out.ry = lerp(-0.18 * uCoil, 0.08, uThrust) * env;
      out.rz = lerp(-0.14 * uCoil, 0.18, uThrust) * env + 0.22 * uWrench;

      // Pitch wrist down from guard (+0.74) into dead-horizontal viper line (-0.24) + axial wrench
      out.wx = lerp(-0.72 * uCoil, -0.98, uThrust) * env;
      out.wy = lerp(-0.24 * uCoil, -0.34, uThrust) * env;
      out.wz = (0.12 * uCoil * (1 - uThrust) + 1.32 * uWrench) * env;

      // Left tactical check-hand sights forward in coil, then snaps back-left in counter-torque!
      const checkLead = uCoil * (1 - uThrust);
      out.lpx = (0.082 * checkLead - 0.095 * uThrust) * env;
      out.lpy = (0.076 * checkLead - 0.068 * uThrust) * env;
      out.lpz = (-0.115 * checkLead + 0.105 * uThrust) * env;
      out.lrx = (0.24 * checkLead - 0.22 * uThrust) * env;
      out.lry = (0.28 * checkLead - 0.24 * uThrust) * env;
      out.lrz = (-0.18 * checkLead + 0.22 * uThrust) * env;
      return out;
    }

    // Left-Click Alternating Wide-Arc Figure-8 Slash:
    // Uses wy + wx + ry to lay the blade shaft diagonally across the slash plane (~105 deg sweep across crosshair!)
    const uWind = ease(p, 0.0, 0.13);
    const uSlash = ease(p, 0.11, 0.34);
    const uOvershoot = Math.sin(ease(p, 0.3, 0.55) * Math.PI);
    const uRecover = ease(p, 0.47, 1.0);
    const env = 1 - uRecover;

    const arcBow = Math.sin(uSlash * Math.PI);
    const leftSlashLag = ease(p, 0.15, 0.42) * (1 - ease(p, 0.5, 1.0));

    if (dir > 0) {
      // FOREHAND DIAGONAL CLEAVE (High-Right chamber -> wide 108-deg diagonal cleave -> Low-Left finish)
      out.px = (lerp(0.115 * uWind, -0.385, uSlash) - 0.032 * uOvershoot) * env;
      out.py = (lerp(0.125 * uWind, -0.095, uSlash) + 0.042 * arcBow - 0.02 * uOvershoot) * env;
      out.pz = (lerp(0.055 * uWind, -0.035, uSlash) - 0.145 * arcBow) * env;

      out.rx = lerp(0.18 * uWind, -0.22, uSlash) * env;
      out.ry = (lerp(-0.38 * uWind, 0.86, uSlash) + 0.09 * uOvershoot) * env;
      out.rz = lerp(-0.24 * uWind, 0.52, uSlash) * env;

      // Pitch blade forward (-wx) & whip tip across wy (-0.48 -> +0.92) with pronated edge (+wz)!
      out.wx = (lerp(-0.08 * uWind, -0.68, uSlash) - 0.08 * uOvershoot) * env;
      out.wy = (lerp(-0.48 * uWind, 0.92, uSlash) + 0.1 * uOvershoot) * env;
      out.wz = lerp(0.95 * uWind, 1.18, uSlash) * env;

      out.lpx = 0.024 * uWind * (1 - uSlash) - 0.095 * leftSlashLag;
      out.lpy = 0.02 * uWind * (1 - uSlash) - 0.072 * leftSlashLag;
      out.lpz = -0.02 * uWind * (1 - uSlash) + 0.065 * leftSlashLag;
      out.lrx = -0.15 * leftSlashLag;
      out.lry = -0.26 * leftSlashLag;
      out.lrz = 0.22 * leftSlashLag;
    } else {
      // BACKHAND REVERSE RIP (Low-Left cross-body chamber -> supinated 105-deg upward rip -> High-Right finish)
      out.px = (lerp(-0.345 * uWind, 0.145, uSlash) + 0.028 * uOvershoot) * env;
      out.py = (lerp(-0.075 * uWind, 0.125, uSlash) + 0.038 * arcBow + 0.02 * uOvershoot) * env;
      out.pz = (lerp(-0.025 * uWind, -0.025, uSlash) - 0.155 * arcBow) * env;

      out.rx = lerp(-0.16 * uWind, 0.22, uSlash) * env;
      out.ry = (lerp(0.76 * uWind, -0.54, uSlash) - 0.08 * uOvershoot) * env;
      out.rz = lerp(0.42 * uWind, -0.44, uSlash) * env;

      // Lay blade horizontally across chest (wx -0.64, wy +0.88) & whip outward to wy -0.68 with supinated edge!
      out.wx = (lerp(-0.64 * uWind, -0.28, uSlash) + 0.05 * uOvershoot) * env;
      out.wy = (lerp(0.88 * uWind, -0.68, uSlash) - 0.09 * uOvershoot) * env;
      out.wz = lerp(-1.82 * uWind, -1.96, uSlash) * env;

      out.lpx = -0.065 * uWind * (1 - uSlash) + 0.058 * leftSlashLag;
      out.lpy = -0.048 * uWind * (1 - uSlash) + 0.048 * leftSlashLag;
      out.lpz = 0.038 * uWind * (1 - uSlash) - 0.048 * leftSlashLag;
      out.lrx = 0.18 * leftSlashLag;
      out.lry = 0.26 * leftSlashLag;
      out.lrz = -0.18 * leftSlashLag;
    }

    return out;
  }

  private sampleDaggerBladeEdgeInRig(
    pose: DaggerPoseChannels,
    baseArmPos: { x: number; y: number; z: number },
    baseArmRot: { x: number; y: number; z: number },
    outGuard: THREE.Vector3,
    outTip: THREE.Vector3
  ): void {
    this.tmpArmEuler.set(
      baseArmRot.x + pose.rx,
      baseArmRot.y + pose.ry,
      baseArmRot.z + pose.rz
    );
    this.tmpArmMat.makeRotationFromEuler(this.tmpArmEuler);
    this.tmpArmMat.setPosition(
      baseArmPos.x + pose.px,
      baseArmPos.y + pose.py,
      baseArmPos.z + pose.pz
    );

    this.tmpWristEuler.set(0.74 + pose.wx, 0.32 + pose.wy, 0.26 + pose.wz);
    this.tmpWristMat.makeRotationFromEuler(this.tmpWristEuler);
    this.tmpWristMat.setPosition(-0.004, -0.018, -0.054);
    this.tmpArmMat.multiply(this.tmpWristMat);

    // Guard cutting heel (0, -0.016, -0.055) & Tanto tip (0, 0.012, -0.332) including daggerGroup z=+0.022 offset
    outGuard.set(0, -0.016, -0.052).applyMatrix4(this.tmpArmMat);
    outTip.set(0, 0.012, -0.332).applyMatrix4(this.tmpArmMat);
  }

  public update(
    arsenal: ArsenalState,
    physics: PlayerPhysicsState,
    wantsAds: boolean,
    timeSec: number,
    dt: number
  ): void {
    const isDagger = arsenal.activeWeapon === "dagger";
    const canAds =
      wantsAds &&
      !isDagger &&
      arsenal.reloadTimer <= 0 &&
      arsenal.meleeAnim <= 0 &&
      arsenal.shieldTimer <= 0 &&
      !physics.sprinting;
    const targetAds = canAds ? 1 : 0;
    // Critically damped SmoothDamp ADS transition (~0.095s like How to Fish Weapon.HandleAiming)
    const adsOmega = 21;
    const adsExp = Math.exp(-adsOmega * dt);
    const adsDiff = this.adsBlend - targetAds;
    const adsTemp = (this.adsVel + adsOmega * adsDiff) * dt;
    this.adsVel = (this.adsVel - adsOmega * adsTemp) * adsExp;
    this.adsBlend = THREE.MathUtils.clamp(targetAds + (adsDiff + adsTemp) * adsExp, 0, 1);

    // Weapon draw/switch spring when switching slots (PlayerToolMovement._itemDrawStartPos)
    if (arsenal.activeWeapon !== this.lastWeapon) {
      this.lastWeapon = arsenal.activeWeapon;
      this.equipPos = 1;
      this.equipVel = -2.2;
    }
    const eqStiff = 185;
    const eqDamp = 22;
    this.equipVel += (-eqStiff * this.equipPos - eqDamp * this.equipVel) * dt;
    this.equipPos += this.equipVel * dt;

    // Vertical fall/jump inertia lag (PlayerToolMovement._fallPos)
    const targetFall = THREE.MathUtils.clamp(-physics.vel.y * 0.0036, -0.032, 0.032);
    this.fallVel += (140 * (targetFall - this.fallPos) - 18 * this.fallVel) * dt;
    this.fallPos += this.fallVel * dt;

    // 2nd-Order Hooke's Spring-Damper Recoil Solver (stiffer in ADS via AdsRecoilSpringMulti)
    const posK = 220 * (1 + this.adsBlend * 0.48);
    const posD = 24 * (1 + this.adsBlend * 0.35);
    advanceRecoil(this.springPos, this.springVel, posK, posD, dt);
    const rotK = 245 * (1 + this.adsBlend * 0.52);
    const rotD = 25 * (1 + this.adsBlend * 0.38);
    advanceRecoil(this.springRot, this.springRotVel, rotK, rotD, dt);

    // Active weapon visibility
    this.rifleGroup.visible = arsenal.activeWeapon === "rifle";
    this.scatterGroup.visible = arsenal.activeWeapon === "special" && arsenal.specialKind === "scatter";
    this.pulseGroup.visible = arsenal.activeWeapon === "special" && arsenal.specialKind === "pulse";
    this.rocketGroup.visible = arsenal.activeWeapon === "rocket";
    this.daggerGroup.visible = isDagger;

    // Decay weapon look sway
    this.swayX += (0 - this.swayX) * Math.min(1, dt * 11);
    this.swayY += (0 - this.swayY) * Math.min(1, dt * 11);

    // Idle breathing + walk/sprint figure-8 bobbing (suppressed cleanly in ADS!)
    const hipWeight = 1 - this.adsBlend * 0.9;
    const breathX = Math.cos(timeSec * 1.7) * (isDagger ? 0.0042 : 0.0025) * hipWeight;
    const breathY = Math.sin(timeSec * 3.4) * (isDagger ? 0.0048 : 0.0032) * hipWeight;
    const bobScale = isDagger ? 1.25 : 1;
    const bobX = Math.cos(physics.bobPhase) * 0.014 * bobScale * physics.bobAmount * hipWeight;
    const bobY = Math.abs(Math.sin(physics.bobPhase)) * -0.016 * bobScale * physics.bobAmount * hipWeight;

    // Hipfire vs dead-center ADS optical alignment (centered rig origin when holding Dagger!)
    const hipX = isDagger ? 0 : 0.21;
    const hipY = isDagger ? 0 : -0.2;
    const hipZ = isDagger ? 0 : -0.12;
    const adsX = 0;
    const adsY = -ViewmodelController.SIGHT_Y;
    const adsZ = arsenal.activeWeapon === "special" && arsenal.specialKind === "pulse" ? 0.09 : 0.055;

    let posX =
      THREE.MathUtils.lerp(hipX, adsX, this.adsBlend) +
      breathX +
      bobX +
      this.swayX * hipWeight +
      this.springPos.x;
    let posY =
      THREE.MathUtils.lerp(hipY, adsY, this.adsBlend) +
      breathY +
      bobY +
      this.swayY * hipWeight +
      this.fallPos * hipWeight -
      this.equipPos * 0.17 +
      this.springPos.y;
    let posZ =
      THREE.MathUtils.lerp(hipZ, adsZ, this.adsBlend) +
      this.springPos.z +
      (isDagger ? 0 : arsenal.recoilKick * 0.014) +
      this.equipPos * 0.05;

    let rotX = this.springRot.x + (isDagger ? 0 : arsenal.recoilKick * 0.025) - this.equipPos * 0.36;
    let rotY = (1 - this.adsBlend) * (isDagger ? 0 : 0.03) + this.springRot.y;
    let rotZ = this.swayX * -1.45 * hipWeight + this.springRot.z - this.equipPos * 0.18;

    // Tactical Sprint high-ready / nimble CQC rush pose
    if (physics.sprinting && arsenal.reloadTimer <= 0 && arsenal.daggerTimer <= 0) {
      if (isDagger) {
        posY -= 0.012;
        rotX += 0.08;
        rotZ -= 0.08;
      } else {
        posX -= 0.06;
        posY -= 0.035;
        rotX -= 0.18;
        rotY += 0.48;
        rotZ -= 0.24;
      }
    }

    // Tactical Slide cant
    if (physics.slideTimer > 0) {
      rotZ += 0.32;
      posY -= 0.03;
    }

    // Default operator hands (overridden cleanly when holding Dagger or Reloading)
    this.rightHandGroup.position.set(0.032, -0.088, -0.055);
    this.rightHandGroup.rotation.set(0.24, -0.08, -0.12);
    this.leftHandGroup.position.set(-0.048, -0.042, -0.44);
    this.leftHandGroup.rotation.set(0.32, -0.46, -0.16);
    this.daggerWristPivot.rotation.set(0.74, 0.32, 0.26);

    // Solve dagger impact rebound spring & combo-chain residual decay
    const stepDt = Math.min(dt, 0.033);
    this.daggerReboundVel += (-260 * this.daggerRebound - 24 * this.daggerReboundVel) * stepDt;
    this.daggerRebound += this.daggerReboundVel * stepDt;
    const carryDecay = Math.exp(-dt * 24);
    for (const k of Object.keys(this.chainCarryPose) as (keyof DaggerPoseChannels)[]) {
      this.chainCarryPose[k] *= carryDecay;
    }

    // Detect combo restart mid-swing so chained slashes blend with zero discontinuity
    if (isDagger && arsenal.daggerTimer > this.prevDaggerTimer + 0.02) {
      for (const k of Object.keys(this.curDaggerPose) as (keyof DaggerPoseChannels)[]) {
        this.chainCarryPose[k] = this.curDaggerPose[k];
      }
    }
    this.prevDaggerTimer = isDagger ? arsenal.daggerTimer : 0;

    // Equippable Tactical Dagger Two-Hand Choreography & Exact Blade-Edge Swept Ribbon
    this.bladeRibbonMesh.visible = false;
    this.pierceStreakMesh.visible = false;
    if (isDagger) {
      // Sleek 45-deg CQC guard framed cleanly above the bottom-right HUD box
      const sprintingCqc = physics.sprinting && arsenal.daggerTimer <= 0;
      const baseArmPos = {
        x: 0.195 + (sprintingCqc ? -0.03 : 0),
        y: -0.148 + (sprintingCqc ? 0.02 : 0),
        z: -0.355
      };
      const baseArmRot = {
        x: 0.26 + (sprintingCqc ? 0.14 : 0),
        y: 0.28 + (sprintingCqc ? 0.2 : 0),
        z: -0.34 - (sprintingCqc ? 0.2 : 0)
      };

      let targetPose = zeroDaggerPose();
      if (arsenal.daggerTimer > 0 && arsenal.daggerDuration > 0) {
        const p = THREE.MathUtils.clamp(1 - arsenal.daggerTimer / arsenal.daggerDuration, 0, 1);
        targetPose = this.evaluateDaggerAttackPose(p, arsenal.daggerHeavy, arsenal.daggerCombo);

        const ease = THREE.MathUtils.smoothstep;
        if (arsenal.daggerHeavy) {
          // Viper pierce speed cone during explosive forward thrust (p in 0.16..0.40)
          const streakAlpha = ease(p, 0.16, 0.23) * (1 - ease(p, 0.29, 0.42));
          if (streakAlpha > 0.02) {
            this.pierceStreakMesh.visible = true;
            this.pierceStreakMesh.position.set(0.015, -0.03, -0.56 - ease(p, 0.16, 0.33) * 0.18);
            this.pierceStreakMesh.rotation.set(0.02, 0.03, p * 9);
            (this.pierceStreakMesh.material as THREE.MeshBasicMaterial).opacity = streakAlpha * 0.48;
          }
        } else {
          // Exact 3D swept blade-edge ribbon sampled directly along [p, p - 0.105]
          const ribbonAlpha = ease(p, 0.12, 0.19) * (1 - ease(p, 0.31, 0.44));
          if (ribbonAlpha > 0.02) {
            const attr = this.bladeRibbonMesh.geometry.getAttribute("position") as THREE.BufferAttribute;
            for (let s = 0; s < RIBBON_SLICES; s++) {
              const sp = THREE.MathUtils.clamp(p - s * 0.015, 0, 1);
              const slicePose =
                s === 0
                  ? targetPose
                  : this.evaluateDaggerAttackPose(sp, false, arsenal.daggerCombo);
              this.sampleDaggerBladeEdgeInRig(
                slicePose,
                baseArmPos,
                baseArmRot,
                this.tmpVecA,
                this.tmpVecB
              );
              // Ribbon spans outer 65% of blade toward tip for a sleek, razor-sharp wake
              const innerX = THREE.MathUtils.lerp(this.tmpVecA.x, this.tmpVecB.x, 0.35);
              const innerY = THREE.MathUtils.lerp(this.tmpVecA.y, this.tmpVecB.y, 0.35);
              const innerZ = THREE.MathUtils.lerp(this.tmpVecA.z, this.tmpVecB.z, 0.35);
              attr.setXYZ(s * 2, innerX, innerY, innerZ);
              attr.setXYZ(s * 2 + 1, this.tmpVecB.x, this.tmpVecB.y, this.tmpVecB.z);
            }
            attr.needsUpdate = true;
            this.bladeRibbonMesh.visible = true;
            (this.bladeRibbonMesh.material as THREE.MeshBasicMaterial).opacity = ribbonAlpha * 0.72;
          }
        }
      }

      for (const k of Object.keys(this.curDaggerPose) as (keyof DaggerPoseChannels)[]) {
        this.curDaggerPose[k] = targetPose[k] + this.chainCarryPose[k];
      }

      const dp = this.curDaggerPose;
      const reb = this.daggerRebound;
      this.rightHandGroup.position.set(
        baseArmPos.x + dp.px + reb * 0.022,
        baseArmPos.y + dp.py - reb * 0.015,
        baseArmPos.z + dp.pz + reb * 0.068
      );
      this.rightHandGroup.rotation.set(
        baseArmRot.x + dp.rx + reb * 0.24,
        baseArmRot.y + dp.ry,
        baseArmRot.z + dp.rz
      );
      this.daggerWristPivot.rotation.set(
        0.74 + dp.wx + reb * 0.36,
        0.32 + dp.wy,
        0.26 + dp.wz
      );

      this.leftHandGroup.position.set(
        -0.185 + (sprintingCqc ? 0.025 : 0) + dp.lpx,
        -0.185 + (sprintingCqc ? 0.03 : 0) + dp.lpy,
        -0.37 + dp.lpz
      );
      this.leftHandGroup.rotation.set(
        0.46 + (sprintingCqc ? 0.18 : 0) + dp.lrx,
        -0.56 + dp.lry,
        0.24 + dp.lrz
      );
    }

    // [T] Weapon Inspect Flourish (spins dagger around palm grip pivot!)
    if (arsenal.inspectTimer > 0 && arsenal.reloadTimer <= 0 && arsenal.daggerTimer <= 0) {
      const ip = 1 - arsenal.inspectTimer / 1.35;
      const ease = THREE.MathUtils.smoothstep;
      const showLeft = ease(ip, 0, 0.24) * (1 - ease(ip, 0.48, 0.66));
      const showRight = ease(ip, 0.5, 0.7) * (1 - ease(ip, 0.84, 1));
      if (isDagger) {
        const spin = ease(ip, 0.08, 0.62) * Math.PI * 2;
        this.rightHandGroup.position.x -= 0.065 * (showLeft + showRight);
        this.rightHandGroup.position.y += 0.055 * (showLeft + showRight);
        this.rightHandGroup.rotation.y += 0.42 * showLeft - 0.48 * showRight;
        this.daggerWristPivot.rotation.x += spin;
        this.leftHandGroup.position.y -= 0.045 * (showLeft + showRight);
      } else {
        posX -= 0.085 * showLeft + 0.035 * showRight;
        posY += 0.065 * (showLeft + showRight);
        posZ -= 0.045 * (showLeft + showRight);
        rotX += 0.14 * showLeft + 0.08 * showRight;
        rotY += 0.62 * showLeft - 0.44 * showRight;
        rotZ += 0.46 * showLeft - 0.52 * showRight;
      }
    }

    this.rifleMagGroup.visible = true;
    this.rifleMagGroup.position.set(0, -0.055, -0.278);
    this.rifleMagGroup.rotation.set(0, 0, 0);
    this.fallingMag.visible = false;
    this.rifleBolt.position.z = -0.225 + arsenal.recoilKick * 0.04;
    this.supportFingers.rotation.z = 0;
    if (this.rifleGroup.visible && arsenal.reloadTimer > 0) {
      const phase = 1 - arsenal.reloadTimer / arsenal.reloadDuration;
      const ease = THREE.MathUtils.smoothstep;
      const empty = arsenal.magAmmo === 0;
      // Give the empty version a longer silhouette read before a more decisive return.
      const t = phase + (empty ? 0.044 : -0.018) * Math.sin(2 * Math.PI * phase);
      const present = ease(t, 0, 0.24) * (1 - ease(t, 0.75, 1));
      const seat = ease(t, 0.64, 0.73) * (1 - ease(t, 0.73, 0.84));
      const lead = Math.sin(Math.PI * ease(t, 0, 0.16));
      const turn = Math.sin(Math.PI * ease(t, 0.15, 0.72));
      const settle = Math.sin(2 * Math.PI * ease(t, 0.73, 1)) * (1 - ease(t, 0.75, 1));
      // Lift the silhouette clear of the bottom HUD, then absorb the seating beat in the wrist.
      posX -= 0.125 * present;
      posY += 0.153 * present + 0.014 * seat - 0.016 * lead;
      posZ -= 0.224 * present + 0.016 * turn;
      rotX += 0.09 * present - 0.035 * seat + (empty ? 0.065 : 0.034) * settle;
      rotY += 0.69 * present + 0.16 * turn;
      rotZ += 0.20 * present + 0.12 * turn - 0.085 * seat - 0.08 * lead;

      // The outgoing prop and its replacement follow separate screen-space arcs.
      this.fallingMag.visible = t >= 0.21 && t < 0.65;
      if (this.fallingMag.visible) {
        const drop = (t - 0.21) / 0.44;
        this.fallingMag.position.set(0.15 * drop, -0.055 - 0.18 * drop - 0.86 * drop * drop, -0.278 + 0.06 * drop);
        this.fallingMag.rotation.set(0.64 * drop, -0.34 * drop, -0.92 * drop);
      }
      this.rifleMagGroup.visible = t < 0.21 || t >= 0.37;
      const incoming = 1 - ease(t, 0.37, 0.72);
      const sweep = Math.sin(Math.PI * incoming);
      if (t >= 0.37) {
        this.rifleMagGroup.position.x = -0.22 * incoming - 0.06 * sweep;
        this.rifleMagGroup.position.y -= 0.48 * incoming * incoming + 0.09 * incoming;
        this.rifleMagGroup.position.z += 0.115 * incoming + 0.045 * sweep;
        this.rifleMagGroup.rotation.set(0.18 * sweep, -0.42 * sweep, -0.48 * incoming);
      }

      const reach = ease(t, 0.02, 0.21) * (1 - ease(t, 0.75, 0.98));
      // Match both the position and the velocity of the incoming prop at the handoff.
      const carry = t < 0.37 ? ease(t, 0.21, 0.37) : incoming;
      this.leftHandGroup.position.x += reach * (0.024 - 0.22 * carry - 0.06 * sweep);
      this.leftHandGroup.position.y -= reach * (0.061 + 0.48 * carry * carry + 0.09 * carry);
      this.leftHandGroup.position.z += reach * (0.20 + 0.115 * carry + 0.045 * sweep);
      this.leftHandGroup.rotation.x += 0.22 * reach;
      this.leftHandGroup.rotation.y += (0.54 - 0.42 * sweep) * reach;
      this.leftHandGroup.rotation.z += (0.22 - 0.48 * carry) * reach;
      const release = Math.sin(Math.PI * ease(t, 0.015, 0.21));
      const recover = Math.sin(Math.PI * ease(t, 0.73, 0.98));
      this.supportFingers.rotation.z = -0.73 * release - 0.86 * recover;
      this.rifleBolt.position.z += 0.04 * ease(t, 0.74, 0.81) * (1 - ease(t, 0.81, 0.86));
    }

    // Lower gun slightly when knife or shield is active
    if (arsenal.meleeAnim > 0 || arsenal.shieldTimer > 0) {
      posY -= 0.18;
    }

    this.rig.position.set(posX, posY, posZ);
    this.rig.rotation.set(rotX, rotY, rotZ);

    // Muzzle flash
    this.flashTimer = Math.max(0, this.flashTimer - dt);
    this.muzzleFlash.visible = this.flashTimer > 0;

    // Quick Tactical Knife Slash Arc ([V]/[E] with anticipation coil -> fast whip -> smooth settle)
    if (arsenal.meleeAnim > 0) {
      this.knifeGroup.visible = true;
      const t = THREE.MathUtils.clamp(1 - arsenal.meleeAnim / 0.28, 0, 1);
      const ease = THREE.MathUtils.smoothstep;
      const uWind = ease(t, 0, 0.14);
      const uCut = ease(t, 0.12, 0.44);
      const env = 1 - ease(t, 0.55, 1);
      const arcOut = Math.sin(uCut * Math.PI);
      const kx = THREE.MathUtils.lerp(0.32 * uWind, -0.34, uCut) * env;
      const ky = -0.18 + (THREE.MathUtils.lerp(0.14 * uWind, -0.08, uCut) + 0.05 * arcOut) * env;
      const kz = -0.28 - 0.19 * arcOut * env;
      this.knifeGroup.position.set(kx, ky, kz);
      this.knifeGroup.rotation.set(
        -0.25 * arcOut,
        THREE.MathUtils.lerp(-0.55 * uWind, 0.95, uCut) * env,
        THREE.MathUtils.lerp(0.95 * uWind, 1.22, uCut) * env
      );
    } else {
      this.knifeGroup.visible = false;
    }

    // CSU Emblem Tactical Shield Raise
    const shieldTarget = arsenal.shieldTimer > 0 ? 1 : 0;
    this.shieldBlend += (shieldTarget - this.shieldBlend) * Math.min(1, dt * 18);
    if (this.shieldBlend > 0.02) {
      this.shieldGroup.visible = true;
      this.shieldGroup.position.set(0, -0.78 + this.shieldBlend * 0.74, -0.48);
      this.shieldGroup.rotation.set((1 - this.shieldBlend) * 0.35, 0, 0);
    } else {
      this.shieldGroup.visible = false;
    }

    // Update ejecting brass shell casings
    for (const s of this.shells) {
      s.mesh.position.x += s.vx * dt;
      s.mesh.position.y += s.vy * dt;
      s.mesh.position.z += s.vz * dt;
      s.vy -= 9.8 * dt;
      s.mesh.rotation.x += s.rx * dt;
      s.mesh.rotation.z += s.rz * dt;
      s.life -= dt;
    }
    this.shells = this.shells.filter(s => {
      if (s.life <= 0) {
        this.scene.remove(s.mesh);
        return false;
      }
      return true;
    });
  }

  public renderOverlay(renderer: THREE.WebGLRenderer): void {
    const prevAutoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.clearDepth();
    renderer.render(this.scene, this.camera);
    renderer.autoClear = prevAutoClear;
  }
}
