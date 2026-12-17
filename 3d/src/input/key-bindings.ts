export const FPS_KEYS_STORAGE_KEY = "yuelu.fps.keys";

export type KeyAction =
  | "moveForward"
  | "moveBackward"
  | "moveLeft"
  | "moveRight"
  | "jump"
  | "sprint"
  | "crouchToggle"
  | "crouchHold"
  | "quickTurn"
  | "reload"
  | "slot1"
  | "slot2"
  | "slot3"
  | "slot4"
  | "quickSwitch"
  | "quickMelee"
  | "shield"
  | "inspect";

export type KeyActionCategory = "movement" | "combat";

export interface KeyActionSpec {
  action: KeyAction;
  category: KeyActionCategory;
  label: string;
  hint: string;
  defaultCode: string;
}

export type KeyBindings = Record<KeyAction, string>;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const KEY_ACTION_SPECS: readonly KeyActionSpec[] = [
  {
    action: "moveForward",
    category: "movement",
    label: "向前推进",
    hint: "按住向前移动，配合冲刺快速突进",
    defaultCode: "KeyW"
  },
  {
    action: "moveBackward",
    category: "movement",
    label: "向后撤步",
    hint: "按住向后退回掩体",
    defaultCode: "KeyS"
  },
  {
    action: "moveLeft",
    category: "movement",
    label: "向左横移",
    hint: "按住向左战术横移",
    defaultCode: "KeyA"
  },
  {
    action: "moveRight",
    category: "movement",
    label: "向右横移",
    hint: "按住向右战术横移",
    defaultCode: "KeyD"
  },
  {
    action: "jump",
    category: "movement",
    label: "战术跳跃",
    hint: "跨越深沟与规避首领贴地冲击波",
    defaultCode: "Space"
  },
  {
    action: "sprint",
    category: "movement",
    label: "战术冲刺",
    hint: "向前移动时按住加速冲刺",
    defaultCode: "ShiftLeft"
  },
  {
    action: "crouchToggle",
    category: "movement",
    label: "切换下蹲",
    hint: "按下切换蹲姿，依托矮掩体避弹",
    defaultCode: "KeyC"
  },
  {
    action: "crouchHold",
    category: "movement",
    label: "按住下蹲 / 滑铲",
    hint: "按住下蹲，冲刺中按下触发滑铲",
    defaultCode: "ControlLeft"
  },
  {
    action: "quickTurn",
    category: "movement",
    label: "战术急转 180°",
    hint: "高速回身 180° 应对背后突袭与激光锁敌",
    defaultCode: "KeyX"
  },
  {
    action: "reload",
    category: "combat",
    label: "弹匣换弹",
    hint: "更换制式突击步枪弹匣",
    defaultCode: "KeyR"
  },
  {
    action: "slot1",
    category: "combat",
    label: "主武器步枪",
    hint: "切换 1 号槽 QBZ-191 突击步枪",
    defaultCode: "Digit1"
  },
  {
    action: "slot2",
    category: "combat",
    label: "副武器爪刀",
    hint: "切换 2 号槽龙牙爪刀",
    defaultCode: "Digit2"
  },
  {
    action: "slot3",
    category: "combat",
    label: "特殊武器",
    hint: "拾取后切换 3 号槽关卡特殊武器",
    defaultCode: "Digit3"
  },
  {
    action: "slot4",
    category: "combat",
    label: "高爆火箭筒",
    hint: "拾取后切换 4 号槽单兵火箭筒",
    defaultCode: "Digit4"
  },
  {
    action: "quickSwitch",
    category: "combat",
    label: "快速切枪",
    hint: "在已持有武器之间顺次切换",
    defaultCode: "KeyQ"
  },
  {
    action: "quickMelee",
    category: "combat",
    label: "战术快刀",
    hint: "近身挥刀并劈碎巡卫锁定能量球",
    defaultCode: "KeyV"
  },
  {
    action: "shield",
    category: "combat",
    label: "校徽防暴盾",
    hint: "展开 1.0 秒正面护盾格挡弹幕",
    defaultCode: "KeyF"
  },
  {
    action: "inspect",
    category: "combat",
    label: "武器检视",
    hint: "检视当前枪械或龙牙爪刀外观",
    defaultCode: "KeyT"
  }
];

export const DEFAULT_KEY_BINDINGS: Readonly<KeyBindings> = Object.freeze(
  KEY_ACTION_SPECS.reduce((acc, spec) => {
    acc[spec.action] = spec.defaultCode;
    return acc;
  }, {} as KeyBindings)
);

const FORBIDDEN_CODES = new Set([
  "Escape",
  "MetaLeft",
  "MetaRight",
  "OSLeft",
  "OSRight",
  "F5",
  "F11",
  "F12",
  "Unidentified"
]);

const MODIFIER_PAIRS: Readonly<Record<string, string>> = {
  ShiftLeft: "ShiftRight",
  ShiftRight: "ShiftLeft",
  ControlLeft: "ControlRight",
  ControlRight: "ControlLeft",
  AltLeft: "AltRight",
  AltRight: "AltLeft"
};

const NAMED_KEY_LABELS: Readonly<Record<string, string>> = {
  Escape: "Esc",
  Space: "Space",
  Enter: "Enter",
  NumpadEnter: "小键盘Enter",
  Tab: "Tab",
  Backspace: "退格",
  Delete: "Del",
  Insert: "Ins",
  Home: "Home",
  End: "End",
  PageUp: "PgUp",
  PageDown: "PgDn",
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
  ShiftLeft: "Shift",
  ShiftRight: "右Shift",
  ControlLeft: "Ctrl",
  ControlRight: "右Ctrl",
  AltLeft: "Alt",
  AltRight: "右Alt",
  CapsLock: "Caps",
  Minus: "-",
  Equal: "=",
  BracketLeft: "[",
  BracketRight: "]",
  Backslash: "\\",
  Semicolon: ";",
  Quote: "'",
  Comma: ",",
  Period: ".",
  Slash: "/",
  Backquote: "`",
  NumpadAdd: "小键盘+",
  NumpadSubtract: "小键盘-",
  NumpadMultiply: "小键盘*",
  NumpadDivide: "小键盘/",
  NumpadDecimal: "小键盘."
};

export function isBindableKeyCode(code: string): boolean {
  return typeof code === "string" && code.trim().length > 0 && !FORBIDDEN_CODES.has(code);
}

export function formatKeyCode(code: string): string {
  if (!code) return "未绑定";
  if (NAMED_KEY_LABELS[code]) return NAMED_KEY_LABELS[code];
  if (code.startsWith("Key") && code.length > 3) return code.slice(3);
  if (code.startsWith("Digit") && code.length > 5) return code.slice(5);
  if (code.startsWith("Numpad") && code.length > 6) return `小键盘${code.slice(6)}`;
  return code;
}

function resolveDefaultStorage(explicit?: StorageLike | null): StorageLike | null {
  if (explicit !== undefined) return explicit;
  try {
    if (typeof globalThis !== "undefined" && "localStorage" in globalThis && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    // Blocked storage in restricted iframe / private mode
  }
  return null;
}

export function saveKeyBindings(bindings: KeyBindings, storage?: StorageLike | null): void {
  const target = resolveDefaultStorage(storage);
  if (!target) return;
  try {
    target.setItem(FPS_KEYS_STORAGE_KEY, JSON.stringify(bindings));
  } catch {
    // Session bindings continue working even if storage quota/access is denied
  }
}

export function loadKeyBindings(storage?: StorageLike | null): KeyBindings {
  const target = resolveDefaultStorage(storage);
  if (!target) {
    return { ...DEFAULT_KEY_BINDINGS };
  }

  let parsed: Record<string, unknown> | null = null;
  try {
    const raw = target.getItem(FPS_KEYS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_KEY_BINDINGS };
    const candidate = JSON.parse(raw);
    if (candidate && typeof candidate === "object" && !Array.isArray(candidate)) {
      parsed = candidate as Record<string, unknown>;
    }
  } catch {
    return { ...DEFAULT_KEY_BINDINGS };
  }

  if (!parsed) {
    return { ...DEFAULT_KEY_BINDINGS };
  }

  const partial: Partial<KeyBindings> = {};
  const usedCodes = new Set<string>();

  // Pass 1: claim valid, non-duplicate saved codes in canonical action order
  for (const spec of KEY_ACTION_SPECS) {
    const savedCode = parsed[spec.action];
    if (typeof savedCode === "string" && isBindableKeyCode(savedCode) && !usedCodes.has(savedCode)) {
      partial[spec.action] = savedCode;
      usedCodes.add(savedCode);
    }
  }

  // Pass 2: fill any missing/invalid/duplicate slots with unclaimed defaults
  const defaultPool = KEY_ACTION_SPECS.map(s => s.defaultCode);
  for (const spec of KEY_ACTION_SPECS) {
    if (partial[spec.action]) continue;
    if (!usedCodes.has(spec.defaultCode)) {
      partial[spec.action] = spec.defaultCode;
      usedCodes.add(spec.defaultCode);
      continue;
    }
    const spare = defaultPool.find(code => !usedCodes.has(code)) ?? spec.defaultCode;
    partial[spec.action] = spare;
    usedCodes.add(spare);
  }

  return partial as KeyBindings;
}

export function setKeyBinding(
  current: KeyBindings,
  action: KeyAction,
  code: string,
  storage?: StorageLike | null
): {
  bindings: KeyBindings;
  changed: boolean;
  swappedWith: KeyAction | null;
} {
  if (!isBindableKeyCode(code) || current[action] === code) {
    return {
      bindings: { ...current },
      changed: false,
      swappedWith: null
    };
  }

  const next: KeyBindings = { ...current };
  const previousCode = current[action];
  let swappedWith: KeyAction | null = null;

  for (const spec of KEY_ACTION_SPECS) {
    if (spec.action !== action && next[spec.action] === code) {
      next[spec.action] = previousCode;
      swappedWith = spec.action;
      break;
    }
  }

  next[action] = code;
  saveKeyBindings(next, storage);
  return {
    bindings: next,
    changed: true,
    swappedWith
  };
}

export function resetKeyBindings(storage?: StorageLike | null): KeyBindings {
  const restored: KeyBindings = { ...DEFAULT_KEY_BINDINGS };
  saveKeyBindings(restored, storage);
  return restored;
}

export function isDefaultKeyBindings(bindings: KeyBindings): boolean {
  return KEY_ACTION_SPECS.every(spec => bindings[spec.action] === spec.defaultCode);
}

function isCodeExplicitlyBound(bindings: KeyBindings, code: string): boolean {
  for (const spec of KEY_ACTION_SPECS) {
    if (bindings[spec.action] === code) return true;
  }
  return false;
}

export function matchesActionEventCode(bindings: KeyBindings, action: KeyAction, eventCode: string): boolean {
  const bound = bindings[action];
  if (eventCode === bound) return true;
  const paired = MODIFIER_PAIRS[bound];
  if (paired && eventCode === paired && !isCodeExplicitlyBound(bindings, paired)) {
    return true;
  }
  return false;
}

export function isActionActive(
  bindings: KeyBindings,
  action: KeyAction,
  heldKeys: ReadonlySet<string>
): boolean {
  const bound = bindings[action];
  if (heldKeys.has(bound)) return true;
  const paired = MODIFIER_PAIRS[bound];
  if (paired && heldKeys.has(paired) && !isCodeExplicitlyBound(bindings, paired)) {
    return true;
  }
  return false;
}

export function getActionLabel(action: KeyAction): string {
  return KEY_ACTION_SPECS.find(s => s.action === action)?.label ?? action;
}

const DISCRETE_GAMEPLAY_ACTIONS: readonly KeyAction[] = [
  "jump",
  "sprint",
  "crouchToggle",
  "quickTurn",
  "reload",
  "slot1",
  "slot2",
  "slot3",
  "slot4",
  "quickSwitch",
  "inspect",
  "quickMelee",
  "shield"
];

export function resolveDiscreteKeyAction(
  bindings: KeyBindings,
  eventCode: string,
  isRepeat: boolean
): { preventDefault: boolean; action: KeyAction | null } {
  const preventDefault =
    eventCode === "Space" ||
    eventCode.startsWith("Arrow") ||
    (eventCode === "Tab" && isCodeExplicitlyBound(bindings, "Tab")) ||
    matchesActionEventCode(bindings, "jump", eventCode);

  if (isRepeat) {
    return { preventDefault, action: null };
  }

  for (const act of DISCRETE_GAMEPLAY_ACTIONS) {
    if (matchesActionEventCode(bindings, act, eventCode)) {
      return { preventDefault, action: act };
    }
  }

  return { preventDefault, action: null };
}

export function shouldAdvanceIntro(isKeymapOpen: boolean): boolean {
  return !isKeymapOpen;
}

