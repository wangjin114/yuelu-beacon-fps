import * as THREE from "three";

import { backPanel, fingerPanel, hide, instrument, ripstop } from "./operator-textiles.ts";
import asphaltUrl from "./art/aggregate.webp";
import groundUrl from "./art/forest-floor.webp";
import treeUrl from "./art/tree_small_02.webp";
import shrubUrl from "./art/shrub_02.webp";
import daylightUrl from "./art/daylight.webp";
import twilightUrl from "./art/twilight.webp";

export interface MaterialLibrary {
  enamel: THREE.MeshStandardMaterial;
  alloy: THREE.MeshStandardMaterial;
  ochre: THREE.MeshStandardMaterial;
  serial: THREE.MeshStandardMaterial;
  floor: THREE.MeshStandardMaterial;
  shade: THREE.MeshBasicMaterial;
  spill: THREE.MeshBasicMaterial;
  glow: THREE.SpriteMaterial;
  coolGlow: THREE.SpriteMaterial;
  lamp: THREE.MeshBasicMaterial;
  ice: THREE.MeshBasicMaterial;
  daylight: THREE.Texture;
  twilight: THREE.Texture;
  ground: THREE.MeshStandardMaterial;
  tree: THREE.MeshBasicMaterial;
  shrub: THREE.MeshBasicMaterial;
  asphalt: THREE.MeshStandardMaterial;
  concrete: THREE.MeshStandardMaterial;
  riverfrontFacade: THREE.MeshStandardMaterial;
  sandbag: THREE.MeshStandardMaterial;
  brick: THREE.MeshStandardMaterial;
  steel: THREE.MeshStandardMaterial;
  darkSteel: THREE.MeshStandardMaterial;
  gunmetal: THREE.MeshStandardMaterial;
  polymer: THREE.MeshStandardMaterial;
  fdeTan: THREE.MeshStandardMaterial;
  oliveArmor: THREE.MeshStandardMaterial;
  sleeveFabric: THREE.MeshStandardMaterial;
  gloveLeather: THREE.MeshStandardMaterial;
  gloveSuede: THREE.MeshStandardMaterial;
  fingerPanel: THREE.MeshStandardMaterial;
  backPanel: THREE.MeshStandardMaterial;
  fieldDial: THREE.MeshBasicMaterial;
  webbing: THREE.MeshStandardMaterial;
  brass: THREE.MeshStandardMaterial;
  crate: THREE.MeshStandardMaterial;
  stone: THREE.MeshStandardMaterial;
  glazedRoof: THREE.MeshStandardMaterial;
  crimsonTrim: THREE.MeshStandardMaterial;
  goldTrim: THREE.MeshStandardMaterial;
  bark: THREE.MeshStandardMaterial;
  water: THREE.MeshStandardMaterial;
  coolant: THREE.MeshStandardMaterial;
  hazard: THREE.MeshStandardMaterial;
  csuBadgeTex: THREE.Texture | null;
  hnuBadgeTex: THREE.Texture | null;
  sharedMaterials: ReadonlySet<THREE.Material>;
  makeLabelSprite: (text: string, color?: string, bgColor?: string, scale?: number) => THREE.Sprite;
  dispose: () => void;
}

function seededNoise(seed: number): number {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

function makeCanvasTex(
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  repeatX = 1,
  repeatY = 1,
  srgb = true
): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  draw(ctx, w, h);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createMaterialLibrary(
  schoolBadgeDataUri?: string,
  robotBadgeDataUri?: string
): MaterialLibrary {
  const textures: THREE.Texture[] = [];
  const materials: THREE.Material[] = [];

  const trackTex = <T extends THREE.Texture>(t: T): T => {
    textures.push(t);
    return t;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  const loader = new THREE.TextureLoader();
  function photograph(url: string, tile = false) {
    const map = trackTex(loader.load(url));
    map.colorSpace = THREE.SRGBColorSpace;
    if (tile) {
      map.wrapS = map.wrapT = THREE.RepeatWrapping;
      map.anisotropy = 4;
    }
    return map;
  }
  const daylight = photograph(daylightUrl), twilight = photograph(twilightUrl);
  daylight.mapping = twilight.mapping = THREE.EquirectangularReflectionMapping;
  const cutout = (url: string) => trackMat(new THREE.MeshBasicMaterial({
    map: photograph(url), side: THREE.DoubleSide, alphaTest: 0.35
  }));
  const tree = cutout(treeUrl), shrub = cutout(shrubUrl);
  const ground = trackMat(new THREE.MeshStandardMaterial({
    color: "#92a47b", map: photograph(groundUrl, true), vertexColors: true, roughness: 0.97
  }));
  const asphalt = trackMat(new THREE.MeshStandardMaterial({
    color: "#999e9f", map: photograph(asphaltUrl, true), roughness: 0.85, metalness: 0.03
  }));

  // 2. Weathered Tactical Concrete
  const concreteMap = trackTex(
    makeCanvasTex(
      128,
      128,
      (ctx, w, h) => {
        ctx.fillStyle = "#5b6268";
        ctx.fillRect(0, 0, w, h);
        for (let i = 0; i < 900; i++) {
          const shade = 75 + Math.floor(seededNoise(i + 300) * 35);
          ctx.fillStyle = `rgb(${shade},${shade + 2},${shade + 4})`;
          ctx.fillRect(seededNoise(i * 3) * w, seededNoise(i * 7) * h, 3, 2);
        }
        ctx.strokeStyle = "rgba(35, 39, 44, 0.55)";
        ctx.lineWidth = 2;
        ctx.strokeRect(1, 1, w - 2, h - 2);
        // Hazard yellow top edge band
        ctx.fillStyle = "#cfa04e";
        ctx.fillRect(0, 0, w, 6);
      },
      2,
      1
    )
  );

  const concrete = trackMat(
    new THREE.MeshStandardMaterial({
      map: concreteMap,
      bumpMap: concreteMap,
      bumpScale: 0.025,
      roughness: 0.82,
      metalness: 0.08
    })
  );

  // 3. Military Sandbag Bunker Weave
  const sandbagMap = trackTex(
    makeCanvasTex(
      128,
      128,
      (ctx, w, h) => {
        ctx.fillStyle = "#918669";
        ctx.fillRect(0, 0, w, h);
        for (let i = 0; i < w; i += 3) {
          ctx.fillStyle = "rgba(51, 43, 30, 0.18)";
          ctx.fillRect(i, 0, 1, h);
          ctx.fillStyle = "rgba(230, 214, 174, 0.21)";
          ctx.fillRect(0, i, w, 1);
        }
        for (const y of [10, h - 11]) {
          ctx.fillStyle = "#6d634d";
          ctx.fillRect(0, y - 1, w, 2);
          ctx.fillStyle = "#b7aa88";
          for (let x = 0; x < w; x += 6) ctx.fillRect(x, y, 3, 1);
        }
      },
      2,
      1
    )
  );

  const sandbag = trackMat(
    new THREE.MeshStandardMaterial({
      map: sandbagMap,
      roughness: 0.92,
      metalness: 0.02
    })
  );

  // 4. HNU Auditorium Crimson Masonry Brick
  const brickMap = trackTex(
    makeCanvasTex(
      128,
      128,
      (ctx, w, h) => {
        ctx.fillStyle = "#9c8f82";
        ctx.fillRect(0, 0, w, h);
        for (let row = 0; row < 8; row++) {
          const y = row * 16;
          const shift = (row % 2) * 16;
          for (let col = -1; col < 5; col++) {
            const x = col * 32 + shift;
            const r = 122 + Math.floor(seededNoise(row * 13 + col) * 28);
            const g = 54 + Math.floor(seededNoise(row * 7 + col) * 14);
            const b = 48 + Math.floor(seededNoise(row * 3 + col) * 12);
            ctx.fillStyle = `rgb(${r},${g},${b})`;
            ctx.fillRect(x + 1, y + 1, 30, 14);
          }
        }
      },
      2,
      2
    )
  );

  const brick = trackMat(
    new THREE.MeshStandardMaterial({
      map: brickMap,
      bumpMap: brickMap,
      bumpScale: 0.03,
      roughness: 0.78,
      metalness: 0.05
    })
  );

  // 5. Industrial Treadplate Steel
  const steelMap = trackTex(
    makeCanvasTex(
      128,
      128,
      (ctx, w, h) => {
        ctx.fillStyle = "#3f4b57";
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = "#556473";
        for (let y = 8; y < h; y += 16) {
          for (let x = 8; x < w; x += 16) {
            ctx.fillRect(x, y, 6, 2);
            ctx.fillRect(x + 2, y + 6, 2, 6);
          }
        }
        ctx.strokeStyle = "#262f38";
        ctx.lineWidth = 2;
        ctx.strokeRect(1, 1, w - 2, h - 2);
      },
      3,
      2
    )
  );

  const steel = trackMat(
    new THREE.MeshStandardMaterial({
      map: steelMap,
      bumpMap: steelMap,
      bumpScale: 0.02,
      roughness: 0.42,
      metalness: 0.38
    })
  );

  const gunmetalMap = trackTex(
    makeCanvasTex(
      128,
      64,
      (ctx, w, h) => {
        ctx.fillStyle = "#495664";
        ctx.fillRect(0, 0, w, h);
        for (let y = 0; y < h; y += 2) {
          const v = 64 + Math.floor(seededNoise(y * 19) * 26);
          ctx.fillStyle = `rgb(${v},${v + 8},${v + 16})`;
          ctx.fillRect(0, y, w, 1);
        }
        // Machined edge bevel highlight & receiver groove
        ctx.fillStyle = "#7a8c9e";
        ctx.fillRect(0, 0, w, 3);
        ctx.fillStyle = "#262e36";
        ctx.fillRect(0, h - 4, w, 4);
      },
      2,
      1
    )
  );

  const darkSteel = trackMat(
    new THREE.MeshStandardMaterial({
      color: "#3b4654",
      roughness: 0.42,
      metalness: 0.35
    })
  );

  const gunmetal = trackMat(
    new THREE.MeshStandardMaterial({
      map: gunmetalMap,
      bumpMap: gunmetalMap,
      bumpScale: 0.012,
      roughness: 0.36,
      metalness: 0.38
    })
  );

  const polymer = trackMat(
    new THREE.MeshStandardMaterial({
      color: "#2c333a",
      roughness: 0.72,
      metalness: 0.12
    })
  );

  // Tactical stippled FDE (Flat Dark Earth) polymer & combat fabric
  const fdeMap = trackTex(
    makeCanvasTex(64, 64, (ctx, w, h) => {
      ctx.fillStyle = "#8c775a";
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 420; i++) {
        const shade = 115 + Math.floor(seededNoise(i * 11) * 32);
        ctx.fillStyle = `rgb(${shade},${shade - 16},${shade - 36})`;
        ctx.fillRect(seededNoise(i * 5) * w, seededNoise(i * 13) * h, 2, 2);
      }
    })
  );
  const fdeTan = trackMat(
    new THREE.MeshStandardMaterial({
      map: fdeMap,
      bumpMap: fdeMap,
      bumpScale: 0.015,
      roughness: 0.76,
      metalness: 0.08
    })
  );

  const oliveArmor = trackMat(
    new THREE.MeshStandardMaterial({
      color: "#4a5644",
      roughness: 0.56,
      metalness: 0.28
    })
  );

  const fabricMap = trackTex(makeCanvasTex(512, 1024, ripstop));
  fabricMap.anisotropy = 8;
  const sleeveFabric = trackMat(new THREE.MeshStandardMaterial({
    map: fabricMap, bumpMap: fabricMap, bumpScale: 0.00038,
    roughness: 0.92, vertexColors: true
  }));
  const grain = trackTex(makeCanvasTex(128, 128, hide, 2, 2, false));
  grain.anisotropy = 4;
  const gloveLeather = trackMat(new THREE.MeshStandardMaterial({
    color: "#48525c", vertexColors: true, map: grain, bumpMap: grain, bumpScale: 0.00016, roughness: 0.81
  }));
  const gloveSuede = trackMat(new THREE.MeshStandardMaterial({
    color: "#455562", vertexColors: true, map: grain, bumpMap: grain, bumpScale: 0.00013, roughness: 0.63
  }));
  const glovePanel = (texture: THREE.Texture) => {
    texture.anisotropy = 8;
    return trackMat(new THREE.MeshStandardMaterial({
      map: texture, vertexColors: true, bumpMap: texture, bumpScale: 0.00021, roughness: 0.75
    }));
  };
  const fingerMaterial = glovePanel(trackTex(makeCanvasTex(96,256,fingerPanel)));
  const backMaterial = glovePanel(trackTex(makeCanvasTex(512,512,backPanel)));
  const band = trackTex(makeCanvasTex(512, 96, (ctx,w,h) => {
    ctx.fillStyle = "#2d3842"; ctx.fillRect(0,0,w,h);
    for (let x = 0; x < w; x += 3) {
      ctx.fillStyle = "#46515c"; ctx.fillRect(x,0,1.7,h);
      for (let y = 0; y < h; y += 5) {
        ctx.fillStyle = "#14191e"; ctx.fillRect(x,y + x % 2,1,2);
      }
    }
    for (const y of [15,h-17]) {
      ctx.fillStyle = "#070d12"; ctx.fillRect(0,y-2,w,5);
      ctx.fillStyle = "#94989a";
      for (let x = 0; x < w; x+=9) ctx.fillRect(x,y,6,1.8);
    }
    for (const x of [26,196,348,460]) {
      ctx.fillStyle = "#0b1019"; ctx.fillRect(x-5,11,18,h-22);
      ctx.fillStyle = "#69717b"; ctx.fillRect(x-4,11,2,h-22);
      for (let y=14; y<h-14; y+=5) {
        ctx.fillStyle = "#8c9190"; ctx.fillRect(x,y,10,2.3);
      }
    }
  }));
  band.anisotropy = 4;
  const webbing = trackMat(new THREE.MeshStandardMaterial({
    map: band, roughness: 0.9, bumpMap: band, bumpScale: 0.0003
  }));
  const fieldDial = trackMat(new THREE.MeshBasicMaterial({
    map: trackTex(makeCanvasTex(256,256,instrument))
  }));

  const crimsonTrim = trackMat(
    new THREE.MeshStandardMaterial({
      color: "#7e2b2b",
      roughness: 0.52,
      metalness: 0.14
    })
  );

  const goldTrim = trackMat(
    new THREE.MeshStandardMaterial({
      color: "#deb05b",
      roughness: 0.34,
      metalness: 0.52
    })
  );

  const bark = trackMat(
    new THREE.MeshStandardMaterial({
      color: "#4a382c",
      roughness: 0.94,
      metalness: 0.02
    })
  );

  const brass = trackMat(
    new THREE.MeshStandardMaterial({
      color: "#f0c46c",
      emissive: "#2e1e06",
      roughness: 0.28,
      metalness: 0.44
    })
  );

  // 6. Tactical Supply Crate
  const crateMap = trackTex(
    makeCanvasTex(128, 128, (ctx, w, h) => {
      ctx.fillStyle = "#3c463b";
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = "#232922";
      ctx.lineWidth = 6;
      ctx.strokeRect(4, 4, w - 8, h - 8);
      ctx.fillStyle = "#525e4f";
      ctx.fillRect(16, 16, w - 32, h - 32);
      ctx.fillStyle = "#d9a752";
      ctx.fillRect(24, 58, w - 48, 12);
    })
  );

  const crate = trackMat(
    new THREE.MeshStandardMaterial({
      map: crateMap,
      bumpMap: crateMap,
      bumpScale: 0.025,
      roughness: 0.68,
      metalness: 0.25
    })
  );

  const stone = trackMat(
    new THREE.MeshStandardMaterial({
      color: "#7a756c",
      roughness: 0.85,
      metalness: 0.06
    })
  );

  const glazedRoof = trackMat(
    new THREE.MeshStandardMaterial({
      color: "#27584d",
      roughness: 0.36,
      metalness: 0.24
    })
  );

  const water = trackMat(
    new THREE.MeshStandardMaterial({
      color: "#1c4252",
      roughness: 0.16,
      metalness: 0.82
    })
  );

  const coolant = trackMat(
    new THREE.MeshStandardMaterial({
      color: "#c85a2b",
      emissive: "#8a2f12",
      emissiveIntensity: 0.75,
      roughness: 0.28,
      metalness: 0.3
    })
  );

  const hazardMap = trackTex(
    makeCanvasTex(
      128,
      32,
      (ctx, w, h) => {
        ctx.fillStyle = "#1b2026";
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = "#eab04e";
        for (let x = -32; x < w + 32; x += 32) {
          ctx.beginPath();
          ctx.moveTo(x, h);
          ctx.lineTo(x + 16, 0);
          ctx.lineTo(x + 30, 0);
          ctx.lineTo(x + 14, h);
          ctx.closePath();
          ctx.fill();
        }
      },
      4,
      1
    )
  );

  const hazard = trackMat(
    new THREE.MeshStandardMaterial({
      map: hazardMap,
      emissive: "#3b2a0c",
      roughness: 0.5,
      metalness: 0.4
    })
  );

  let csuBadgeTex: THREE.Texture | null = null;
  if (schoolBadgeDataUri) {
    const img = new Image();
    img.src = schoolBadgeDataUri;
    const tex = new THREE.Texture(img);
    tex.colorSpace = THREE.SRGBColorSpace;
    img.onload = () => {
      tex.needsUpdate = true;
    };
    csuBadgeTex = trackTex(tex);
  }

  let hnuBadgeTex: THREE.Texture | null = null;
  if (robotBadgeDataUri) {
    const img = new Image();
    img.src = robotBadgeDataUri;
    const tex = new THREE.Texture(img);
    tex.colorSpace = THREE.SRGBColorSpace;
    img.onload = () => {
      tex.needsUpdate = true;
    };
    hnuBadgeTex = trackTex(tex);
  }

  function makeLabelSprite(
    text: string,
    color = "#ffe8c2",
    bgColor = "rgba(12, 22, 30, 0.86)",
    scale = 1
  ): THREE.Sprite {
    const canvas = document.createElement("canvas");
    canvas.width = 512;
    canvas.height = 96;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = bgColor;
    ctx.fillRect(8, 12, 496, 72);
    ctx.strokeStyle = color;
    ctx.lineWidth = 4;
    ctx.strokeRect(8, 12, 496, 72);
    ctx.font = 'bold 34px "Microsoft YaHei", system-ui, sans-serif';
    ctx.fillStyle = color;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, 256, 49);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const spriteMat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
    spriteMat.userData = { disposableLabel: true };
    const sprite = new THREE.Sprite(spriteMat);
    sprite.scale.set(4.6 * scale, 0.86 * scale, 1);
    return sprite;
  }

  const facadeMap = trackTex(makeCanvasTex(128, 128, ctx => {
    ctx.fillStyle = "#47525b";
    ctx.fillRect(0, 0, 128, 128);
    const glazing = ["#374954", "#5a6d77", "#75898a", "#c7b28d", "#d2ba90"];
    for (let floor = 0; floor < 6; floor++) {
      const y = 8 + floor * 19;
      ctx.fillStyle = "#788385";
      ctx.fillRect(0, y + 13, 128, 2);
      for (let bay = 0; bay < 5; bay++) {
        const shade = Math.floor(seededNoise(floor * 31 + bay * 7) ** 1.6 * glazing.length);
        ctx.fillStyle = glazing[shade];
        ctx.fillRect(4 + bay * 25, y, 20, 10);
        ctx.fillStyle = "#536067";
        ctx.fillRect(14 + bay * 25, y, 1, 10);
      }
    }
  }));
  const riverfrontFacade = trackMat(new THREE.MeshStandardMaterial({
    map: facadeMap, emissiveMap: facadeMap, emissive: "#c6d1dd", emissiveIntensity: 0.48,
    roughness: 0.84
  }));
  // One deterministic height field drives both fine surface normals and wear.
  // Linear data maps stay separate from the sRGB paint and printed markings.
  const size = 256;
  const height = new Float32Array(size * size);
  const surface = new Uint8Array(size * size * 4);
  const normal = new Uint8Array(surface.length);
  const paint = new Uint8Array(surface.length);
  for (let i = 0; i < height.length; i++) {
    const grain = seededNoise(i + 3);
    height[i] = 0.12 * grain + 0.06 * seededNoise(Math.floor(i / size));
    if (grain > 0.999) {
      const length = 3 + Math.floor(26 * seededNoise(i));
      for (let j = 0; j < length; j++) height[(i - j + height.length) % height.length] -= 0.15;
    }
  }
  for (let i = 0; i < height.length; i++) {
    const offset = i * 4, x = i % size, row = i - x;
    const dx = height[row + (x + size - 1) % size] - height[row + (x + 1) % size];
    const dy = height[(i + height.length - size) % height.length] - height[(i + size) % height.length];
    const worn = height[i] < 0;
    normal.set([128 + dx * 105, 128 + dy * 105, 255, 255], offset);
    surface.set([255, worn ? 98 : 160 + 92 * seededNoise(i + 2), worn ? 255 : 175, 255], offset);
    const c = worn ? 184 : 216 + Math.floor(36 * seededNoise(i + 9));
    paint.set([c, c, c, 255], offset);
  }
  function surfaceMap(pixels: Uint8Array<ArrayBuffer>) {
    const map = trackTex(new THREE.DataTexture(pixels, size, size));
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.generateMipmaps = true;
    map.minFilter = THREE.LinearMipmapLinearFilter;
    map.magFilter = THREE.LinearFilter;
    map.needsUpdate = true;
    return map;
  }
  const grainMap = surfaceMap(paint);
  grainMap.colorSpace = THREE.SRGBColorSpace;
  const normalMap = surfaceMap(normal), finish = surfaceMap(surface);
  function coatedMetal(color: string, metalness: number, roughness: number) {
    return trackMat(new THREE.MeshStandardMaterial({
      color, metalness, roughness, map: grainMap, normalMap,
      roughnessMap: finish, metalnessMap: finish
    }));
  }
  const enamel = coatedMetal("#bcc3b9", 0.38, 0.55);
  const alloy = coatedMetal("#8296a2", 0.72, 0.47);
  const ochre = coatedMetal("#ff982e", 0.42, 0.54);
  const serialMap = trackTex(makeCanvasTex(512, 256, ctx => {
    ctx.fillStyle = "#15242b";
    ctx.fillRect(0, 0, 512, 256);
    ctx.fillStyle = "#f7a63a";
    ctx.fillRect(20, 22, 12, 212);
    ctx.fillStyle = "#e8ecdc";
    ctx.font = "bold 96px Arial";
    ctx.fillText("YL / 07", 52, 115);
    ctx.font = "bold 32px Microsoft YaHei, sans-serif";
    ctx.fillText("岳 麓  ·  信 标 工 程", 55, 166);
    for (let x = 55; x < 477; x += 7) ctx.fillRect(x, 196, 1 + Math.floor(seededNoise(x) * 5), 35);
    ctx.fillStyle = "#f7a63a";
    for (let i = 0; i < 3; i++) ctx.fillRect(406 + i * 27, 96 - 26 * i, 17, 20 + 26 * i);
  }));
  serialMap.anisotropy = 4;
  const serial = trackMat(new THREE.MeshStandardMaterial({ map: serialMap, roughness: 0.68 }));
  // Soft additive light and occlusion share a radial falloff, with no new shadow passes.
  const falloff = trackTex(makeCanvasTex(128, 128, ctx => {
    const fade = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    fade.addColorStop(0, "#fff");
    fade.addColorStop(0.23, "rgba(255,255,255,0.63)");
    fade.addColorStop(0.65, "rgba(255,255,255,0.12)");
    fade.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = fade;
    ctx.fillRect(0, 0, 128, 128);
  }));
  const shade = trackMat(new THREE.MeshBasicMaterial({
    map: falloff, color: "#060b10", transparent: true, depthWrite: false, opacity: 0.86
  }));
  const spill = trackMat(new THREE.MeshBasicMaterial({
    map: falloff, color: "#ffd298", transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending, opacity: 0.36
  }));
  const glow = trackMat(new THREE.SpriteMaterial({
    map: falloff, color: "#ffab54", transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending, opacity: 0.68
  }));
  const coolGlow = trackMat(glow.clone());
  coolGlow.color.set("#71d7ff");
  const lamp = trackMat(new THREE.MeshBasicMaterial({ color: "#ffd397", toneMapped: false }));
  const ice = trackMat(new THREE.MeshBasicMaterial({ color: "#a4efff", toneMapped: false }));

  // Square service plates with recessed joints, seams and paint rubbed away in the traffic lanes.
  const plateMap = trackTex(makeCanvasTex(768, 768, (ctx, w, h) => {
    ctx.fillStyle = "#121c23";
    ctx.fillRect(0, 0, w, h);
    for (let row = 0; row < 4; row++) for (let col = 0; col < 4; col++) {
      const x = col * 192, y = row * 192;
      ctx.fillStyle = ["#444f58", "#46515a", "#3d4a54"][(col + row * 2) % 3];
      ctx.fillRect(x + 2, y + 2, 188, 188);
      ctx.fillStyle = "#657077";
      ctx.fillRect(x + 3, y + 2, 186, 2);
      ctx.fillRect(x + 2, y + 4, 2, 184);
      ctx.fillStyle = "#18262d";
      for (const i of [12, 180]) for (const j of [12, 180]) {
        ctx.beginPath(); ctx.arc(x + i, y + j, 3.3, 0, Math.PI * 2); ctx.fill();
      }
      if (col === 0) {
        ctx.fillRect(x + 56, y + 6, 80, 180);
        ctx.fillStyle = "#52616b";
        for (let j = 0; j < 14; j++) ctx.fillRect(x + 56, y + 10 + 12 * j, 80, 5);
      }
    }
    for (let i = 1; i <= 18000; i++) {
      ctx.fillStyle = i % 2 ? "rgba(4,10,12,.19)" : "rgba(207,222,224,.12)";
      ctx.fillRect(seededNoise(i) * w, seededNoise(i + 37) * h, 1.4, i % 47 ? 1.5 : 18);
    }
  }));
  plateMap.anisotropy = 8;
  const floor = trackMat(new THREE.MeshStandardMaterial({
    map: plateMap, bumpMap: plateMap, bumpScale: 0.038, roughness: 0.55, metalness: 0.38,
    color: "#90a6af", envMapIntensity: 0.24
  }));
  const waveMap = trackTex(makeCanvasTex(256, 256, (ctx, w, h) => {
    const pixels = ctx.createImageData(w, h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const u = x * 2 * Math.PI / w, v = y * 2 * Math.PI / h;
      const ripple = 125 + 52 * Math.sin(13 * v + 4 * Math.sin(2 * u + v))
        + 32 * Math.cos(6 * u - 19 * v + 2 * Math.cos(5 * u)) + 26 * Math.sin(47 * v + 7 * u);
      pixels.data.set([ripple, ripple, ripple, 255], (y * w + x) * 4);
    }
    ctx.putImageData(pixels, 0, 0);
  }, 22, 13, false));
  water.bumpMap = waveMap;
  water.bumpScale = 0.16;
  water.roughness = 0.23;
  water.metalness = 0.54;
  water.color.set("#386876");
  asphalt.bumpMap = asphalt.map;
  asphalt.bumpScale = 0.042;
  asphalt.roughnessMap = finish;
  asphalt.roughness = 0.91;
  for (const surface of [gunmetal, darkSteel, oliveArmor, polymer, goldTrim]) {
    surface.normalMap = normalMap;
    surface.normalScale.setScalar(0.6);
    surface.roughnessMap = finish;
  }
  const sharedMaterials = new Set<THREE.Material>(materials);

  return {
    enamel, alloy, ochre, serial,
    floor, shade, spill, glow, coolGlow, lamp, ice,
    daylight, twilight, tree, shrub, ground,
    asphalt,
    concrete,
    riverfrontFacade,
    sandbag,
    brick,
    steel,
    darkSteel,
    gunmetal,
    polymer,
    fdeTan,
    oliveArmor,
    sleeveFabric,
    gloveLeather, gloveSuede, fieldDial, webbing,
    fingerPanel: fingerMaterial, backPanel: backMaterial,
    brass,
    crate,
    stone,
    glazedRoof,
    crimsonTrim,
    goldTrim,
    bark,
    water,
    coolant,
    hazard,
    csuBadgeTex,
    hnuBadgeTex,
    sharedMaterials,
    makeLabelSprite,
    dispose() {
      textures.forEach(t => t.dispose());
      materials.forEach(m => m.dispose());
    }
  };
}
