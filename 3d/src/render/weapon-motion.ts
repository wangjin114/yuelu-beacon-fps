import type { Vec3 } from "../types.ts";

export const HIP_FOV = 75;
const hipHalfAngleTangent = Math.tan(HIP_FOV * Math.PI / 360);

// Match pointer travel near the reticle to the camera projection during zoom.
export function lookScaleForFov(fov: number): number {
  return Math.tan(fov * Math.PI / 360) / hipHalfAngleTangent;
}

// Exact free response of the underdamped springs used by the rig and camera.
// Compute coefficients once for all three axes, with seconds as the time unit.
export function advanceRecoil(
  offset: Vec3, velocity: Vec3, stiffness: number, damping: number, dt: number
): void {
  const decayRate = damping / 2;
  const frequency = Math.sqrt(stiffness - decayRate * decayRate);
  const envelope = Math.exp(-decayRate * dt);
  const cosine = envelope * Math.cos(frequency * dt);
  const sineOverFrequency = envelope * Math.sin(frequency * dt) / frequency;
  const fromOffset = cosine + decayRate * sineOverFrequency;
  const fromVelocity = cosine - decayRate * sineOverFrequency;
  for (const axis of ["x", "y", "z"] as const) {
    const x = offset[axis];
    const v = velocity[axis];
    offset[axis] = fromOffset * x + sineOverFrequency * v;
    velocity[axis] = fromVelocity * v - stiffness * sineOverFrequency * x;
  }
}
