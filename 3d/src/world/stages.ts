import type { AABB, CollisionWorld, MovingDeck, SlopeRamp, StageConfig } from "../types.ts";
import { getSolidRoadSpans } from "../physics/collision.ts";

function coverRow(x: number, zCenter: number, widthZ = 3.2, height = 1.18, material: AABB["material"] = "concrete"): AABB {
  return {
    minX: x - 0.45,
    maxX: x + 0.45,
    minY: 0,
    maxY: height,
    minZ: zCenter - widthZ * 0.5,
    maxZ: zCenter + widthZ * 0.5,
    tag: "cover",
    material
  };
}

function supplyCrate(x: number, z: number, size = 1.4, height = 1.25): AABB {
  return {
    minX: x - size * 0.5,
    maxX: x + size * 0.5,
    minY: 0,
    maxY: height,
    minZ: z - size * 0.5,
    maxZ: z + size * 0.5,
    tag: "crate",
    material: "crate"
  };
}

function catwalkDeck(minX: number, maxX: number, topY: number, minZ: number, maxZ: number, material: AABB["material"] = "steel"): AABB {
  return {
    minX,
    maxX,
    minY: topY - 0.35,
    maxY: topY,
    minZ,
    maxZ,
    tag: "catwalk",
    material
  };
}

function pillar(x: number, z: number, height = 4.6, halfSize = 0.65, material: AABB["material"] = "brick"): AABB {
  return {
    minX: x - halfSize,
    maxX: x + halfSize,
    minY: 0,
    maxY: height,
    minZ: z - halfSize,
    maxZ: z + halfSize,
    tag: "pillar",
    material
  };
}

function jumpRamp(startX: number, length = 3.2, minZ = -3.4, maxZ = 3.4, endY = 0.85, material: SlopeRamp["material"] = "steel"): SlopeRamp {
  return {
    minX: startX - length,
    maxX: startX,
    minZ,
    maxZ,
    startY: 0,
    endY,
    material
  };
}

export const STAGES: StageConfig[] = [
  // =========================================================================
  // STAGE 1: 岳麓山道 (CSU Stadium -> Mountain Walkway -> HNU Auditorium)
  // =========================================================================
  {
    index: 0,
    name: "岳麓山道",
    theme: "mountain",
    clearBonus: 500,
    goalX: 264,
    endX: 282,
    barrierX: 246,
    halfWidthZ: 13,
    gaps: [],
    sections: [
      { x: 0, spawnX: 6.5, ammoFloor: 62, name: "中南鸟巢", hint: "右键全息开镜点射标靶 · 沿岳麓山道追踪异常广播" },
      { x: 83, spawnX: 85, ammoFloor: 52, name: "检修栈道", hint: "按 C 蹲在掩体后可避弹 · 看到红外低位锁定请立即转移" },
      { x: 176, spawnX: 178, ammoFloor: 63, name: "湖大大礼堂", hint: "履带破门机亮红灯会冲撞 · 等前舱打开露出绿核再集火" }
    ],
    boxes: [
      coverRow(16, -3.5, 3.4, 1.15, "sandbag"),
      coverRow(16, 3.8, 3.4, 1.15, "sandbag"),
      supplyCrate(31, -2.2),
      coverRow(42, 2.6, 3.8, 1.18, "concrete"),
      coverRow(58, -3.2, 3.8, 1.18, "concrete"),
      pillar(74, -5.5, 4.2, 0.7, "concrete"),
      pillar(74, 5.5, 4.2, 0.7, "concrete"),
      // Elevated walkway overlook along Z = -8.5..-4.5
      catwalkDeck(96, 146, 2.6, -9.5, -4.8, "steel"),
      coverRow(98, 2.8, 4.0, 1.18, "sandbag"),
      coverRow(118, -1.2, 3.6, 1.18, "concrete"),
      supplyCrate(134, 3.6),
      coverRow(154, -2.8, 4.0, 1.18, "concrete"),
      // HNU Auditorium courtyard colonnade & cover
      pillar(188, -6.5, 5.5, 0.75, "brick"),
      pillar(188, 6.5, 5.5, 0.75, "brick"),
      coverRow(194, -3.4, 3.2, 1.18, "sandbag"),
      coverRow(194, 3.4, 3.2, 1.18, "sandbag"),
      coverRow(212, 0, 3.6, 1.18, "concrete"),
      pillar(232, -7.2, 5.5, 0.75, "brick"),
      pillar(232, 7.2, 5.5, 0.75, "brick")
    ],
    ramps: [
      { minX: 88, maxX: 96, minZ: -9.2, maxZ: -5.2, startY: 0, endY: 2.6, material: "stone" },
      { minX: 146, maxX: 154, minZ: -9.2, maxZ: -5.2, startY: 2.6, endY: 0, material: "stone" }
    ],
    decks: [],
    encounters: [
      { type: "target", x: 22, y: 1.1, z: -2.2, hp: 2 },
      { type: "target", x: 24, y: 1.1, z: 2.4, hp: 2 },
      { type: "walker", x: 37, y: 0, z: 1.8, hp: 3 },
      { type: "drone", x: 48, y: 3.4, z: -2.4, hp: 2 },
      { type: "walker", x: 62, y: 0, z: -2.0, hp: 3 },
      { type: "drone", x: 73, y: 3.6, z: 2.5, hp: 3 },
      { type: "walker", x: 96, y: 0, z: 2.2, hp: 3 },
      { type: "drone", x: 108, y: 3.8, z: -1.5, hp: 3 },
      { type: "walker", x: 122, y: 0, z: -1.8, hp: 3 },
      { type: "walker", x: 135, y: 0, z: 2.6, hp: 4 },
      { type: "drone", x: 144, y: 4.1, z: 0.8, hp: 3 },
      { type: "walker", x: 156, y: 0, z: -2.5, hp: 4 },
      { type: "drone", x: 166, y: 3.7, z: 2.2, hp: 3 },
      { type: "walker", x: 190, y: 0, z: -2.4, hp: 4 },
      { type: "drone", x: 200, y: 3.8, z: 2.4, hp: 3 },
      { type: "boss", x: 226, y: 0, z: 0, hp: 22 }
    ],
    supplies: [
      { x: 50, y: 0.5, z: -3.5, type: "ammo", amount: 14 },
      { x: 81, y: 0.5, z: 2.5, type: "ammo", amount: 12 },
      { x: 102, y: 0.5, z: 3.5, type: "ammo", amount: 16 },
      { x: 118, y: 3.1, z: -7.1, type: "shield" },
      { x: 138, y: 0.5, z: -2.8, type: "ammo", amount: 14 },
      { x: 160, y: 0.5, z: 3.4, type: "shield" },
      { x: 184, y: 0.5, z: 0, type: "ammo", amount: 14 },
      { x: 202, y: 0.5, z: -4.2, type: "shield" },
      { x: 205, y: 0.5, z: 4.2, type: "ammo", amount: 20 },
      { x: 235, y: 0.5, z: -4.8, type: "ammo", amount: 14 }
    ],
    gear: [],
    boss: { name: "履带破门机", score: 500, minX: 204, maxX: 242 },
    threat: {
      speed: 0.88,
      rate: 0.79,
      proneDelay: 1.6,
      walkerRange: 26,
      droneRange: 32,
      walkerSpread: [0],
      droneSpread: [0]
    }
  },

  // =========================================================================
  // STAGE 2: 夜班检修厂 (Unloading -> Armory Catwalk -> Main Assembly Bay)
  // =========================================================================
  {
    index: 1,
    name: "夜班检修厂",
    theme: "factory",
    clearBonus: 1000,
    goalX: 258,
    endX: 276,
    barrierX: 243,
    halfWidthZ: 13,
    gaps: [
      [39, 43.8],
      [112, 117.2],
      [153, 158.2]
    ],
    sections: [
      { x: 0, spawnX: 6.5, ammoFloor: 64, name: "卸货区", hint: "利用斜坡冲刺跨越冷却检修沟 · 前往装备仓" },
      { x: 74, spawnX: 76.5, ammoFloor: 62, name: "装备仓", hint: "拾取单发火箭筒与校徽战术盾 · 火箭近距离爆炸会伤到自己" },
      { x: 170, spawnX: 172.5, ammoFloor: 72, name: "总装线", hint: "按空格跳过回收巨臂的橙色环形贴地波 · 等双爪收回打核心" }
    ],
    boxes: [
      coverRow(18, -3.2, 3.6, 1.18, "concrete"),
      supplyCrate(27, 3.0),
      coverRow(52, 2.8, 3.8, 1.18, "concrete"),
      // Armory 2nd floor catwalk along Z = 5..9.5
      catwalkDeck(84, 124, 2.5, 4.8, 9.6, "steel"),
      coverRow(88, -2.8, 3.8, 1.18, "sandbag"),
      supplyCrate(102, -3.6),
      coverRow(129, 2.4, 3.8, 1.18, "concrete"),
      coverRow(144, -2.6, 3.8, 1.18, "concrete"),
      pillar(178, -6.8, 5.5, 0.8, "steel"),
      pillar(178, 6.8, 5.5, 0.8, "steel"),
      coverRow(186, -4.0, 3.4, 1.18, "concrete"),
      coverRow(186, 4.0, 3.4, 1.18, "concrete"),
      coverRow(202, 0, 3.2, 1.18, "sandbag")
    ],
    ramps: [
      jumpRamp(39, 3.4, -4.5, 4.5, 0.75),
      { minX: 77, maxX: 84, minZ: 5.2, maxZ: 9.2, startY: 0, endY: 2.5, material: "steel" },
      { minX: 124, maxX: 131, minZ: 5.2, maxZ: 9.2, startY: 2.5, endY: 0, material: "steel" },
      jumpRamp(112, 3.4, -4.8, 2.5, 0.8),
      jumpRamp(153, 3.4, -4.5, 4.5, 0.8)
    ],
    decks: [
      {
        id: "factory-lift-1",
        baseX: 104,
        baseY: 1.35,
        baseZ: 2.2,
        widthX: 3.6,
        widthZ: 3.2,
        thickness: 0.35,
        axis: "y",
        range: 1.15,
        speed: 1.35,
        phase: 0
      }
    ],
    encounters: [
      { type: "walker", x: 22, y: 0, z: -2.0, hp: 4 },
      { type: "drone", x: 32, y: 3.5, z: 2.4, hp: 3 },
      { type: "walker", x: 52, y: 0, z: 2.0, hp: 4 },
      { type: "drone", x: 62, y: 3.9, z: -2.2, hp: 4 },
      { type: "walker", x: 69, y: 0, z: 1.5, hp: 4 },
      { type: "drone", x: 89, y: 3.7, z: -2.0, hp: 4 },
      { type: "walker", x: 97, y: 0, z: -1.8, hp: 4 },
      { type: "drone", x: 105, y: 3.8, z: 1.5, hp: 4 },
      { type: "walker", x: 126, y: 0, z: -2.2, hp: 4 },
      { type: "drone", x: 134, y: 3.9, z: 2.5, hp: 4 },
      { type: "walker", x: 145, y: 0, z: 2.0, hp: 5 },
      { type: "drone", x: 149, y: 4.0, z: -2.5, hp: 4 },
      { type: "walker", x: 165, y: 0, z: -1.8, hp: 5 },
      { type: "walker", x: 181, y: 0, z: 2.5, hp: 4 },
      { type: "drone", x: 188, y: 3.9, z: -2.4, hp: 4 },
      { type: "walker", x: 194, y: 0, z: -2.2, hp: 5 },
      { type: "boss", x: 218, y: 0, z: 0, hp: 31 }
    ],
    supplies: [
      { x: 34, y: 0.5, z: -3.2, type: "ammo", amount: 14 },
      { x: 46, y: 0.5, z: 3.0, type: "shield" },
      { x: 59, y: 0.5, z: -2.8, type: "ammo", amount: 14 },
      { x: 91, y: 0.5, z: -3.6, type: "ammo", amount: 12 },
      { x: 120, y: 3.0, z: 7.2, type: "ammo", amount: 18 },
      { x: 133, y: 0.5, z: -3.4, type: "shield" },
      { x: 146, y: 0.5, z: 3.4, type: "ammo", amount: 15 },
      { x: 177, y: 0.5, z: 0, type: "ammo", amount: 14 },
      { x: 196, y: 0.5, z: -4.5, type: "shield" },
      { x: 200, y: 0.5, z: 4.5, type: "ammo", amount: 18 },
      { x: 236, y: 0.5, z: 0, type: "ammo", amount: 12 }
    ],
    special: { kind: "scatter", label: "电弧散射霰弹枪", short: "散射", color: "#ffc880" },
    gear: [
      { x: 64, y: 0.6, z: 2.8, type: "weapon", amount: 9 },
      { x: 86, y: 3.1, z: 7.2, type: "rocket", amount: 1 },
      { x: 108, y: 3.1, z: 7.2, type: "guard" }
    ],
    boss: { name: "回收巨臂", score: 750, minX: 206, maxX: 236 },
    threat: {
      speed: 1.06,
      rate: 1.105,
      proneDelay: 1.35,
      walkerRange: 28,
      droneRange: 34,
      walkerSpread: [0],
      droneSpread: [-0.065, 0.065]
    }
  },

  // =========================================================================
  // STAGE 3: 山脊控制站 (Mountain Slope -> Gondola Chasm -> Helipad Ring)
  // =========================================================================
  {
    index: 2,
    name: "山脊控制站",
    theme: "ridge",
    clearBonus: 1500,
    goalX: 274,
    endX: 292,
    barrierX: 260,
    halfWidthZ: 13,
    gaps: [
      [34, 38.8],
      [78, 97],
      [133, 149],
      [179, 184]
    ],
    sections: [
      { x: 0, spawnX: 6.5, ammoFloor: 71, name: "山腰坡道", hint: "推进至山脊控制台 · 拾取贯穿脉冲步枪可击穿多台敌机" },
      { x: 60, spawnX: 62.5, ammoFloor: 70, name: "悬空栈桥", hint: "登上大型工业横移缆车过谷 · 接近对岸时稳步跃下" },
      { x: 162, spawnX: 164.5, ammoFloor: 80, name: "控制站外环", hint: "悬浮指挥机会空中横移扫射 · 等它降落悬停时集火核心" }
    ],
    boxes: [
      coverRow(17, -2.8, 3.6, 1.18, "concrete"),
      coverRow(26, 3.0, 3.6, 1.18, "sandbag"),
      coverRow(48, -2.6, 3.8, 1.18, "concrete"),
      supplyCrate(68, 3.2),
      coverRow(106, -3.0, 3.8, 1.18, "concrete"),
      coverRow(118, 2.8, 3.8, 1.18, "sandbag"),
      catwalkDeck(154, 174, 2.4, -9.4, -4.8, "steel"),
      coverRow(192, -3.5, 3.8, 1.18, "concrete"),
      coverRow(192, 3.5, 3.8, 1.18, "concrete"),
      pillar(206, -6.5, 5.0, 0.75, "steel"),
      pillar(206, 6.5, 5.0, 0.75, "steel"),
      coverRow(214, 0, 3.6, 1.18, "sandbag")
    ],
    ramps: [
      jumpRamp(34, 3.4, -4.5, 4.5, 0.8),
      { minX: 149, maxX: 154, minZ: -9.0, maxZ: -5.2, startY: 0, endY: 2.4, material: "steel" },
      { minX: 174, maxX: 178.5, minZ: -9.0, maxZ: -5.2, startY: 2.4, endY: 0, material: "steel" },
      jumpRamp(179, 3.4, -3.8, 4.5, 0.8)
    ],
    decks: [
      {
        id: "ridge-gondola-1",
        baseX: 87.5,
        baseY: 0.15,
        baseZ: 0,
        widthX: 7.4,
        widthZ: 5.8,
        thickness: 0.55,
        axis: "x",
        range: 6.2,
        speed: 0.95,
        phase: -1.57
      },
      {
        id: "ridge-gondola-2",
        baseX: 141,
        baseY: 0.25,
        baseZ: 0,
        widthX: 7.4,
        widthZ: 5.8,
        thickness: 0.55,
        axis: "x",
        range: 5.0,
        speed: 1.05,
        phase: 0
      }
    ],
    encounters: [
      { type: "walker", x: 21, y: 0, z: -2.0, hp: 5 },
      { type: "drone", x: 28, y: 3.8, z: 2.2, hp: 4 },
      { type: "walker", x: 45, y: 0, z: 2.0, hp: 5 },
      { type: "drone", x: 54, y: 3.9, z: -2.2, hp: 5 },
      { type: "walker", x: 66, y: 0, z: -1.8, hp: 6 },
      { type: "drone", x: 72, y: 3.7, z: 2.4, hp: 5 },
      { type: "walker", x: 105, y: 0, z: 2.0, hp: 5 },
      { type: "drone", x: 112, y: 4.1, z: -2.0, hp: 5 },
      { type: "walker", x: 120, y: 0, z: -2.2, hp: 6 },
      { type: "drone", x: 127, y: 3.8, z: 2.2, hp: 5 },
      { type: "drone", x: 142, y: 4.2, z: -3.2, hp: 5 },
      { type: "walker", x: 158, y: 0, z: 2.2, hp: 5 },
      { type: "walker", x: 170, y: 0, z: -1.6, hp: 6 },
      { type: "drone", x: 189, y: 4.0, z: -2.5, hp: 5 },
      { type: "walker", x: 198, y: 0, z: 2.4, hp: 6 },
      { type: "drone", x: 204, y: 4.3, z: 2.2, hp: 5 },
      { type: "walker", x: 209, y: 0, z: -2.2, hp: 5 },
      { type: "boss", x: 234, y: 3.6, z: 0, hp: 44 }
    ],
    supplies: [
      { x: 30, y: 0.5, z: -3.2, type: "ammo", amount: 14 },
      { x: 42, y: 0.5, z: 3.2, type: "shield" },
      { x: 52, y: 0.5, z: 2.8, type: "ammo", amount: 16 },
      { x: 74, y: 0.5, z: -3.2, type: "shield" },
      { x: 102, y: 0.5, z: -3.4, type: "shield" },
      { x: 104, y: 0.5, z: 3.4, type: "ammo", amount: 17 },
      { x: 125, y: 0.5, z: -3.0, type: "ammo", amount: 18 },
      { x: 156, y: 0.5, z: 3.2, type: "ammo", amount: 16 },
      { x: 164, y: 2.9, z: -7.1, type: "shield" },
      { x: 195, y: 0.5, z: 0, type: "shield" },
      { x: 203, y: 0.5, z: -4.2, type: "ammo", amount: 19 },
      { x: 211, y: 0.5, z: 4.2, type: "ammo", amount: 16 },
      { x: 254, y: 0.5, z: 0, type: "ammo", amount: 12 }
    ],
    special: { kind: "pulse", label: "贯穿电磁脉冲步枪", short: "脉冲", color: "#b0d9ff" },
    gear: [
      { x: 64, y: 0.6, z: 3.0, type: "weapon", amount: 9 },
      { x: 160, y: 2.9, z: -7.1, type: "slow", amount: 12 }
    ],
    boss: { name: "悬浮指挥机", score: 1000, minX: 216, maxX: 250 },
    threat: {
      speed: 1.2,
      rate: 1.28,
      proneDelay: 1.05,
      walkerRange: 30,
      droneRange: 36,
      walkerSpread: [-0.075, 0.075],
      droneSpread: [-0.08, 0.08]
    }
  },

  // =========================================================================
  // STAGE 4: 湘江终局 (Riverbank -> Pontoon Ferry & Warden -> Ceasefire Tower)
  // =========================================================================
  {
    index: 3,
    name: "湘江终局",
    theme: "river",
    clearBonus: 2000,
    goalX: 282,
    endX: 300,
    barrierX: 267,
    halfWidthZ: 13,
    gaps: [
      [39, 43.8],
      [89, 108],
      [156, 173],
      [197, 202]
    ],
    sections: [
      { x: 0, spawnX: 6.5, ammoFloor: 73, name: "江岸晨雾", hint: "护送停火信号渡过湘江 · 利用掩体推进并跨越水道" },
      { x: 80, spawnX: 82.5, ammoFloor: 77, name: "双层浮桥", hint: "乘渡船过江 · 涡翼巡卫布设的能量球可用点射或 V 键近战刀清除" },
      { x: 152, spawnX: 153.5, ammoFloor: 76, name: "货台闸门", hint: "检查点已保存 · 搭乘机动渡台跨越主航道" },
      { x: 215, spawnX: 217.5, ammoFloor: 82, name: "江岸阵地", hint: "清理江岸阵地守军并拾取战术盾 · 前方进入停火塔决战" },
      { x: 234, spawnX: 235.5, ammoFloor: 88, name: "停火塔", hint: "橙色贴地波跳起 · 粉色中位激光蹲下 · 散热露核时全力输出" }
    ],
    boxes: [
      coverRow(18, -3.0, 3.6, 1.18, "sandbag"),
      coverRow(28, 3.0, 3.6, 1.18, "concrete"),
      coverRow(54, -2.8, 3.8, 1.18, "concrete"),
      coverRow(68, 2.8, 3.8, 1.18, "sandbag"),
      // Upper pontoon deck before Bridge Warden
      catwalkDeck(114, 134, 2.4, 4.8, 9.4, "steel"),
      coverRow(120, -3.2, 3.8, 1.18, "concrete"),
      coverRow(136, 0, 3.6, 1.18, "sandbag"),
      coverRow(182, -3.0, 3.8, 1.18, "concrete"),
      coverRow(190, 3.0, 3.8, 1.18, "sandbag"),
      coverRow(222, -3.6, 3.6, 1.18, "concrete"),
      coverRow(222, 3.6, 3.6, 1.18, "concrete"),
      // Ceasefire Tower arena flanking pillars (open center lanes so player can jump/crouch waves cleanly)
      pillar(240, -8.5, 5.2, 0.75, "concrete"),
      pillar(240, 8.5, 5.2, 0.75, "concrete")
    ],
    ramps: [
      jumpRamp(39, 3.4, -4.5, 4.5, 0.8),
      { minX: 109, maxX: 114, minZ: 5.2, maxZ: 9.0, startY: 0, endY: 2.4, material: "steel" },
      { minX: 134, maxX: 139, minZ: 5.2, maxZ: 9.0, startY: 2.4, endY: 0, material: "steel" },
      jumpRamp(197, 3.4, -4.5, 4.5, 0.8)
    ],
    decks: [
      {
        id: "river-ferry-1",
        baseX: 98.5,
        baseY: 0.15,
        baseZ: 0,
        widthX: 7.6,
        widthZ: 6.0,
        thickness: 0.55,
        axis: "x",
        range: 6.2,
        speed: 0.95,
        phase: -1.55
      },
      {
        id: "river-ferry-2",
        baseX: 164.5,
        baseY: 0.2,
        baseZ: 0,
        widthX: 7.6,
        widthZ: 6.0,
        thickness: 0.55,
        axis: "x",
        range: 5.4,
        speed: 1.05,
        phase: 0
      }
    ],
    encounters: [
      { type: "walker", x: 20, y: 0, z: -2.0, hp: 5 },
      { type: "drone", x: 30, y: 3.7, z: 2.2, hp: 5 },
      { type: "walker", x: 48, y: 0, z: 2.0, hp: 5 },
      { type: "drone", x: 56, y: 3.8, z: -2.4, hp: 5 },
      { type: "walker", x: 65, y: 0, z: -2.0, hp: 6 },
      { type: "drone", x: 74, y: 3.9, z: 2.2, hp: 5 },
      { type: "drone", x: 98, y: 4.1, z: -3.2, hp: 5 },
      { type: "walker", x: 114, y: 0, z: -2.2, hp: 5 },
      { type: "drone", x: 122, y: 3.8, z: 1.5, hp: 5 },
      { type: "walker", x: 132, y: 0, z: -1.8, hp: 6 },
      { type: "warden", x: 143, y: 3.3, z: 0, hp: 30 },
      { type: "drone", x: 165, y: 4.1, z: 2.8, hp: 6 },
      { type: "walker", x: 181, y: 0, z: -2.2, hp: 5 },
      { type: "drone", x: 188, y: 3.9, z: 2.2, hp: 5 },
      { type: "walker", x: 207, y: 0, z: 2.0, hp: 5 },
      { type: "drone", x: 223, y: 3.9, z: -2.5, hp: 6 },
      { type: "walker", x: 227, y: 0, z: 2.5, hp: 6 },
      { type: "boss", x: 256, y: 0, z: 0, hp: 61 }
    ],
    supplies: [
      { x: 35, y: 0.5, z: -3.2, type: "ammo", amount: 15 },
      { x: 46, y: 0.5, z: 3.2, type: "shield" },
      { x: 60, y: 0.5, z: -3.0, type: "ammo", amount: 17 },
      { x: 112, y: 0.5, z: -3.4, type: "ammo", amount: 19 },
      { x: 124, y: 2.9, z: 7.1, type: "shield" },
      { x: 128, y: 0.5, z: -3.2, type: "ammo", amount: 12 },
      { x: 149, y: 0.5, z: 3.0, type: "ammo", amount: 16 },
      { x: 178, y: 0.5, z: -3.4, type: "shield" },
      { x: 192, y: 0.5, z: 3.4, type: "ammo", amount: 18 },
      { x: 220, y: 0.5, z: -4.2, type: "shield" },
      { x: 231, y: 0.5, z: 4.2, type: "ammo", amount: 22 },
      { x: 263, y: 0.5, z: 0, type: "ammo", amount: 12 }
    ],
    special: { kind: "pulse", label: "桥面电磁脉冲枪", short: "脉冲", color: "#a5eee7" },
    gear: [
      { x: 122, y: 2.9, z: 7.1, type: "weapon", amount: 10 },
      { x: 218, y: 0.6, z: 0, type: "guard" }
    ],
    warden: { score: 600, barrierX: 151 },
    boss: { name: "双塔守卫", score: 1250, minX: 246, maxX: 264 },
    threat: {
      speed: 1.31,
      rate: 1.49,
      proneDelay: 0.8,
      walkerRange: 32,
      droneRange: 38,
      walkerSpread: [-0.09, 0.09],
      droneSpread: [-0.08, 0.08],
      eliteDroneSpread: [-0.12, 0, 0.12]
    }
  }
];

export function instantiateMovingDecks(stage: StageConfig): MovingDeck[] {
  return stage.decks.map(d => ({
    ...d,
    x: d.baseX,
    y: d.baseY,
    z: d.baseZ,
    dx: 0,
    dy: 0,
    dz: 0
  }));
}

export function buildStageCollisionWorld(
  stage: StageConfig,
  wardenDone: boolean,
  bossDone: boolean,
  decks?: MovingDeck[]
): CollisionWorld {
  const limitX =
    stage.warden && !wardenDone
      ? stage.warden.barrierX
      : bossDone
        ? stage.goalX + 3.5
        : stage.barrierX;

  const activeDecks = decks ?? instantiateMovingDecks(stage);
  const generatedRailings: AABB[] = [];

  // 1. Main bridge / roadway left & right W-beam guardrails + concrete curbs
  for (const [x0, x1] of getSolidRoadSpans(stage.endX, stage.gaps)) {
    for (const side of [-1, 1]) {
      const centerZ = side * (stage.halfWidthZ + 0.25);
      generatedRailings.push({
        minX: x0,
        maxX: x1,
        minY: 0,
        maxY: 0.96,
        minZ: centerZ - 0.29,
        maxZ: centerZ + 0.29,
        tag: "railing",
        material: "steel"
      });
    }
  }

  // 2. Elevated 2nd-floor bridge / catwalk inner & outer railings (with lift-docking gateway)
  for (const b of stage.boxes) {
    if (b.tag !== "catwalk") continue;
    const railThick = 0.18;
    const railTop = b.maxY + 0.98;
    const outerMinZ = b.minZ < 0 ? b.minZ : b.maxZ - railThick;
    const innerMinZ = b.minZ < 0 ? b.maxZ - railThick : b.minZ;

    // Outer railing runs full catwalk span
    generatedRailings.push({
      minX: b.minX,
      maxX: b.maxX,
      minY: b.maxY,
      maxY: railTop,
      minZ: outerMinZ,
      maxZ: outerMinZ + railThick,
      tag: "railing",
      material: "steel"
    });

    // Check if a vertical cargo lift (axis === "y") docks along the inner edge
    const dockingLift = activeDecks.find(
      d => d.axis === "y" && d.baseX > b.minX && d.baseX < b.maxX
    );
    if (dockingLift) {
      const gateMinX = dockingLift.baseX - dockingLift.widthX * 0.5 - 0.35;
      const gateMaxX = dockingLift.baseX + dockingLift.widthX * 0.5 + 0.35;
      if (gateMinX > b.minX + 0.2) {
        generatedRailings.push({
          minX: b.minX,
          maxX: gateMinX,
          minY: b.maxY,
          maxY: railTop,
          minZ: innerMinZ,
          maxZ: innerMinZ + railThick,
          tag: "railing",
          material: "steel"
        });
      }
      if (b.maxX > gateMaxX + 0.2) {
        generatedRailings.push({
          minX: gateMaxX,
          maxX: b.maxX,
          minY: b.maxY,
          maxY: railTop,
          minZ: innerMinZ,
          maxZ: innerMinZ + railThick,
          tag: "railing",
          material: "steel"
        });
      }
    } else {
      generatedRailings.push({
        minX: b.minX,
        maxX: b.maxX,
        minY: b.maxY,
        maxY: railTop,
        minZ: innerMinZ,
        maxZ: innerMinZ + railThick,
        tag: "railing",
        material: "steel"
      });
    }
  }

  return {
    endX: stage.endX,
    barrierX: limitX,
    halfWidthZ: stage.halfWidthZ,
    gaps: stage.gaps,
    boxes: [...stage.boxes, ...generatedRailings],
    ramps: stage.ramps,
    decks: activeDecks
  };
}
