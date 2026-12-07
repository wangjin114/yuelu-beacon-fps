import type {
  AABB,
  CollisionWorld,
  MoveInput,
  MovingDeck,
  PlayerPhysicsState,
  SlopeRamp,
  Vec3
} from "../types.ts";

export const STANDING_EYE_HEIGHT = 1.68;
export const CROUCH_EYE_HEIGHT = 0.96;
export const STANDING_COLLIDER_HEIGHT = 1.8;
export const CROUCH_COLLIDER_HEIGHT = 1.05;
export const PLAYER_RADIUS = 0.42;
export const GRAVITY = 18.5;
export const JUMP_VELOCITY = 7.2;
export const WALK_SPEED = 6.2;
export const SPRINT_SPEED = 9.0;
export const CROUCH_SPEED = 3.4;
export const ADS_SPEED = 3.8;
export const SLIDE_DURATION = 0.42;
export const SLIDE_SPEED = 10.8;

export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function createPlayerPhysicsState(spawn: Vec3): PlayerPhysicsState {
  return {
    pos: { ...spawn },
    vel: { x: 0, y: 0, z: 0 },
    safePos: { ...spawn },
    grounded: true,
    crouched: false,
    sprinting: false,
    slideTimer: 0,
    slideDirX: 1,
    slideDirZ: 0,
    eyeHeight: STANDING_EYE_HEIGHT,
    colliderHeight: STANDING_COLLIDER_HEIGHT,
    jumpGrace: 0.085,
    jumpBuffer: 0,
    rideId: null,
    bobPhase: 0,
    bobAmount: 0
  };
}

export function updateMovingDecks(decks: MovingDeck[], levelTime: number): void {
  for (const d of decks) {
    const prevX = d.x;
    const prevY = d.y;
    const prevZ = d.z;
    const offset = Math.sin(levelTime * d.speed + d.phase) * d.range;
    d.x = d.baseX + (d.axis === "x" ? offset : 0);
    d.y = d.baseY + (d.axis === "y" ? offset : 0);
    d.z = d.baseZ + (d.axis === "z" ? offset : 0);
    d.dx = d.x - prevX;
    d.dy = d.y - prevY;
    d.dz = d.z - prevZ;
  }
}

export function isSolidGroundAtX(x: number, gaps: [number, number][], margin = 0): boolean {
  return !gaps.some(([left, right]) => x > left - margin && x < right + margin);
}

export function getSolidRoadSpans(endX: number, gaps: [number, number][]): [number, number][] {
  let cursorX = -14;
  const spans: [number, number][] = [];
  for (const [gapStart, gapEnd] of gaps) {
    if (gapStart > cursorX + 0.05) spans.push([cursorX, gapStart]);
    cursorX = gapEnd;
  }
  if (endX + 24 > cursorX + 0.05) {
    spans.push([cursorX, endX + 24]);
  }
  return spans;
}

export function getMovingDeckBoxes(d: MovingDeck): AABB[] {
  const halfX = d.widthX * 0.5;
  const halfZ = d.widthZ * 0.5;
  const railThick = 0.18;
  const railHeight = 0.88;
  const deckSlab: AABB = {
    minX: d.x - halfX,
    maxX: d.x + halfX,
    minY: d.y - d.thickness,
    maxY: d.y,
    minZ: d.z - halfZ,
    maxZ: d.z + halfZ,
    tag: "deck",
    material: "steel"
  };

  if (d.axis === "y") {
    // Vertical cargo lift: railings on -X/+X sides so -Z/+Z catwalk docking sides stay open
    return [
      deckSlab,
      {
        minX: d.x - halfX,
        maxX: d.x - halfX + railThick,
        minY: d.y,
        maxY: d.y + railHeight,
        minZ: d.z - halfZ,
        maxZ: d.z + halfZ,
        tag: "railing",
        material: "steel"
      },
      {
        minX: d.x + halfX - railThick,
        maxX: d.x + halfX,
        minY: d.y,
        maxY: d.y + railHeight,
        minZ: d.z - halfZ,
        maxZ: d.z + halfZ,
        tag: "railing",
        material: "steel"
      }
    ];
  }

  // Horizontal ferry / gondola bridge: railings on -Z/+Z sides, -X/+X open for boarding
  return [
    deckSlab,
    {
      minX: d.x - halfX,
      maxX: d.x + halfX,
      minY: d.y,
      maxY: d.y + railHeight,
      minZ: d.z - halfZ,
      maxZ: d.z - halfZ + railThick,
      tag: "railing",
      material: "steel"
    },
    {
      minX: d.x - halfX,
      maxX: d.x + halfX,
      minY: d.y,
      maxY: d.y + railHeight,
      minZ: d.z + halfZ - railThick,
      maxZ: d.z + halfZ,
      tag: "railing",
      material: "steel"
    }
  ];
}

function resolveSlopeRampRailings(pos: Vec3, colliderHeight: number, ramps: SlopeRamp[]): void {
  for (const r of ramps) {
    if (Math.max(r.startY, r.endY) <= 1.2) continue;
    if (pos.x + PLAYER_RADIUS <= r.minX || pos.x - PLAYER_RADIUS >= r.maxX) continue;
    const t = clamp((pos.x - r.minX) / Math.max(0.01, r.maxX - r.minX), 0, 1);
    const rampY = r.startY + (r.endY - r.startY) * t;
    const railBoxes: AABB[] = [
      {
        minX: r.minX,
        maxX: r.maxX,
        minY: rampY,
        maxY: rampY + 0.94,
        minZ: r.minZ,
        maxZ: r.minZ + 0.16,
        tag: "railing"
      },
      {
        minX: r.minX,
        maxX: r.maxX,
        minY: rampY,
        maxY: rampY + 0.94,
        minZ: r.maxZ - 0.16,
        maxZ: r.maxZ,
        tag: "railing"
      }
    ];
    resolveHorizontalBoxes(pos, colliderHeight, railBoxes);
  }
}

function hasLowCeilingAbove(pos: Vec3, boxes: AABB[]): boolean {
  for (const b of boxes) {
    if (
      pos.x + PLAYER_RADIUS > b.minX &&
      pos.x - PLAYER_RADIUS < b.maxX &&
      pos.z + PLAYER_RADIUS > b.minZ &&
      pos.z - PLAYER_RADIUS < b.maxZ &&
      b.minY > pos.y + CROUCH_COLLIDER_HEIGHT - 0.05 &&
      b.minY < pos.y + STANDING_COLLIDER_HEIGHT + 0.05
    ) {
      return true;
    }
  }
  return false;
}

function resolveHorizontalBoxes(pos: Vec3, colliderHeight: number, boxes: AABB[]): void {
  const footStepLimit = pos.y + 0.38;
  const headTop = pos.y + colliderHeight;
  for (const b of boxes) {
    if (b.maxY <= footStepLimit || b.minY >= headTop) continue;
    const closestX = clamp(pos.x, b.minX, b.maxX);
    const closestZ = clamp(pos.z, b.minZ, b.maxZ);
    const dx = pos.x - closestX;
    const dz = pos.z - closestZ;
    const distSq = dx * dx + dz * dz;
    if (distSq >= PLAYER_RADIUS * PLAYER_RADIUS) continue;

    if (distSq > 1e-6) {
      const dist = Math.sqrt(distSq);
      const push = PLAYER_RADIUS - dist;
      pos.x += (dx / dist) * push;
      pos.z += (dz / dist) * push;
    } else {
      // Center inside box: push along shallowest axis
      const penLeft = Math.abs(pos.x - b.minX);
      const penRight = Math.abs(b.maxX - pos.x);
      const penNear = Math.abs(pos.z - b.minZ);
      const penFar = Math.abs(b.maxZ - pos.z);
      const minPen = Math.min(penLeft, penRight, penNear, penFar);
      if (minPen === penLeft) pos.x = b.minX - PLAYER_RADIUS;
      else if (minPen === penRight) pos.x = b.maxX + PLAYER_RADIUS;
      else if (minPen === penNear) pos.z = b.minZ - PLAYER_RADIUS;
      else pos.z = b.maxZ + PLAYER_RADIUS;
    }
  }
}

export function stepPlayerPhysics(
  state: PlayerPhysicsState,
  input: MoveInput,
  world: CollisionWorld,
  dt: number
): { fellInGap: boolean; fallX: number } {
  const halfWidthZ = world.halfWidthZ ?? 12.5;

  // 1. Inherit moving deck motion first so standing riders never slip
  if (state.rideId) {
    const riding = world.decks.find(d => d.id === state.rideId);
    if (riding) {
      state.pos.x += riding.dx;
      state.pos.y += riding.dy;
      state.pos.z += riding.dz;
    } else {
      state.rideId = null;
    }
  }

  // 2. Compute camera-relative wish direction (yaw=0 faces +X, right faces +Z)
  const fx = Math.cos(input.yaw);
  const fz = Math.sin(input.yaw);
  const rx = -Math.sin(input.yaw);
  const rz = Math.cos(input.yaw);

  let wishX = fx * input.forward + rx * input.right;
  let wishZ = fz * input.forward + rz * input.right;
  const wishLen = Math.hypot(wishX, wishZ);
  if (wishLen > 1e-4) {
    wishX /= wishLen;
    wishZ /= wishLen;
  }

  // 3. Tactical slide & crouch posture transitions
  if (
    input.crouch &&
    input.sprint &&
    !input.ads &&
    state.grounded &&
    !state.crouched &&
    state.slideTimer <= 0 &&
    wishLen > 0.1
  ) {
    state.slideTimer = SLIDE_DURATION;
    state.slideDirX = wishX;
    state.slideDirZ = wishZ;
  }

  if (state.slideTimer > 0) {
    state.slideTimer = Math.max(0, state.slideTimer - dt);
  }

  const ceilingBlocked = hasLowCeilingAbove(state.pos, world.boxes);
  state.crouched = Boolean(input.crouch || state.slideTimer > 0 || ceilingBlocked);
  state.sprinting = Boolean(
    input.sprint && !state.crouched && !input.ads && input.forward > 0.2 && wishLen > 0.1
  );

  const targetEye = state.crouched ? CROUCH_EYE_HEIGHT : STANDING_EYE_HEIGHT;
  state.eyeHeight += (targetEye - state.eyeHeight) * Math.min(1, dt * 14);
  state.colliderHeight = state.crouched ? CROUCH_COLLIDER_HEIGHT : STANDING_COLLIDER_HEIGHT;

  // 4. Horizontal displacement & AABB resolution
  let speed = WALK_SPEED;
  if (state.slideTimer > 0) {
    speed = SLIDE_SPEED * (0.55 + 0.45 * (state.slideTimer / SLIDE_DURATION));
    state.vel.x = state.slideDirX * speed;
    state.vel.z = state.slideDirZ * speed;
  } else {
    if (state.crouched) speed = CROUCH_SPEED;
    else if (input.ads) speed = ADS_SPEED;
    else if (state.sprinting) speed = SPRINT_SPEED;
    if (input.daggerEquipped && !input.ads) speed *= 1.09;
    state.vel.x = wishX * speed * Math.min(1, wishLen);
    state.vel.z = wishZ * speed * Math.min(1, wishLen);
    if (input.lungeBoost && input.lungeBoost > 0) {
      const aheadX = state.pos.x + fx * 0.95;
      if (state.rideId !== null || isSolidGroundAtX(aheadX, world.gaps, 0.35)) {
        state.vel.x += fx * input.lungeBoost;
        state.vel.z += fz * input.lungeBoost;
      }
    }
  }

  state.pos.x = clamp(state.pos.x + state.vel.x * dt, 1.0, world.barrierX);
  state.pos.z = clamp(state.pos.z + state.vel.z * dt, -halfWidthZ + 0.35, halfWidthZ - 0.35);
  resolveHorizontalBoxes(state.pos, state.colliderHeight, world.boxes);
  for (const d of world.decks) {
    resolveHorizontalBoxes(state.pos, state.colliderHeight, getMovingDeckBoxes(d));
  }
  resolveSlopeRampRailings(state.pos, state.colliderHeight, world.ramps);
  state.pos.x = clamp(state.pos.x, 1.0, world.barrierX);
  state.pos.z = clamp(state.pos.z, -halfWidthZ + 0.35, halfWidthZ - 0.35);

  // 5. Coyote time & jump buffer
  state.jumpGrace = state.grounded ? 0.085 : Math.max(0, state.jumpGrace - dt);
  state.jumpBuffer = input.jumpPressed ? 0.10 : Math.max(0, state.jumpBuffer - dt);
  if (state.jumpBuffer > 0 && state.jumpGrace > 0) {
    state.vel.y = JUMP_VELOCITY;
    state.grounded = false;
    state.rideId = null;
    state.jumpGrace = 0;
    state.jumpBuffer = 0;
    state.slideTimer = 0;
  }

  // 6. Vertical gravity & surface landing
  const oldY = state.pos.y;
  const wasGrounded = state.grounded;
  state.vel.y -= GRAVITY * dt;
  state.pos.y += state.vel.y * dt;

  // Ceiling bump check
  if (state.vel.y > 0) {
    for (const b of world.boxes) {
      if (
        state.pos.x + PLAYER_RADIUS * 0.85 > b.minX &&
        state.pos.x - PLAYER_RADIUS * 0.85 < b.maxX &&
        state.pos.z + PLAYER_RADIUS * 0.85 > b.minZ &&
        state.pos.z - PLAYER_RADIUS * 0.85 < b.maxZ &&
        oldY + state.colliderHeight <= b.minY + 0.08 &&
        state.pos.y + state.colliderHeight >= b.minY
      ) {
        state.pos.y = b.minY - state.colliderHeight;
        state.vel.y = 0;
      }
    }
  }

  let bestSupportY = -Infinity;
  let nextRideId: string | null = null;
  const snapTolerance = wasGrounded ? 0.36 : 0.08;

  if (state.vel.y <= 0.15) {
    // Base ground at Y = 0
    if (isSolidGroundAtX(state.pos.x, world.gaps) && oldY >= -0.08 && state.pos.y <= snapTolerance) {
      bestSupportY = 0;
    }

    // Sloped ramps
    for (const r of world.ramps) {
      if (
        state.pos.x >= r.minX - 0.2 &&
        state.pos.x <= r.maxX + 0.2 &&
        state.pos.z >= r.minZ - 0.25 &&
        state.pos.z <= r.maxZ + 0.25
      ) {
        const t = clamp((state.pos.x - r.minX) / Math.max(0.01, r.maxX - r.minX), 0, 1);
        const rampY = r.startY + (r.endY - r.startY) * t;
        if (oldY >= rampY - 0.45 && state.pos.y <= rampY + snapTolerance && rampY > bestSupportY) {
          bestSupportY = rampY;
          nextRideId = null;
        }
      }
    }

    // Box tops (catwalks, crates, steps)
    for (const b of world.boxes) {
      if (b.tag === "barrier") continue;
      if (
        state.pos.x >= b.minX - 0.32 &&
        state.pos.x <= b.maxX + 0.32 &&
        state.pos.z >= b.minZ - 0.32 &&
        state.pos.z <= b.maxZ + 0.32 &&
        oldY >= b.maxY - 0.38 &&
        state.pos.y <= b.maxY + snapTolerance &&
        b.maxY > bestSupportY
      ) {
        bestSupportY = b.maxY;
        nextRideId = null;
      }
    }

    // Moving ferry / lift decks
    for (const d of world.decks) {
      const halfX = d.widthX * 0.5 + 0.32;
      const halfZ = d.widthZ * 0.5 + 0.32;
      const wasRiding = state.rideId === d.id;
      if (
        Math.abs(state.pos.x - d.x) <= halfX &&
        Math.abs(state.pos.z - d.z) <= halfZ &&
        (wasRiding || oldY >= d.y - Math.max(0, d.dy) - 0.35) &&
        state.pos.y <= d.y + (wasRiding ? 0.42 : snapTolerance) &&
        d.y > bestSupportY
      ) {
        bestSupportY = d.y;
        nextRideId = d.id;
      }
    }
  }

  if (bestSupportY > -Infinity && state.pos.y <= bestSupportY + snapTolerance) {
    state.pos.y = bestSupportY;
    state.vel.y = 0;
    state.grounded = true;
    state.rideId = nextRideId;
    if (nextRideId === null && bestSupportY === 0 && isSolidGroundAtX(state.pos.x, world.gaps, 1.4)) {
      state.safePos = { x: state.pos.x, y: 0, z: state.pos.z };
    }
  } else {
    state.grounded = false;
    state.rideId = null;
  }

  // Viewmodel walk/sprint bobbing
  const horizSpeed = Math.hypot(state.vel.x, state.vel.z);
  const targetBob = state.grounded && state.slideTimer <= 0 ? clamp(horizSpeed / SPRINT_SPEED, 0, 1) : 0;
  state.bobAmount += (targetBob - state.bobAmount) * Math.min(1, dt * 10);
  if (state.bobAmount > 0.02) {
    state.bobPhase = (state.bobPhase + dt * (state.sprinting ? 14.5 : 10.2)) % (Math.PI * 2);
  }

  // 7. Chasm / river fall recovery
  if (state.pos.y < -4.5) {
    const fallX = state.pos.x;
    state.pos = { ...state.safePos };
    state.vel = { x: 0, y: 0, z: 0 };
    state.grounded = true;
    state.rideId = null;
    state.jumpGrace = 0;
    state.jumpBuffer = 0;
    state.slideTimer = 0;
    return { fellInGap: true, fallX };
  }

  return { fellInGap: false, fallX: state.pos.x };
}

export function raycastAABB(origin: Vec3, dir: Vec3, maxDist: number, box: AABB): number | null {
  let tMin = 0;
  let tMax = maxDist;

  const axes: [number, number, number, number][] = [
    [origin.x, dir.x, box.minX, box.maxX],
    [origin.y, dir.y, box.minY, box.maxY],
    [origin.z, dir.z, box.minZ, box.maxZ]
  ];

  for (const [o, d, minB, maxB] of axes) {
    if (Math.abs(d) < 1e-8) {
      if (o < minB || o > maxB) return null;
    } else {
      let t1 = (minB - o) / d;
      let t2 = (maxB - o) / d;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      tMin = Math.max(tMin, t1);
      tMax = Math.min(tMax, t2);
      if (tMin > tMax) return null;
    }
  }

  return tMin <= maxDist ? tMin : null;
}

export function raycastSlopeRamp(
  origin: Vec3,
  dir: Vec3,
  maxDist: number,
  r: SlopeRamp
): number | null {
  const spanX = Math.max(0.01, r.maxX - r.minX);
  const k = (r.endY - r.startY) / spanX;
  const shearedOrigin: Vec3 = {
    x: origin.x,
    y: origin.y - (r.startY + k * (origin.x - r.minX)),
    z: origin.z
  };
  const shearedDir: Vec3 = {
    x: dir.x,
    y: dir.y - k * dir.x,
    z: dir.z
  };

  const railH = Math.max(r.startY, r.endY) > 1.2 ? 0.94 : 0.34;
  const prisms: AABB[] = [
    { minX: r.minX, maxX: r.maxX, minY: -0.28, maxY: 0, minZ: r.minZ, maxZ: r.maxZ },
    { minX: r.minX, maxX: r.maxX, minY: 0, maxY: railH, minZ: r.minZ, maxZ: r.minZ + 0.16 },
    { minX: r.minX, maxX: r.maxX, minY: 0, maxY: railH, minZ: r.maxZ - 0.16, maxZ: r.maxZ }
  ];

  let nearest: number | null = null;
  for (const p of prisms) {
    const hit = raycastAABB(shearedOrigin, shearedDir, nearest ?? maxDist, p);
    if (hit !== null && (nearest === null || hit < nearest)) {
      nearest = hit;
    }
  }
  return nearest;
}

export function raycastWorld(
  origin: Vec3,
  dir: Vec3,
  maxDist: number,
  boxesOrWorld: AABB[] | CollisionWorld
): number | null {
  let nearest: number | null = null;
  const updateNearest = (hit: number | null): void => {
    if (hit !== null && (nearest === null || hit < nearest)) {
      nearest = hit;
    }
  };

  if (Array.isArray(boxesOrWorld)) {
    for (const b of boxesOrWorld) {
      if (b.tag === "barrier") continue;
      updateNearest(raycastAABB(origin, dir, nearest ?? maxDist, b));
    }
    return nearest;
  }

  const world = boxesOrWorld;
  const halfWidthZ = world.halfWidthZ ?? 13;

  // 1. Static cover, catwalk decks, catwalk railings & bridge side guardrails
  for (const b of world.boxes) {
    if (b.tag === "barrier") continue;
    updateNearest(raycastAABB(origin, dir, nearest ?? maxDist, b));
  }

  // 2. Solid roadway / main bridge deck spans (blocks bullets from passing through bridge floor/underside)
  for (const [x0, x1] of getSolidRoadSpans(world.endX, world.gaps)) {
    updateNearest(
      raycastAABB(origin, dir, nearest ?? maxDist, {
        minX: x0,
        maxX: x1,
        minY: -1.2,
        maxY: 0,
        minZ: -halfWidthZ - 0.6,
        maxZ: halfWidthZ + 0.6,
        tag: "deck"
      })
    );
  }

  // 3. Sloped bridge ramps & sloped ramp side railings
  for (const r of world.ramps) {
    updateNearest(raycastSlopeRamp(origin, dir, nearest ?? maxDist, r));
  }

  // 4. Live moving gondola / river ferry / cargo lift decks & their side railings
  for (const d of world.decks) {
    for (const db of getMovingDeckBoxes(d)) {
      updateNearest(raycastAABB(origin, dir, nearest ?? maxDist, db));
    }
  }

  return nearest;
}
