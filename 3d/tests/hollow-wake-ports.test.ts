import test from "node:test";
import assert from "node:assert/strict";
import {
  FirstPersonPhotoController,
  QUICK_TURN_RADIANS,
  partitionSimulationSubsteps,
  stepQuickTurn
} from "../src/camera/photo-orbit.ts";
import {
  GFX_STORAGE_KEY,
  QUALITY_PRESETS,
  getStageOpticsProfile,
  loadGraphicsSettings,
  saveGraphicsSettings
} from "../src/render/optics.ts";
import { getStageAtmospherePalette } from "../src/render/atmosphere.ts";
import {
  DEFAULT_KEY_BINDINGS,
  KEY_ACTION_SPECS,
  loadKeyBindings,
  resolveDiscreteKeyAction,
  type StorageLike
} from "../src/input/key-bindings.ts";

function makeMemoryStorage(init: Record<string, string> = {}): StorageLike {
  const m = new Map<string, string>(Object.entries(init));
  return {
    getItem: k => (m.has(k) ? m.get(k)! : null),
    setItem: (k, v) => {
      m.set(k, v);
    }
  };
}

test("stepQuickTurn integrates exact 180-degree snap turn across variable frame rates without overshoot", () => {
  for (const fps of [28, 60, 144]) {
    const dt = 1 / fps;
    let rem = QUICK_TURN_RADIANS;
    let accumulated = 0;
    let safety = 0;
    while (rem > 0 && safety++ < 200) {
      const step = stepQuickTurn(rem, dt);
      accumulated += step.deltaYaw;
      rem = step.remaining;
    }
    assert.equal(rem, 0);
    assert.ok(Math.abs(accumulated - Math.PI) < 1e-9, `Expected PI rad at ${fps}Hz, got ${accumulated}`);
  }
});

test("partitionSimulationSubsteps splits 30fps spikes into <=17ms substeps while keeping 60fps at 1 step", () => {
  const fast = partitionSimulationSubsteps(0.016, 0.017);
  assert.equal(fast.steps, 1);
  assert.ok(Math.abs(fast.subDt - 0.016) < 1e-9);

  const spike = partitionSimulationSubsteps(0.048, 0.017);
  assert.equal(spike.steps, 3);
  assert.ok(spike.subDt <= 0.017);
  assert.ok(Math.abs(spike.steps * spike.subDt - 0.048) < 1e-9);
});

test("FirstPersonPhotoController locks camera strictly to first-person eye position with optical zoom and roll bounds", () => {
  const photo = new FirstPersonPhotoController();
  photo.enter(0.35, -0.12);

  const eye = { x: 14.5, y: 1.68, z: -2.1 };
  const initialPose = photo.compose(eye);
  assert.deepEqual(initialPose.eyePos, eye);
  assert.equal(initialPose.showViewmodel, true);
  assert.equal(initialPose.fov, 55);

  // Panning, zooming, and tilting never displace eyePos away from first-person eye
  photo.onMouseMove(120, -60, 1.0);
  photo.onWheel(-5000);
  assert.equal(photo.fov, 18);
  photo.stepControls(new Set(["KeyE"]), 2.0);
  assert.equal(photo.roll, 0.32);

  const zoomedPose = photo.compose(eye);
  assert.deepEqual(zoomedPose.eyePos, eye);
  assert.equal(zoomedPose.fov, 18);
  assert.equal(zoomedPose.cameraRoll, 0.32);

  photo.stepControls(new Set(["KeyS", "KeyQ"]), 5.0);
  assert.equal(photo.fov, 86);
  assert.equal(photo.roll, -0.32);

  photo.resetFraming();
  assert.equal(photo.yaw, 0.35);
  assert.equal(photo.pitch, -0.12);
  assert.equal(photo.roll, 0);
  assert.equal(photo.fov, 55);
});

test("graphics quality settings persist to yuelu.fps.gfx and stage optics/atmosphere profiles cover all 4 themes", () => {
  const store = makeMemoryStorage();
  assert.deepEqual(loadGraphicsSettings(store), { quality: 2, exposure: 1.0 });

  saveGraphicsSettings({ quality: 3, exposure: 1.15 }, store);
  assert.ok(store.getItem(GFX_STORAGE_KEY));
  assert.deepEqual(loadGraphicsSettings(store), { quality: 3, exposure: 1.15 });

  const broken = makeMemoryStorage({ [GFX_STORAGE_KEY]: '{"quality":99,"exposure":-5}' });
  assert.deepEqual(loadGraphicsSettings(broken), { quality: 2, exposure: 0.7 });
  assert.equal(QUALITY_PRESETS.length, 4);

  for (const theme of ["mountain", "factory", "ridge", "river"] as const) {
    const opt = getStageOpticsProfile(theme);
    const atm = getStageAtmospherePalette(theme);
    assert.ok(opt.bloomKnee > 0 && opt.ssaoStrength > 0);
    assert.ok(atm.opacity > 0 && atm.opacity <= 1);
  }
});

test("quickTurn integrates into KeyBindings while migrating legacy 17-key profiles without breaking Tab locator", () => {
  assert.equal(DEFAULT_KEY_BINDINGS.quickTurn, "KeyX");
  assert.deepEqual(resolveDiscreteKeyAction(DEFAULT_KEY_BINDINGS, "KeyX", false), {
    preventDefault: false,
    action: "quickTurn"
  });

  // Legacy profile where user previously bound quickMelee to KeyX
  const legacyStorage = makeMemoryStorage({
    "yuelu.fps.keys": JSON.stringify({
      moveForward: "KeyW",
      quickMelee: "KeyX"
    })
  });
  const migrated = loadKeyBindings(legacyStorage);
  assert.equal(migrated.quickMelee, "KeyX");
  assert.notEqual(migrated.quickTurn, "KeyX");
  assert.equal(new Set(Object.values(migrated)).size, KEY_ACTION_SPECS.length);
});
