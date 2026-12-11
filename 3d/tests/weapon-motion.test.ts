import test from "node:test";
import assert from "node:assert/strict";
import { advanceRecoil, HIP_FOV, lookScaleForFov } from "../src/render/weapon-motion.ts";

test("model and camera recoil follow the same trajectory across frame rates and a missed frame", () => {
  for (const [stiffness, damping] of [[220, 24], [325.6, 32.4], [245, 25], [372.4, 34.5], [235, 22]]) {
    function sample(frames: number[]) {
      const offset = { x: 0, y: -0.02, z: 0.01 };
      const velocity = { x: 1.12, y: 0, z: -0.6 };
      for (const dt of frames) advanceRecoil(offset, velocity, stiffness, damping, dt);
      return [offset.x, offset.y, offset.z, velocity.x, velocity.y, velocity.z];
    }
    const expected = sample([0.1]);
    assert.ok(expected[0] > 0 && expected[0] < 0.112);
    for (const frames of [[0.05, 0.05], [0.01, 0.04, 0.05], ...[30, 60, 120].map(fps => Array(fps / 10).fill(1 / fps))]) {
      sample(frames).forEach((value, i) => assert.ok(Math.abs(value - expected[i]) < 1e-10));
    }
    assert.ok(sample([2]).every(value => Math.abs(value) < 1e-8));
  }
});

test("ADS mouse gain preserves reticle-center screen travel through both optic zooms", () => {
  const focalLength = (fov: number) => 1 / Math.tan(fov * Math.PI / 360);
  assert.equal(lookScaleForFov(HIP_FOV), 1);
  assert.ok(lookScaleForFov(49) < lookScaleForFov(57));
  for (const fov of [49, 57, 64, HIP_FOV]) {
    assert.ok(Math.abs(lookScaleForFov(fov) * focalLength(fov) - focalLength(HIP_FOV)) < 1e-12);
  }
});
