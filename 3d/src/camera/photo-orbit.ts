import type { Vec3 } from "../types.ts";
import { clamp } from "../physics/collision.ts";
import { lookScaleForFov } from "../render/weapon-motion.ts";

// ============================================================================
// Strictly First-Person Optical Viewfinder Photo Mode + Tactical Quick-Turn
// Zero third-person orbit offset and zero third-person avatar mesh:
// Camera stays locked to the operator's first-person eye position at all times.
// ============================================================================

export interface FirstPersonPhotoPose {
  eyePos: Vec3;
  lookDir: Vec3;
  cameraRoll: number;
  fov: number;
  showViewmodel: boolean;
  legendVisible: boolean;
}

export class FirstPersonPhotoController {
  public active = false;
  public yaw = 0;
  public pitch = 0;
  public roll = 0;
  public fov = 55;
  public showViewmodel = true;
  public legendVisible = true;

  private baseYaw = 0;
  private basePitch = 0;

  public enter(playerYaw: number, playerPitch: number): void {
    this.active = true;
    this.baseYaw = playerYaw;
    this.basePitch = playerPitch;
    this.yaw = playerYaw;
    this.pitch = clamp(playerPitch, -1.32, 1.32);
    this.roll = 0;
    this.fov = 55;
    this.showViewmodel = true;
    this.legendVisible = true;
  }

  public leave(): void {
    this.active = false;
  }

  public resetFraming(): void {
    this.yaw = this.baseYaw;
    this.pitch = clamp(this.basePitch, -1.32, 1.32);
    this.roll = 0;
    this.fov = 55;
  }

  public onMouseMove(dx: number, dy: number, sensitivity: number): void {
    if (!this.active) return;
    const zoomScale = lookScaleForFov(this.fov);
    const scale = 0.0021 * sensitivity * zoomScale;
    this.yaw += dx * scale;
    this.pitch = clamp(this.pitch - dy * scale, -1.36, 1.36);
  }

  public onWheel(deltaY: number): void {
    if (!this.active) return;
    this.fov = clamp(this.fov * Math.exp(deltaY * 0.0011), 18, 86);
  }

  public stepControls(keys: ReadonlySet<string>, dt: number): void {
    if (!this.active) return;
    const fovDir = Number(keys.has("KeyS")) - Number(keys.has("KeyW"));
    if (fovDir !== 0) {
      this.fov = clamp(this.fov + fovDir * 36 * dt, 18, 86);
    }
    const rollDir = Number(keys.has("KeyE")) - Number(keys.has("KeyQ"));
    if (rollDir !== 0) {
      this.roll = clamp(this.roll + rollDir * 0.65 * dt, -0.32, 0.32);
    }
    const turnDir =
      Number(keys.has("ArrowRight") || keys.has("KeyD")) -
      Number(keys.has("ArrowLeft") || keys.has("KeyA"));
    if (turnDir !== 0) {
      this.yaw += turnDir * 1.4 * lookScaleForFov(this.fov) * dt;
    }
    const pitchDir = Number(keys.has("ArrowUp")) - Number(keys.has("ArrowDown"));
    if (pitchDir !== 0) {
      this.pitch = clamp(this.pitch + pitchDir * 1.1 * lookScaleForFov(this.fov) * dt, -1.36, 1.36);
    }
  }

  public compose(firstPersonEyePos: Vec3): FirstPersonPhotoPose {
    const cosP = Math.cos(this.pitch);
    const lookDir: Vec3 = {
      x: cosP * Math.cos(this.yaw),
      y: Math.sin(this.pitch),
      z: cosP * Math.sin(this.yaw)
    };

    return {
      eyePos: { ...firstPersonEyePos },
      lookDir,
      cameraRoll: this.roll,
      fov: this.fov,
      showViewmodel: this.showViewmodel,
      legendVisible: this.legendVisible
    };
  }
}

export const QUICK_TURN_RADIANS = Math.PI;
export const QUICK_TURN_RATE = 12.6; // rad/s (~0.25s smooth 180° tactical snap-turn)

export function stepQuickTurn(
  remainingRadians: number,
  dt: number
): { deltaYaw: number; remaining: number } {
  if (remainingRadians <= 0 || dt <= 0) {
    return { deltaYaw: 0, remaining: Math.max(0, remainingRadians) };
  }
  const step = Math.min(remainingRadians, dt * QUICK_TURN_RATE);
  return {
    deltaYaw: step,
    remaining: Math.max(0, remainingRadians - step)
  };
}

export function partitionSimulationSubsteps(
  dt: number,
  maxSubstep = 0.017
): { steps: number; subDt: number } {
  const clamped = Math.max(0.0005, Math.min(0.055, dt));
  const steps = Math.max(1, Math.ceil(clamped / maxSubstep));
  return { steps, subDt: clamped / steps };
}
