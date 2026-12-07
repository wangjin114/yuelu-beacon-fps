import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_KEY_BINDINGS,
  FPS_KEYS_STORAGE_KEY,
  KEY_ACTION_SPECS,
  formatKeyCode,
  isActionActive,
  isDefaultKeyBindings,
  loadKeyBindings,
  matchesActionEventCode,
  resetKeyBindings,
  resolveDiscreteKeyAction,
  setKeyBinding,
  shouldAdvanceIntro,
  type StorageLike
} from "../src/input/key-bindings.ts";

function createMemoryStorage(initial: Record<string, string> = {}): StorageLike & { dump: () => Record<string, string> } {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem(key: string): string | null {
      return map.has(key) ? map.get(key)! : null;
    },
    setItem(key: string, value: string): void {
      map.set(key, value);
    },
    dump(): Record<string, string> {
      return Object.fromEntries(map.entries());
    }
  };
}

test("loadKeyBindings isolates yuelu.fps.keys from 2D edition yuelu.keys on shared origin", () => {
  const storage = createMemoryStorage({
    "yuelu.keys": JSON.stringify({
      left: "KeyA",
      right: "KeyD",
      jump: "KeyW",
      prone: "KeyS",
      rocket: "KeyR"
    })
  });

  const loaded = loadKeyBindings(storage);
  assert.equal(FPS_KEYS_STORAGE_KEY, "yuelu.fps.keys");
  assert.equal(loaded.moveForward, "KeyW");
  assert.equal(loaded.jump, "Space");
  assert.equal(loaded.reload, "KeyR");
  assert.equal(loaded.slot4, "Digit4");
  assert.equal(isDefaultKeyBindings(loaded), true);
});

test("setKeyBinding swaps conflicting action onto previous key and persists unique 1-to-1 bijection", () => {
  const storage = createMemoryStorage();
  const initial = loadKeyBindings(storage);

  const res = setKeyBinding(initial, "jump", "KeyC", storage);
  assert.equal(res.changed, true);
  assert.equal(res.swappedWith, "crouchToggle");
  assert.equal(res.bindings.jump, "KeyC");
  assert.equal(res.bindings.crouchToggle, "Space");
  assert.equal(new Set(Object.values(res.bindings)).size, KEY_ACTION_SPECS.length);
  assert.equal(isDefaultKeyBindings(res.bindings), false);

  const persisted = JSON.parse(storage.getItem("yuelu.fps.keys") ?? "{}");
  assert.equal(persisted.jump, "KeyC");
  assert.equal(persisted.crouchToggle, "Space");

  const restored = resetKeyBindings(storage);
  assert.equal(restored.jump, "Space");
  assert.equal(restored.crouchToggle, "KeyC");
  assert.equal(isDefaultKeyBindings(restored), true);
});

test("setKeyBinding rejects reserved Escape, OS Meta, browser F5/F11/F12, and empty codes", () => {
  const storage = createMemoryStorage();
  const initial = loadKeyBindings(storage);

  for (const forbidden of ["Escape", "MetaLeft", "MetaRight", "F5", "F11", "F12", "", "Unidentified"]) {
    const res = setKeyBinding(initial, "jump", forbidden, storage);
    assert.equal(res.changed, false, `Expected ${forbidden} to be rejected`);
    assert.equal(res.bindings.jump, "Space");
  }
  assert.equal(storage.getItem("yuelu.fps.keys"), null);
});

test("loadKeyBindings sanitizes malformed JSON, reserved codes, and duplicate key assignments", () => {
  const brokenStorage = createMemoryStorage({
    "yuelu.fps.keys": "{not-valid-json"
  });
  const fallback = loadKeyBindings(brokenStorage);
  assert.deepEqual(fallback, DEFAULT_KEY_BINDINGS);

  const dupStorage = createMemoryStorage({
    "yuelu.fps.keys": JSON.stringify({
      moveForward: "Escape",
      jump: "KeyG",
      shield: "KeyG",
      quickMelee: "KeyE"
    })
  });
  const sanitized = loadKeyBindings(dupStorage);
  assert.equal(sanitized.moveForward, "KeyW");
  assert.equal(sanitized.quickMelee, "KeyE");
  assert.equal(new Set(Object.values(sanitized)).size, KEY_ACTION_SPECS.length);
});

test("modifier pairing allows unbound right-hand Shift/Ctrl, and disables pairing when right-hand key is explicitly bound", () => {
  const defaults = loadKeyBindings(createMemoryStorage());

  assert.equal(isActionActive(defaults, "sprint", new Set(["ShiftRight"])), true);
  assert.equal(matchesActionEventCode(defaults, "sprint", "ShiftRight"), true);
  assert.equal(isActionActive(defaults, "crouchHold", new Set(["ControlRight"])), true);

  const custom = setKeyBinding(defaults, "quickMelee", "ShiftRight").bindings;
  assert.equal(isActionActive(custom, "quickMelee", new Set(["ShiftRight"])), true);
  assert.equal(isActionActive(custom, "sprint", new Set(["ShiftRight"])), false);
  assert.equal(matchesActionEventCode(custom, "sprint", "ShiftRight"), false);
  assert.equal(isActionActive(custom, "sprint", new Set(["ShiftLeft"])), true);
});

test("formatKeyCode produces compact readable labels for HUD badges and keymap cells", () => {
  assert.equal(formatKeyCode("KeyW"), "W");
  assert.equal(formatKeyCode("Digit2"), "2");
  assert.equal(formatKeyCode("Space"), "Space");
  assert.equal(formatKeyCode("ShiftLeft"), "Shift");
  assert.equal(formatKeyCode("ShiftRight"), "右Shift");
  assert.equal(formatKeyCode("ControlLeft"), "Ctrl");
  assert.equal(formatKeyCode("ArrowUp"), "↑");
  assert.equal(formatKeyCode("Numpad4"), "小键盘4");
  assert.equal(formatKeyCode("Mouse0"), "Mouse0");
});

test("resolveDiscreteKeyAction suppresses browser scroll on repeated Arrow/Space/bound-Tab without re-firing discrete actions, and intro pauses while keymap is open", () => {
  const withArrowCrouch = setKeyBinding(
    setKeyBinding(DEFAULT_KEY_BINDINGS, "crouchToggle", "ArrowDown").bindings,
    "quickSwitch",
    "Tab"
  ).bindings;

  const firstPress = resolveDiscreteKeyAction(withArrowCrouch, "ArrowDown", false);
  assert.deepEqual(firstPress, { preventDefault: true, action: "crouchToggle" });

  const heldRepeat = resolveDiscreteKeyAction(withArrowCrouch, "ArrowDown", true);
  assert.deepEqual(heldRepeat, { preventDefault: true, action: null });

  const tabRepeat = resolveDiscreteKeyAction(withArrowCrouch, "Tab", true);
  assert.deepEqual(tabRepeat, { preventDefault: true, action: null });

  const unboundTab = resolveDiscreteKeyAction(DEFAULT_KEY_BINDINGS, "Tab", false);
  assert.deepEqual(unboundTab, { preventDefault: false, action: null });

  assert.equal(shouldAdvanceIntro(false), true);
  assert.equal(shouldAdvanceIntro(true), false);
});
