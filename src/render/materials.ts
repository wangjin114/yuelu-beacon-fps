import * as THREE from "three";

export interface MaterialLibrary {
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
  brass: THREE.MeshStandardMaterial;
  crate: THREE.MeshStandardMaterial;
  stone: THREE.MeshStandardMaterial;
  glazedRoof: THREE.MeshStandardMaterial;
  crimsonTrim: THREE.MeshStandardMaterial;
  goldTrim: THREE.MeshStandardMaterial;
  foliageDark: THREE.MeshStandardMaterial;
  foliageMid: THREE.MeshStandardMaterial;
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

  // 1. Tactical Road Asphalt with aggregate & subtle lane wear
  const asphaltMap = trackTex(
    makeCanvasTex(
      256,
      256,
      (ctx, w, h) => {
        ctx.fillStyle = "#23282e";
        ctx.fillRect(0, 0, w, h);
        for (let i = 0; i < 2400; i++) {
          const v = 26 + Math.floor(seededNoise(i) * 28);
          ctx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
          ctx.fillRect(seededNoise(i + 9) * w, seededNoise(i + 41) * h, 2, 2);
        }
        // Subtle tire wear tracks & center dashed tactical line
        ctx.fillStyle = "rgba(18, 21, 25, 0.42)";
        ctx.fillRect(0, 56, w, 34);
        ctx.fillRect(0, 166, w, 34);
        ctx.fillStyle = "rgba(218, 178, 108, 0.55)";
        ctx.fillRect(24, 125, 92, 6);
      },
      28,
      3
    )
  );

  const asphalt = trackMat(
    new THREE.MeshStandardMaterial({
      map: asphaltMap,
      roughness: 0.68,
      metalness: 0.12
    })
  );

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

  const fabricMap = trackTex(
    makeCanvasTex(
      64,
      64,
      (ctx, w, h) => {
        ctx.fillStyle = "#2b3742";
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = "rgba(62, 78, 92, 0.45)";
        for (let y = 0; y < h; y += 4) ctx.fillRect(0, y, w, 1);
        for (let x = 0; x < w; x += 4) ctx.fillRect(x, 0, 1, h);
      },
      3,
      3
    )
  );
  const sleeveFabric = trackMat(
    new THREE.MeshStandardMaterial({
      map: fabricMap,
      bumpMap: fabricMap,
      bumpScale: 0.012,
      roughness: 0.88,
      metalness: 0.04
    })
  );

  const gloveLeather = trackMat(
    new THREE.MeshStandardMaterial({
      color: "#22272e",
      roughness: 0.62,
      metalness: 0.16
    })
  );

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

  const foliageMap = trackTex(
    makeCanvasTex(64, 64, (ctx, w, h) => {
      ctx.fillStyle = "#2c463b";
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 500; i++) {
        const g = 52 + Math.floor(seededNoise(i * 17) * 38);
        ctx.fillStyle = `rgb(${Math.floor(g * 0.62)},${g},${Math.floor(g * 0.78)})`;
        ctx.fillRect(seededNoise(i * 3) * w, seededNoise(i * 9) * h, 3, 2);
      }
    })
  );
  const foliageDark = trackMat(
    new THREE.MeshStandardMaterial({
      map: foliageMap,
      roughness: 0.9,
      metalness: 0.02
    })
  );
  const foliageMid = trackMat(
    new THREE.MeshStandardMaterial({
      map: foliageMap,
      color: "#a8cf9e",
      roughness: 0.88,
      metalness: 0.02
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
  const sharedMaterials = new Set<THREE.Material>(materials);

  return {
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
    gloveLeather,
    brass,
    crate,
    stone,
    glazedRoof,
    crimsonTrim,
    goldTrim,
    foliageDark,
    foliageMid,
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
