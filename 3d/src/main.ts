import * as THREE from "three";
import type {
  ArsenalState,
  ClearAward,
  CollisionWorld,
  EnemyInstance,
  EnergyOrb,
  GameMode,
  GearSpawn,
  MovingDeck,
  PlayerPhysicsState,
  ProjectileSpec,
  StageConfig,
  StageRunReview,
  SupplySpawn,
  Vec3
} from "./types.ts";
import { STORIES } from "./generated/story-meta.ts";
import {
  clamp,
  createPlayerPhysicsState,
  raycastWorld,
  stepPlayerPhysics,
  updateMovingDecks
} from "./physics/collision.ts";
import { buildStageCollisionWorld, instantiateMovingDecks, STAGES } from "./world/stages.ts";
import {
  applyCheckpointSupply,
  createArsenalState,
  doesShieldBlockProjectile,
  fireActiveWeapon,
  getTotalRifleAmmo,
  MELEE_ANIM_TIME,
  MELEE_COOLDOWN,
  quickSwitchWeapon,
  resolveRocketExplosion,
  selectWeapon,
  SLOW_MODULE_DURATION,
  stepArsenalTimers,
  tryRaiseShield,
  tryReloadRifle,
  tryTriggerDaggerAttack,
  tryTriggerInspect
} from "./combat/arsenal.ts";
import {
  calculateStageClearScore,
  ENEMY_SCORES,
  MAX_SHIELD,
  POINTS_PER_UNUSED_REVIVE,
  STARTING_LIVES
} from "./combat/scoring.ts";
import {
  doesEnemyProjectileHitPlayer,
  raycastEnemies,
  resolveDaggerStrike,
  spawnStageEnemies,
  stepEnemiesAndBosses,
  stepEnergyOrbs,
  tryMeleeStrike
} from "./combat/enemies.ts";
import { createMaterialLibrary } from "./render/materials.ts";
import { TacticalSceneManager } from "./render/scene-manager.ts";
import { advanceRecoil, HIP_FOV, lookScaleForFov } from "./render/weapon-motion.ts";
import { ViewmodelController } from "./render/viewmodel.ts";
import { TacticalSoundEngine } from "./audio/sound-engine.ts";
import { HudController } from "./ui/hud.ts";
import {
  KEY_ACTION_SPECS,
  formatKeyCode,
  isActionActive,
  loadKeyBindings,
  matchesActionEventCode,
  resetKeyBindings,
  resolveDiscreteKeyAction,
  setKeyBinding,
  shouldAdvanceIntro,
  type KeyAction,
  type KeyBindings
} from "./input/key-bindings.ts";
import {
  FirstPersonPhotoController,
  QUICK_TURN_RADIANS,
  partitionSimulationSubsteps,
  stepQuickTurn
} from "./camera/photo-orbit.ts";

interface CheckpointSnapshot {
  sectionIndex: number;
  score: number;
  totalRifleAmmo: number;
  specialAmmo: number;
  rocketState: ArsenalState["rocketState"];
  hasShieldCharge: boolean;
  defeatedIds: number[];
  collectedSupplyIds: number[];
  collectedGearIds: number[];
}

class YueluBeaconGame {
  private readonly canvas: HTMLCanvasElement;
  private readonly viewportEl: HTMLElement;
  private readonly sound: TacticalSoundEngine;
  private readonly hud: HudController;
  private readonly sceneManager: TacticalSceneManager;
  private readonly viewmodel: ViewmodelController;

  // Campaign state
  private mode: GameMode = "title";
  private levelIndex = 0;
  private isEpilogue = false;
  private score = 0;
  private lives = STARTING_LIVES;
  private shield = MAX_SHIELD;
  private invulnTimer = 0;
  private reviews: StageRunReview[] = [];
  private clearAward: ClearAward | null = null;

  // Stage runtime state
  private stage: StageConfig = STAGES[0];
  private sectionIndex = 0;
  private stageStartScore = 0;
  private checkpointSnapshot: CheckpointSnapshot | null = null;
  private levelTime = 0;
  private introTime = 0;
  private endingTime = 0;
  private crouchDuration = 0;

  private physics: PlayerPhysicsState = createPlayerPhysicsState({ x: 4, y: 0, z: 0 });
  private arsenal: ArsenalState = createArsenalState(62);
  private decks: MovingDeck[] = [];
  private enemies: EnemyInstance[] = [];
  private orbs: EnergyOrb[] = [];
  private projectiles: ProjectileSpec[] = [];
  private supplies: SupplySpawn[] = [];
  private gear: GearSpawn[] = [];
  private defeatedIds = new Set<number>();
  private collectedSupplyIds = new Set<number>();
  private collectedGearIds = new Set<number>();

  // Camera & Input state
  private yaw = 0;
  private pitch = 0;
  private mouseSensitivity = 1.0;
  private keyBindings: KeyBindings = loadKeyBindings();
  private keys = new Set<string>();
  private jumpQueued = false;
  private crouchToggled = false;
  private fireHeld = false;
  private adsHeld = false;
  private lastFrameMs = 0;
  private pausedAtMs = 0;
  private lastWheelSwitchMs = 0;

  // How to Fish Spring Camera Shake, Walk Tilt, Hitstop & Dagger Lunge
  private readonly projScratch = new THREE.Vector3();
  private readonly shake = new THREE.Vector3();
  private readonly shakeVelocity = new THREE.Vector3();
  private walkRoll = 0;
  private hitstopTimer = 0;
  private daggerLungeTimer = 0;
  private pendingDaggerStrike: {
    delay: number;
    lungeTriggered: boolean;
    heavy: boolean;
    comboSide: 1 | -1;
  } | null = null;

  // Ported Hollow Wake First-Person Viewfinder Photo Mode, Quick-Turn, Locator, Telemetry & Tactile Camera Impulses
  private readonly photoOrbit = new FirstPersonPhotoController();
  private quickTurnRemaining = 0;
  private locatorHold = false;
  private locatorPulseTimer = 0;
  private cleanHud = false;
  private showPerfStats = false;
  private fpsAccumSec = 0;
  private fpsFrames = 0;
  private currentFps = 60;
  private damageOpticalPulse = 0;
  private landingCompress = 0;
  private accelTilt = 0;
  private prevForwardSpeed = 0;
  private prevBobStep = 0;
  private prevSliding = false;

  constructor() {
    const canvas = document.getElementById("game-canvas") as HTMLCanvasElement | null;
    const viewport = document.getElementById("viewport");
    const trackEl = document.getElementById("soundtrack") as HTMLAudioElement | null;
    const voiceEl = document.getElementById("story-voice") as HTMLAudioElement | null;
    if (!canvas || !viewport || !trackEl || !voiceEl) {
      throw new Error("Missing core DOM elements for YueluBeaconGame");
    }

    this.canvas = canvas;
    this.viewportEl = viewport;
    this.sound = new TacticalSoundEngine(trackEl, voiceEl);

    this.hud = new HudController({
      onPrimary: () => this.handlePrimaryAction(),
      onSecondary: () => this.handleSecondaryAction(),
      onTertiary: () => this.returnToTitle(),
      onSkipIntro: () => this.finishIntro(),
      onToggleMusicStyle: () => {
        this.sound.toggleMusicStyle();
        this.syncAudioBar();
      },
      onSelectCustomMusic: (file: File) => {
        this.sound.setCustomMusicFile(file);
        this.syncAudioBar();
      },
      onToggleMute: () => {
        this.sound.setMuted(!this.sound.muted);
        this.syncAudioBar();
      },
      onTogglePause: () => {
        this.hud.closeKeymapModal();
        if (this.mode === "photo") {
          this.leavePhotoMode(false);
          this.pauseGame();
        } else if (this.mode === "playing") {
          this.pauseGame();
        } else if (this.mode === "paused") {
          this.resumeGame();
        }
      },
      onCycleQuality: () => {
        const preset = this.sceneManager.cycleQuality();
        this.handleResize();
        this.syncAudioBar();
        if (this.mode === "playing") {
          this.hud.pushBanner(`渲染光学画质已切换为【${preset.label}】`, 2.0);
        }
      },
      onTogglePhotoMode: () => {
        this.hud.closeKeymapModal();
        if (this.mode === "playing") {
          this.enterPhotoMode();
        } else if (this.mode === "photo") {
          this.leavePhotoMode(true);
        }
      },
      onSensitivityChange: (sens: number) => {
        this.mouseSensitivity = sens;
      },
      onOpenKeymap: () => {
        this.keys.clear();
        this.fireHeld = false;
        this.adsHeld = false;
        this.locatorHold = false;
        this.crouchToggled = false;
        if (this.mode === "photo") {
          this.leavePhotoMode(false);
          this.pauseGame();
        } else if (this.mode === "playing") {
          this.pauseGame();
        } else {
          this.releaseMouseLock();
        }
      },
      onBindKey: (action: KeyAction, code: string) => {
        const res = setKeyBinding(this.keyBindings, action, code);
        if (res.changed) {
          this.keyBindings = res.bindings;
          this.keys.clear();
          this.crouchToggled = false;
        }
        return res;
      },
      onResetKeys: () => {
        this.keyBindings = resetKeyBindings();
        this.keys.clear();
        this.crouchToggled = false;
        return this.keyBindings;
      }
    });
    this.hud.syncKeyBindings(this.keyBindings);

    const { schoolBadge, robotBadge } = this.hud.getEmblemUris();
    const mats = createMaterialLibrary(schoolBadge, robotBadge);
    this.sceneManager = new TacticalSceneManager(this.canvas, mats);
    this.viewmodel = new ViewmodelController(mats);

    this.resetRunReviews();
    this.prepareStage(0, 0, true);
    this.bindInputEvents();
    this.handleResize();

    // Render initial 3D backdrop behind Title Screen
    this.sync3DPreview(0);
    this.showCurrentOverlay();
    this.syncAudioBar();

    this.lastFrameMs = performance.now();
    requestAnimationFrame(ts => this.frameLoop(ts));
  }

  private resetRunReviews(): void {
    this.reviews = STAGES.map(() => ({
      downs: [],
      bossRetries: 0,
      rounds: null
    }));
  }

  private syncAudioBar(): void {
    const effectiveAudioMode: GameMode = this.mode === "photo" ? "paused" : this.mode;
    const soundText = this.sound.syncMusic(effectiveAudioMode, this.levelIndex, this.isEpilogue);
    this.hud.updateTopBarStatus({
      soundText,
      musicStyle: this.sound.musicStyle,
      muted: this.sound.muted,
      canPause: this.mode === "playing" || this.mode === "paused" || this.mode === "photo",
      qualityLabel: this.sceneManager.getQualityPreset().label,
      canPhoto: this.mode === "playing" || this.mode === "photo",
      inPhotoMode: this.mode === "photo"
    });
  }

  private enterPhotoMode(): void {
    if (this.mode !== "playing") return;
    this.fireHeld = false;
    this.adsHeld = false;
    this.locatorHold = false;
    this.quickTurnRemaining = 0;
    this.keys.clear();
    this.photoOrbit.enter(this.yaw, this.pitch);
    this.mode = "photo";
    this.sound.playCue("photoShutter");
    this.syncAudioBar();
  }

  private leavePhotoMode(resumeCombat: boolean): void {
    if (this.mode !== "photo") return;
    this.photoOrbit.leave();
    this.keys.clear();
    this.mode = "playing";
    this.hud.clearTacticalCanvas();
    if (resumeCombat) {
      this.requestMouseLock();
      this.syncAudioBar();
    }
  }

  private requestMouseLock(): void {
    if (document.pointerLockElement === this.canvas) return;
    try {
      const maybePromise = this.canvas.requestPointerLock?.() as unknown as Promise<void> | undefined;
      maybePromise?.catch?.(() => {});
    } catch {
      // Ignore environments that block pointer lock
    }
  }

  private releaseMouseLock(): void {
    if (document.pointerLockElement) {
      try {
        document.exitPointerLock?.();
      } catch {
        // Ignore
      }
    }
  }

  private bindInputEvents(): void {
    window.addEventListener("resize", () => this.handleResize());
    window.addEventListener("contextmenu", e => {
      if (this.mode === "playing" || document.pointerLockElement === this.canvas) {
        e.preventDefault();
      }
    });

    // Review Focus #1: Pressing Esc in PointerLock exits pointer lock directly via browser;
    // immediately transition playing -> paused so mouse cursor and game state never desync!
    document.addEventListener("pointerlockchange", () => {
      if (this.mode === "playing" && !document.pointerLockElement) {
        this.pauseGame();
      }
    });

    window.addEventListener("blur", () => {
      this.keys.clear();
      this.fireHeld = false;
      this.adsHeld = false;
      this.locatorHold = false;
      if (this.mode === "photo") {
        this.leavePhotoMode(false);
        this.pauseGame();
      } else if (this.mode === "playing") {
        this.pauseGame();
      }
    });

    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        if (this.mode === "photo") {
          this.leavePhotoMode(false);
          this.pauseGame();
        } else if (this.mode === "playing") {
          this.pauseGame();
        }
      }
    });

    this.canvas.addEventListener("mousedown", e => {
      this.sound.init();
      if (this.mode === "photo") {
        if (document.pointerLockElement !== this.canvas) {
          this.requestMouseLock();
        }
        return;
      }
      if (this.mode !== "playing") return;
      if (document.pointerLockElement !== this.canvas) {
        this.requestMouseLock();
      }
      if (e.button === 0) {
        this.fireHeld = true;
        if (this.arsenal.activeWeapon === "dagger") {
          this.tryDaggerAttack(false);
        } else {
          this.tryShoot();
        }
      } else if (e.button === 2) {
        if (this.arsenal.activeWeapon === "dagger") {
          this.tryDaggerAttack(true);
        } else {
          this.adsHeld = true;
        }
      }
    });

    window.addEventListener("mouseup", e => {
      if (e.button === 0) this.fireHeld = false;
      if (e.button === 2) this.adsHeld = false;
    });

    window.addEventListener("mousemove", e => {
      if (this.mode === "photo") {
        if (document.pointerLockElement === this.canvas || (e.buttons & 1) !== 0) {
          this.photoOrbit.onMouseMove(e.movementX, e.movementY, this.mouseSensitivity);
        }
        return;
      }
      if (this.mode !== "playing") return;
      if (document.pointerLockElement !== this.canvas && (e.buttons & 1) === 0) return;

      // Smooth FOV-scaled sensitivity + subtle ADS target-tracking assist (PlayerCamera + PlayerAimAssist)
      const adsScale = lookScaleForFov(this.sceneManager.camera.fov);
      let friction = 1.0;
      let assistYaw = 0;
      let assistPitch = 0;

      if (this.viewmodel.adsBlend > 0.42 && this.arsenal.activeWeapon !== "dagger") {
        const assist = this.computeAdsTargetAssist();
        if (assist) {
          friction = 0.76;
          const moveMag = Math.min(1, Math.hypot(e.movementX, e.movementY) / 14);
          assistYaw = assist.deltaYaw * 0.055 * moveMag * this.viewmodel.adsBlend;
          assistPitch = assist.deltaPitch * 0.055 * moveMag * this.viewmodel.adsBlend;
        }
      }

      const sens = 0.0021 * this.mouseSensitivity * adsScale * friction;
      this.yaw += e.movementX * sens + assistYaw;
      this.pitch = clamp(this.pitch - e.movementY * sens + assistPitch, -1.32, 1.32);
      this.viewmodel.onMouseLook(e.movementX, e.movementY);
    });

    window.addEventListener(
      "wheel",
      e => {
        if (this.mode === "photo") {
          this.photoOrbit.onWheel(e.deltaY);
          return;
        }
        if (this.mode !== "playing") return;
        if (Math.abs(e.deltaY) < 4) return;
        const now = performance.now();
        if (now - this.lastWheelSwitchMs < 150) return;
        this.lastWheelSwitchMs = now;
        this.adsHeld = false;
        quickSwitchWeapon(this.arsenal, e.deltaY > 0 ? 1 : -1);
      },
      { passive: true }
    );

    window.addEventListener("keydown", e => {
      if (this.hud.isKeymapOpen()) return;

      if (!e.repeat && e.code === "F3" && !this.isCodeBoundToAnyAction("F3")) {
        e.preventDefault();
        this.showPerfStats = !this.showPerfStats;
        return;
      }

      this.keys.add(e.code);

      if (this.mode === "photo") {
        if (e.code === "Space" || e.code === "Tab" || e.code.startsWith("Arrow")) {
          e.preventDefault();
        }
        if (e.repeat) return;
        if (e.code === "Escape") {
          e.preventDefault();
          this.leavePhotoMode(false);
          this.pauseGame();
          return;
        }
        if (e.code === "KeyB") {
          e.preventDefault();
          this.leavePhotoMode(true);
          return;
        }
        if (e.code === "KeyR") {
          this.photoOrbit.resetFraming();
          return;
        }
        if (e.code === "KeyG") {
          this.photoOrbit.showViewmodel = !this.photoOrbit.showViewmodel;
          return;
        }
        if (e.code === "KeyH") {
          this.photoOrbit.legendVisible = !this.photoOrbit.legendVisible;
          return;
        }
        return;
      }

      if (this.mode === "playing") {
        if (e.code === "Tab" && !this.isCodeBoundToAnyAction("Tab")) {
          e.preventDefault();
          this.locatorHold = true;
        }
        const { preventDefault, action } = resolveDiscreteKeyAction(this.keyBindings, e.code, e.repeat);
        if (preventDefault) {
          e.preventDefault();
        }
        if (e.repeat) return;
        if (e.code === "Escape") {
          this.pauseGame();
          return;
        }
        if (e.code === "KeyB" && !this.isCodeBoundToAnyAction("KeyB")) {
          e.preventDefault();
          this.enterPhotoMode();
          return;
        }
        switch (action) {
          case "jump":
            this.crouchToggled = false;
            this.jumpQueued = true;
            break;
          case "sprint":
            this.crouchToggled = false;
            break;
          case "crouchToggle":
            this.crouchToggled = !this.crouchToggled;
            break;
          case "quickTurn":
            this.quickTurnRemaining = QUICK_TURN_RADIANS;
            this.sound.playCue("quickTurn");
            break;
          case "reload":
            if (tryReloadRifle(this.arsenal)) {
              this.sound.playReloadStart();
            }
            break;
          case "slot1":
            selectWeapon(this.arsenal, "rifle");
            break;
          case "slot2":
            this.adsHeld = false;
            selectWeapon(this.arsenal, "dagger");
            break;
          case "slot3":
            selectWeapon(this.arsenal, "special");
            break;
          case "slot4":
            selectWeapon(this.arsenal, "rocket");
            break;
          case "quickSwitch":
            this.adsHeld = false;
            quickSwitchWeapon(this.arsenal, 1);
            break;
          case "inspect":
            tryTriggerInspect(this.arsenal);
            break;
          case "quickMelee":
            this.performQuickMelee();
            break;
          case "shield":
            if (tryRaiseShield(this.arsenal)) {
              this.sound.playCue("shieldRaise");
              this.sceneManager.triggerShockwave(this.getEyePosition(), "#7cefd2", 0.65, 0.48);
              this.hud.pushBanner("中南校徽防暴盾展开 · 1.0s 正面火力格挡", 1.5);
            }
            break;
        }
        return;
      }

      if (e.repeat) return;

      if (this.mode === "intro") {
        if (
          matchesActionEventCode(this.keyBindings, "jump", e.code) ||
          e.code === "Space" ||
          e.code === "Escape" ||
          e.code === "Enter"
        ) {
          e.preventDefault();
          this.finishIntro();
        }
        return;
      }

      if (e.code === "Escape" && this.mode === "paused" && performance.now() - this.pausedAtMs > 280) {
        this.resumeGame();
      }
    });

    window.addEventListener("keyup", e => {
      this.keys.delete(e.code);
      if (e.code === "Tab") {
        this.locatorHold = false;
      }
    });
  }

  private keyLabel(action: KeyAction): string {
    return formatKeyCode(this.keyBindings[action]);
  }

  private isCodeBoundToAnyAction(code: string): boolean {
    return KEY_ACTION_SPECS.some(spec => this.keyBindings[spec.action] === code);
  }

  private handleResize(): void {
    const rect = this.viewportEl.getBoundingClientRect();
    const w = Math.max(320, Math.floor(rect.width));
    const h = Math.max(180, Math.floor(rect.height));
    this.sceneManager.resize(w, h);
    this.viewmodel.resize(w, h);
    this.hud.resizeTacticalCanvas(w, h);
  }

  // ===========================================================================
  // Campaign State Transitions
  // ===========================================================================
  private handlePrimaryAction(): void {
    this.sound.init();

    if (this.mode === "title" || this.mode === "failed" || this.mode === "won") {
      this.startNewCampaign();
      return;
    }

    if (this.mode === "paused") {
      this.resumeGame();
      return;
    }

    if (this.mode === "lost") {
      this.deployAtCheckpoint();
      return;
    }

    if (this.mode === "cleared") {
      const nextIdx = this.levelIndex + 1;
      if (nextIdx < STAGES.length) {
        this.prepareStage(nextIdx, 0, true);
        this.startIntro(nextIdx, false);
      } else {
        this.startIntro(4, true);
      }
    }
  }

  private handleSecondaryAction(): void {
    this.sound.init();
    if (this.mode === "paused") {
      this.prepareStage(this.levelIndex, this.sectionIndex, false);
      this.enterPlaying();
    } else if (this.mode === "failed") {
      this.lives = STARTING_LIVES;
      this.score = this.stageStartScore;
      this.reviews[this.levelIndex] = { downs: [], bossRetries: 0, rounds: null };
      this.prepareStage(this.levelIndex, 0, true);
      this.enterPlaying();
    }
  }

  private returnToTitle(): void {
    this.hud.closeKeymapModal();
    this.releaseMouseLock();
    this.sound.stopStoryVoice();
    this.hud.stopIntroMedia();
    this.hud.clearTransientHud();
    this.mode = "title";
    this.isEpilogue = false;
    this.prepareStage(0, 0, true);
    this.sync3DPreview(0);
    this.showCurrentOverlay();
    this.syncAudioBar();
  }

  private startNewCampaign(): void {
    this.score = 0;
    this.lives = STARTING_LIVES;
    this.clearAward = null;
    this.resetRunReviews();
    this.prepareStage(0, 0, true);
    this.startIntro(0, false);
  }

  private startIntro(chapterIdx: number, epilogue: boolean): void {
    this.releaseMouseLock();
    this.isEpilogue = epilogue;
    this.mode = "intro";
    this.introTime = 0;
    const { beatIdx, beatCueTime } = this.hud.updateIntro(chapterIdx, 0);
    this.sound.syncStoryVoice(chapterIdx, beatIdx, 0, beatCueTime);
    this.syncAudioBar();
  }

  private finishIntro(): void {
    this.sound.stopStoryVoice();
    this.hud.stopIntroMedia();
    if (this.isEpilogue) {
      this.isEpilogue = false;
      this.mode = "won";
      this.showCurrentOverlay();
      this.syncAudioBar();
      return;
    }
    this.enterPlaying();
  }

  private enterPlaying(): void {
    this.mode = "playing";
    this.fireHeld = false;
    this.adsHeld = false;
    this.locatorHold = false;
    this.locatorPulseTimer = 3.4;
    this.keys.clear();
    if (this.hud.isKeymapOpen()) {
      this.pauseGame();
      return;
    }
    this.requestMouseLock();
    const sec = this.stage.sections[this.sectionIndex] ?? this.stage.sections[0];
    const dynamicHint = sec.hint.replace("按 C ", `按 [${this.keyLabel("crouchToggle")}] `);
    this.hud.pushBanner(`0${this.stage.index + 1} ${this.stage.name} · ${sec.name} — ${dynamicHint}`, 4.0);
    this.syncAudioBar();
  }

  private pauseGame(): void {
    if (this.mode !== "playing") return;
    this.pausedAtMs = performance.now();
    this.mode = "paused";
    this.fireHeld = false;
    this.adsHeld = false;
    this.keys.clear();
    this.releaseMouseLock();
    this.showCurrentOverlay();
    this.syncAudioBar();
  }

  private resumeGame(): void {
    if (this.mode !== "paused") return;
    this.mode = "playing";
    this.requestMouseLock();
    if (document.pointerLockElement !== this.canvas) {
      this.hud.pushBanner("已恢复行动 · 点击画面锁定鼠标准星", 2.0);
    }
    this.syncAudioBar();
  }

  private deployAtCheckpoint(): void {
    const sec = this.stage.sections[this.sectionIndex] ?? this.stage.sections[0];
    if (sec.x >= this.stage.boss.minX - 40) {
      this.reviews[this.levelIndex].bossRetries++;
    }
    this.prepareStage(this.levelIndex, this.sectionIndex, false);
    this.enterPlaying();
  }

  private captureCheckpointSnapshot(): CheckpointSnapshot {
    return {
      sectionIndex: this.sectionIndex,
      score: this.score,
      totalRifleAmmo: getTotalRifleAmmo(this.arsenal),
      specialAmmo: this.arsenal.specialAmmo,
      rocketState: this.arsenal.rocketState,
      hasShieldCharge: this.arsenal.hasShieldCharge,
      defeatedIds: Array.from(this.defeatedIds),
      collectedSupplyIds: Array.from(this.collectedSupplyIds),
      collectedGearIds: Array.from(this.collectedGearIds)
    };
  }

  private prepareStage(stageIdx: number, checkpointIdx: number, freshStage: boolean): void {
    this.levelIndex = stageIdx;
    this.stage = STAGES[stageIdx];
    this.sectionIndex = clamp(checkpointIdx, 0, this.stage.sections.length - 1);
    const sec = this.stage.sections[this.sectionIndex];

    if (freshStage || !this.checkpointSnapshot) {
      this.stageStartScore = this.score;
      this.defeatedIds.clear();
      this.collectedSupplyIds.clear();
      this.collectedGearIds.clear();
      this.levelTime = 0;
      const hasRocketInStage = this.stage.gear.some(g => g.type === "rocket");
      this.arsenal = createArsenalState(sec.ammoFloor, this.stage.special, hasRocketInStage);
      this.checkpointSnapshot = this.captureCheckpointSnapshot();
    } else {
      // Restore exact checkpoint snapshot so rocket/shield/ammo/score neither vanish nor duplicate
      const snap = this.checkpointSnapshot;
      this.sectionIndex = snap.sectionIndex;
      this.score = snap.score;
      this.defeatedIds = new Set(snap.defeatedIds);
      this.collectedSupplyIds = new Set(snap.collectedSupplyIds);
      this.collectedGearIds = new Set(snap.collectedGearIds);

      const hasRocketInStage = this.stage.gear.some(g => g.type === "rocket");
      this.arsenal = createArsenalState(snap.totalRifleAmmo, this.stage.special, hasRocketInStage);
      applyCheckpointSupply(this.arsenal, this.stage.sections[this.sectionIndex].ammoFloor);
      const total = getTotalRifleAmmo(this.arsenal);
      const mag = Math.min(30, total);
      this.arsenal.magAmmo = mag;
      this.arsenal.reserveAmmo = total - mag;
      this.arsenal.specialAmmo = snap.specialAmmo;
      this.arsenal.rocketState = snap.rocketState;
      this.arsenal.hasShieldCharge = snap.hasShieldCharge;
    }

    const activeSec = this.stage.sections[this.sectionIndex];
    this.shield = MAX_SHIELD;
    this.invulnTimer = 1.0;
    this.endingTime = 0;
    this.crouchDuration = 0;
    this.crouchToggled = false;
    this.yaw = 0;
    this.pitch = 0;
    this.shake.set(0, 0, 0);
    this.shakeVelocity.set(0, 0, 0);
    this.walkRoll = 0;
    this.hitstopTimer = 0;
    this.daggerLungeTimer = 0;
    this.pendingDaggerStrike = null;
    this.photoOrbit.leave();
    this.quickTurnRemaining = 0;
    this.locatorHold = false;
    this.locatorPulseTimer = 3.2;
    this.damageOpticalPulse = 0;
    this.landingCompress = 0;
    this.accelTilt = 0;
    this.prevForwardSpeed = 0;
    this.prevBobStep = 0;
    this.prevSliding = false;

    this.physics = createPlayerPhysicsState({ x: activeSec.spawnX, y: 0, z: 0 });
    this.decks = instantiateMovingDecks(this.stage);
    updateMovingDecks(this.decks, this.levelTime);

    this.enemies = spawnStageEnemies(this.stage, activeSec.spawnX - 6, this.defeatedIds);
    this.orbs = [];
    this.projectiles = [];

    this.supplies = this.stage.supplies
      .map((s, id) => ({ ...s, id }))
      .filter(s => s.x >= activeSec.spawnX - 3 && !this.collectedSupplyIds.has(s.id));
    this.gear = this.stage.gear
      .map((g, id) => ({ ...g, id }))
      .filter(g => g.x >= activeSec.spawnX - 3 && !this.collectedGearIds.has(g.id));

    this.hud.clearTransientHud();
    this.viewmodel.setStageLighting(this.stage.theme);
    this.sound.setStageAcoustics(this.stage.theme);
    this.sceneManager.loadStage(this.stage, this.decks, this.enemies, this.supplies, this.gear);
  }

  private showCurrentOverlay(): void {
    if (
      this.mode === "intro" ||
      this.mode === "playing" ||
      this.mode === "photo" ||
      this.mode === "ending"
    ) {
      return;
    }
    const sec = this.stage.sections[this.sectionIndex] ?? this.stage.sections[0];
    this.hud.showMenuOverlay({
      mode: this.mode,
      stage: this.stage,
      sectionName: sec.name,
      score: this.score,
      lives: this.lives,
      clearAward: this.clearAward,
      reviews: this.reviews
    });
  }

  // ===========================================================================
  // Combat Actions & Damage Resolution
  // ===========================================================================
  private getEyePosition(): Vec3 {
    return {
      x: this.physics.pos.x,
      y: this.physics.pos.y + this.physics.eyeHeight - this.landingCompress,
      z: this.physics.pos.z
    };
  }

  private getLookDirection(includeShake = false): Vec3 {
    const p = clamp(
      this.pitch + (includeShake ? this.shake.x - this.accelTilt : 0),
      -1.42,
      1.42
    );
    const y = this.yaw + (includeShake ? this.shake.y : 0);
    const cosP = Math.cos(p);
    return {
      x: cosP * Math.cos(y),
      y: Math.sin(p),
      z: cosP * Math.sin(y)
    };
  }

  private addCameraShake(pitchImpulse: number, yawImpulse: number, rollImpulse: number): void {
    this.shakeVelocity.x += pitchImpulse;
    this.shakeVelocity.y += yawImpulse;
    this.shakeVelocity.z += rollImpulse;
  }

  private buildCurrentCollisionWorld(): CollisionWorld {
    return buildStageCollisionWorld(
      this.stage,
      this.isWardenDefeated(),
      this.isBossDefeated(),
      this.decks
    );
  }

  private projectWorldToViewport(worldPos: Vec3): { x: number; y: number } | null {
    const rect = this.viewportEl.getBoundingClientRect();
    if (rect.width < 16 || rect.height < 16) return null;
    this.sceneManager.camera.updateMatrixWorld();
    this.projScratch.set(worldPos.x, worldPos.y, worldPos.z);
    this.projScratch.project(this.sceneManager.camera);
    if (this.projScratch.z > 1.02 || this.projScratch.z < -1) return null;
    const sx = (this.projScratch.x * 0.5 + 0.5) * rect.width;
    const sy = (-this.projScratch.y * 0.5 + 0.5) * rect.height;
    return {
      x: clamp(sx, 36, rect.width - 36),
      y: clamp(sy, 32, rect.height - 32)
    };
  }

  private computeAdsTargetAssist(): { deltaYaw: number; deltaPitch: number } | null {
    const eye = this.getEyePosition();
    const look = this.getLookDirection(false);
    const world = this.buildCurrentCollisionWorld();
    let bestScore = 0.9925; // ~7 deg acquisition cone in ADS
    let bestYaw = 0;
    let bestPitch = 0;
    let found = false;

    for (const enemy of this.enemies) {
      if (enemy.hp <= 0) continue;
      if ((enemy.type === "boss" || enemy.type === "warden") && enemy.phase !== "exposed") continue;
      const aimY =
        enemy.type === "walker"
          ? enemy.pos.y + 1.88
          : enemy.type === "target"
            ? enemy.pos.y + 1.56
            : enemy.type === "boss"
              ? enemy.pos.y + 1.48
              : enemy.pos.y;
      const aimX =
        enemy.type === "boss" || enemy.type === "warden" ? enemy.pos.x - 1.55 : enemy.pos.x;
      const dx = aimX - eye.x;
      const dy = aimY - eye.y;
      const dz = enemy.pos.z - eye.z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist < 1.2 || dist > 58) continue;
      const dir = { x: dx / dist, y: dy / dist, z: dz / dist };
      const dot = dir.x * look.x + dir.y * look.y + dir.z * look.z;
      if (dot <= bestScore) continue;
      if (raycastWorld(eye, dir, dist - 0.35, world) !== null) continue;

      const targetYaw = Math.atan2(dz, dx);
      let dYaw = targetYaw - this.yaw;
      while (dYaw > Math.PI) dYaw -= Math.PI * 2;
      while (dYaw < -Math.PI) dYaw += Math.PI * 2;
      const targetPitch = Math.asin(clamp(dir.y, -0.98, 0.98));
      bestScore = dot;
      bestYaw = dYaw;
      bestPitch = targetPitch - this.pitch;
      found = true;
    }

    return found ? { deltaYaw: bestYaw, deltaPitch: bestPitch } : null;
  }

  private computeTacticalLaserSight(
    eyePos: Vec3,
    lookDir: Vec3,
    collisionWorld: CollisionWorld
  ): { origin: Vec3; target: Vec3 } | null {
    if (
      this.arsenal.activeWeapon === "dagger" ||
      this.arsenal.reloadTimer > 0 ||
      this.arsenal.shieldTimer > 0 ||
      this.physics.sprinting
    ) {
      return null;
    }
    const maxRange = 64;
    const wallDist = raycastWorld(eyePos, lookDir, maxRange, collisionWorld);
    const limit = wallDist ?? maxRange;
    const enemyHit = raycastEnemies(eyePos, lookDir, limit, this.enemies, this.stage.index);
    const hitDist = enemyHit ? enemyHit.distance : limit;

    const rightX = -Math.sin(this.yaw);
    const rightZ = Math.cos(this.yaw);
    const hipSide = (1 - this.viewmodel.adsBlend * 0.85) * 0.14;
    const origin: Vec3 = {
      x: eyePos.x + lookDir.x * 0.52 + rightX * hipSide,
      y: eyePos.y + lookDir.y * 0.52 - 0.095,
      z: eyePos.z + lookDir.z * 0.52 + rightZ * hipSide
    };
    const target: Vec3 = {
      x: eyePos.x + lookDir.x * hitDist,
      y: eyePos.y + lookDir.y * hitDist,
      z: eyePos.z + lookDir.z * hitDist
    };
    return { origin, target };
  }

  private isBossDefeated(): boolean {
    return !this.enemies.some(e => e.type === "boss" && e.hp > 0);
  }

  private isWardenDefeated(): boolean {
    if (!this.stage.warden) return true;
    return !this.enemies.some(e => e.type === "warden" && e.hp > 0);
  }

  private tryShoot(): void {
    if (this.mode !== "playing") return;
    const weaponBefore = this.arsenal.activeWeapon;
    const specialKind = this.arsenal.specialKind;
    const eyePos = this.getEyePosition();
    const lookDir = this.getLookDirection();
    const isAds = this.viewmodel.adsBlend > 0.65;

    if (
      weaponBefore === "rifle" &&
      this.arsenal.magAmmo <= 0 &&
      this.arsenal.reserveAmmo <= 0 &&
      this.arsenal.fireCooldown <= 0
    ) {
      this.sound.playCue("emptyClick");
      this.arsenal.fireCooldown = 0.26;
      this.hud.pushBanner(
        `主步枪弹药耗尽 · 按 [${this.keyLabel("slot2")}] 切换龙牙爪刀近战突进或寻找弹药箱`,
        2.2
      );
      return;
    }

    const prevReload = this.arsenal.reloadTimer;
    const shots = fireActiveWeapon(this.arsenal, eyePos, lookDir, isAds);
    if (shots.length === 0) {
      if (prevReload === 0 && this.arsenal.reloadTimer > 0) {
        this.sound.playReloadStart();
      }
      return;
    }

    this.projectiles.push(...shots);
    const shotColor = shots[0].color;
    this.viewmodel.triggerShotEffects(weaponBefore, shotColor);
    this.sceneManager.flashMuzzle(shots[0].pos, shotColor);

    if (weaponBefore === "special" && specialKind) {
      // Ported Hollow Wake 3-strand branching plasma induction arc ribbon + shockwave
      const collisionWorld = this.buildCurrentCollisionWorld();
      const maxReach = specialKind === "pulse" ? 52 : 20;
      const wallDist = raycastWorld(eyePos, lookDir, maxReach, collisionWorld);
      const limit = wallDist ?? maxReach;
      const enemyHit = raycastEnemies(eyePos, lookDir, limit, this.enemies, this.stage.index);
      const contactDist = enemyHit ? enemyHit.distance : limit;
      const contactPt: Vec3 = {
        x: eyePos.x + lookDir.x * contactDist,
        y: eyePos.y + lookDir.y * contactDist,
        z: eyePos.z + lookDir.z * contactDist
      };
      this.sceneManager.spawnPlasmaBolt(shots[0].pos, contactPt, specialKind);
      if (specialKind === "pulse") {
        this.sceneManager.triggerShockwave(shots[0].pos, "#6eeeff", 0.55, 0.42);
      }
    }

    if (weaponBefore === "rocket") {
      this.sound.playWeaponFire("rocket");
    } else if (weaponBefore === "special" && specialKind) {
      this.sound.playWeaponFire(specialKind);
    } else {
      this.sound.playWeaponFire("rifle");
    }

    // Crisp camera recoil kick + damped spring screen shake (PlayerScreenShake)
    const kickScale = weaponBefore === "rocket" ? 2.2 : weaponBefore === "special" ? 1.45 : 1.0;
    const sideSign = Math.random() < 0.5 ? -1 : 1;
    this.pitch = clamp(this.pitch + (isAds ? 0.0068 : 0.0115) * kickScale, -1.32, 1.32);
    this.yaw += (Math.random() - 0.5) * (isAds ? 0.0022 : 0.0045) * kickScale;
    this.addCameraShake(
      (isAds ? 0.12 : 0.2) * kickScale,
      sideSign * 0.06 * kickScale,
      sideSign * (isAds ? 0.14 : 0.24) * kickScale
    );
  }

  private tryDaggerAttack(heavy: boolean, worldOverride?: CollisionWorld): void {
    if (this.mode !== "playing") return;
    const swing = tryTriggerDaggerAttack(this.arsenal, heavy);
    if (!swing) return;
    this.beginDaggerSwing(
      swing.heavy,
      swing.comboSide as 1 | -1,
      worldOverride ?? this.buildCurrentCollisionWorld()
    );
  }

  private beginDaggerSwing(
    heavy: boolean,
    comboSide: 1 | -1,
    collisionWorld: CollisionWorld
  ): void {
    // Flush any nearly-finished pending strike so rapid combo inputs never drop damage
    if (this.pendingDaggerStrike) {
      this.resolveDaggerContact(
        this.pendingDaggerStrike.heavy,
        this.pendingDaggerStrike.comboSide,
        collisionWorld
      );
      this.pendingDaggerStrike = null;
    }

    this.viewmodel.triggerDaggerSwingImpulse(heavy, comboSide);
    this.sound.playCue(heavy ? "daggerHeavy" : "daggerSlash");
    // Schedule impact & forward surge right as the blade crosses the center crosshair (~62ms light / ~110ms heavy)!
    this.pendingDaggerStrike = {
      delay: heavy ? 0.11 : 0.062,
      lungeTriggered: !heavy,
      heavy,
      comboSide
    };
  }

  private resolveDaggerContact(
    heavy: boolean,
    comboSide: 1 | -1,
    collisionWorld: CollisionWorld
  ): void {
    if (heavy) {
      this.addCameraShake(-0.18, 0, 0.22 * comboSide);
    } else {
      this.addCameraShake(-0.07, -0.09 * comboSide, -0.16 * comboSide);
    }

    const res = resolveDaggerStrike(
      this.getEyePosition(),
      this.getLookDirection(false),
      this.enemies,
      this.orbs,
      collisionWorld,
      heavy,
      this.stage.index
    );

    if (res.kind === "orb") {
      this.viewmodel.triggerDaggerHitImpulse("flesh", heavy);
      this.sceneManager.spawnSparks(res.pos, "#7cf6ff", 14, 1.3, false);
      this.sceneManager.spawnPlasmaBolt(this.getEyePosition(), res.pos, "orb");
      this.sceneManager.triggerShockwave(res.pos, "#7cf6ff", 0.55, 0.4);
      this.hud.triggerHitmarker("crit");
      this.sound.playCue("daggerHit");
    } else if (res.kind === "armor") {
      this.viewmodel.triggerDaggerHitImpulse("armor", heavy);
      this.sceneManager.spawnSparks(res.pos, "#9ad4e8", 12, 1.15, false);
      this.sound.playHitmarker("armor");
      this.addCameraShake(0.22, 0, -0.26 * comboSide);
      if (res.chipDamage > 0) {
        this.applyEnemyDamage(res.enemy, res.chipDamage, "normal", res.pos);
      } else {
        this.hud.triggerHitmarker("armor");
        const pt = this.projectWorldToViewport(res.pos);
        if (pt) this.hud.spawnWorldHitFeedback(pt.x, pt.y, 0, "armor");
      }
    } else if (res.kind === "enemy") {
      this.viewmodel.triggerDaggerHitImpulse("flesh", heavy);
      this.sound.playCue("daggerHit");
      this.applyEnemyDamage(res.enemy, res.damage, res.isCrit ? "crit" : "normal", res.pos);
    } else if (res.kind === "wall") {
      // Metallic blade sparks, clang & wrist rebound on solid bridge deck, railing, or cover!
      this.viewmodel.triggerDaggerHitImpulse("wall", heavy);
      this.sceneManager.spawnSparks(res.pos, "#aef6ff", 9, 0.95, true);
      this.sound.playCue("wallClang");
      this.addCameraShake(0.14, 0, -0.2 * comboSide);
    }
  }

  private performQuickMelee(): void {
    if (this.arsenal.activeWeapon === "dagger") {
      this.tryDaggerAttack(false);
      return;
    }
    if (this.arsenal.meleeCooldown > 0) return;
    this.arsenal.meleeCooldown = MELEE_COOLDOWN;
    this.arsenal.meleeAnim = MELEE_ANIM_TIME;
    this.sound.playCue("knife");

    const collisionWorld = this.buildCurrentCollisionWorld();
    const res = tryMeleeStrike(
      this.getEyePosition(),
      this.getLookDirection(false),
      this.enemies,
      this.orbs,
      collisionWorld
    );
    if (res.kind === "orb") {
      this.sceneManager.spawnSparks(res.pos, "#7cf6ff", 12, 1.2, false);
      this.sceneManager.spawnPlasmaBolt(this.getEyePosition(), res.pos, "orb");
      this.hud.triggerHitmarker("crit");
      this.sound.playHitmarker("crit");
    } else if (res.kind === "armor") {
      this.sceneManager.spawnSparks(res.pos, "#9ad4e8", 9, 1.0, false);
      this.hud.triggerHitmarker("armor");
      this.sound.playHitmarker("armor");
      const pt = this.projectWorldToViewport(res.pos);
      if (pt) this.hud.spawnWorldHitFeedback(pt.x, pt.y, 0, "armor");
    } else if (res.kind === "enemy") {
      this.sound.playCue("daggerHit");
      this.applyEnemyDamage(res.enemy, res.damage, "crit", res.pos);
    }
  }

  private applyEnemyDamage(
    enemy: EnemyInstance,
    damage: number,
    hitStyle: "normal" | "crit",
    hitPos: Vec3
  ): void {
    if (enemy.hp <= 0) return;
    const willKill = enemy.hp - damage <= 0;
    enemy.hp = Math.max(0, enemy.hp - damage);
    enemy.hitFlash = 0.14;
    enemy.flinch = Math.max(enemy.flinch ?? 0, hitStyle === "crit" ? 0.85 : 0.45);

    this.sceneManager.spawnSparks(
      hitPos,
      willKill ? "#ffe07d" : hitStyle === "crit" ? "#ff684a" : "#ffd88a",
      willKill ? 18 : hitStyle === "crit" ? 12 : 6,
      willKill ? 1.45 : hitStyle === "crit" ? 1.25 : 0.9,
      true
    );

    const feedbackKind = willKill ? "kill" : hitStyle;
    this.hud.triggerHitmarker(feedbackKind);
    const screenPt = this.projectWorldToViewport(hitPos);
    if (screenPt) {
      this.hud.spawnWorldHitFeedback(screenPt.x, screenPt.y, damage, feedbackKind);
    }
    this.sound.playHitmarker(hitStyle);

    if (willKill || (hitStyle === "crit" && damage >= 4)) {
      this.hitstopTimer = Math.max(this.hitstopTimer, willKill ? 0.026 : 0.018);
    }

    if (enemy.hp > 0) return;

    // Enemy defeated!
    this.sound.playCue("killConfirm");
    this.addCameraShake(0.24, 0, (Math.random() - 0.5) * 0.45);
    this.defeatedIds.add(enemy.id);
    this.sceneManager.flashExplosion(enemy.pos);
    this.sound.playSpatialCue("enemyDown", enemy.pos, 1.05);

    if (enemy.type === "boss") {
      const pts = this.stage.boss.score;
      this.score += pts;
      this.hud.pushScorePopup(pts, `击破 ${this.stage.boss.name}`);
      this.orbs = [];
      this.projectiles = this.projectiles.filter(p => !p.enemy);
      this.hud.pushBanner(
        this.stage.index === 3
          ? "双塔守卫已瘫痪 · 向前冲上平台接通湘江停火塔！"
          : `${this.stage.boss.name}已摧毁 · 前往前方信标突破口`,
        4.5
      );
    } else if (enemy.type === "warden") {
      const pts = this.stage.warden?.score ?? 600;
      this.score += pts;
      this.hud.pushScorePopup(pts, "击破 浮桥涡翼巡卫");
      this.orbs = [];
      this.hud.pushBanner("浮桥能量闸门已解除 · 继续推进", 3.6);
    } else {
      const pts = ENEMY_SCORES[enemy.type];
      const nameMap = { target: "战术标靶", walker: "巡逻机甲", drone: "旋翼无人机" };
      this.score += pts;
      this.hud.pushScorePopup(pts, nameMap[enemy.type]);
    }
  }

  private damagePlayer(amount: number, sourceLabel: string, sourcePos: Vec3 | null): void {
    if (this.mode !== "playing" || this.invulnTimer > 0) return;
    this.shield = Math.max(0, this.shield - amount);
    this.invulnTimer = 0.95;
    this.damageOpticalPulse = 1.0;
    this.addCameraShake(0.24, (Math.random() - 0.5) * 0.16, (Math.random() - 0.5) * 0.32);
    this.sound.playCue("playerHit");
    this.hud.triggerDamageArc(sourcePos, this.physics.pos, this.yaw);

    if (this.shield > 0) return;

    // Player downed!
    this.lives--;
    const sec = this.stage.sections[this.sectionIndex] ?? this.stage.sections[0];
    this.reviews[this.levelIndex].downs.push({
      section: sec.name,
      progress: Math.round((this.physics.pos.x / this.stage.goalX) * 100),
      source: sourceLabel
    });

    this.releaseMouseLock();
    this.fireHeld = false;
    this.adsHeld = false;
    this.mode = this.lives > 0 ? "lost" : "failed";
    this.showCurrentOverlay();
    this.syncAudioBar();
  }

  // ===========================================================================
  // Frame Update Loop
  // ===========================================================================
  private frameLoop(nowMs: number): void {
    const dt = Math.min(0.05, Math.max(0.001, (nowMs - this.lastFrameMs) / 1000));
    this.lastFrameMs = nowMs;
    const timeSec = nowMs / 1000;

    this.damageOpticalPulse = Math.max(0, this.damageOpticalPulse - dt * 2.35);
    this.sceneManager.beginFrame();

    if (this.mode === "intro") {
      this.stepIntro(dt);
    } else if (this.mode === "playing") {
      this.stepGameplay(dt, timeSec);
    } else if (this.mode === "photo") {
      this.stepPhotoMode(dt, timeSec);
    } else if (this.mode === "ending") {
      this.stepEnding(dt, timeSec);
    } else {
      this.sync3DPreview(timeSec);
    }

    this.sceneManager.render({
      timeSec,
      dt,
      damagePulse: this.mode === "photo" ? 0 : this.damageOpticalPulse,
      shieldRatio: this.mode === "playing" ? this.shield / MAX_SHIELD : 1,
      shieldActive: this.mode === "playing" && this.arsenal.shieldTimer > 0
    });
    if (
      this.mode === "playing" ||
      this.mode === "ending" ||
      (this.mode === "photo" && this.photoOrbit.showViewmodel)
    ) {
      this.viewmodel.renderOverlay(this.sceneManager.renderer);
    }

    // Measure full-frame FPS & GPU draw calls / triangles after all passes complete
    this.fpsAccumSec += dt;
    this.fpsFrames++;
    if (this.fpsAccumSec >= 0.5) {
      this.currentFps = Math.round(this.fpsFrames / this.fpsAccumSec);
      this.fpsAccumSec = 0;
      this.fpsFrames = 0;
    }
    const telemetry = this.sceneManager.getRenderTelemetry();
    this.hud.updatePerfTelemetry(this.showPerfStats, {
      fps: this.currentFps,
      ...telemetry
    });

    requestAnimationFrame(ts => this.frameLoop(ts));
  }

  private stepPhotoMode(dt: number, timeSec: number): void {
    this.photoOrbit.stepControls(this.keys, dt);
    const pose = this.photoOrbit.compose(this.getEyePosition());
    this.sound.updateListener(pose.eyePos, pose.lookDir);

    this.sceneManager.updateFrame({
      eyePos: pose.eyePos,
      lookDir: pose.lookDir,
      cameraRoll: pose.cameraRoll,
      fov: pose.fov,
      instantFov: true,
      decks: this.decks,
      enemies: this.enemies,
      orbs: this.orbs,
      projectiles: this.projectiles,
      supplies: this.supplies,
      gear: this.gear,
      wardenDone: this.isWardenDefeated(),
      bossDone: this.isBossDefeated(),
      endingTime: 0,
      timeSec,
      dt: 0,
      playerPos: this.physics.pos,
      playerSpeed: 0
    });

    this.hud.renderPhotoModeHud({
      fov: pose.fov,
      rollDeg: Math.round((pose.cameraRoll * 180) / Math.PI),
      showViewmodel: pose.showViewmodel,
      legendVisible: pose.legendVisible
    });
  }

  private stepIntro(dt: number): void {
    if (!shouldAdvanceIntro(this.hud.isKeymapOpen())) {
      this.sound.stopStoryVoice();
      return;
    }
    this.introTime += dt;
    const chapterIdx = this.isEpilogue ? 4 : this.levelIndex;
    const story = STORIES[chapterIdx];
    const { beatIdx, beatCueTime } = this.hud.updateIntro(chapterIdx, this.introTime);
    this.sound.syncStoryVoice(chapterIdx, beatIdx, this.introTime, beatCueTime);

    if (this.introTime >= story.duration) {
      this.finishIntro();
    }
  }

  private stepGameplay(rawDt: number, timeSec: number): void {
    // Tactile micro-hitstop slows world simulation briefly while camera/viewmodel springs keep vibrating
    let dt = rawDt;
    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - rawDt);
      dt = rawDt * 0.18;
    }

    this.invulnTimer = Math.max(0, this.invulnTimer - rawDt);
    this.daggerLungeTimer = Math.max(0, this.daggerLungeTimer - rawDt);
    this.locatorPulseTimer = Math.max(0, this.locatorPulseTimer - rawDt);
    this.landingCompress *= Math.exp(-rawDt * 13);

    // Smooth 180-degree tactical quick-turn (ported from Hollow Wake orpheus-run.js)
    if (this.quickTurnRemaining > 0) {
      const qt = stepQuickTurn(this.quickTurnRemaining, rawDt);
      this.yaw += qt.deltaYaw;
      this.quickTurnRemaining = qt.remaining;
    }

    // Solve 2nd-order camera screen shake & strafe tilt (How to Fish PlayerScreenShake + _walkTiltAmount)
    advanceRecoil(this.shake, this.shakeVelocity, 235, 22, rawDt);

    // Optional keyboard arrow look fallback (automatically disabled for any arrow key bound to gameplay)
    const lookRight = !this.isCodeBoundToAnyAction("ArrowRight") && this.keys.has("ArrowRight");
    const lookLeft = !this.isCodeBoundToAnyAction("ArrowLeft") && this.keys.has("ArrowLeft");
    const lookUp = !this.isCodeBoundToAnyAction("ArrowUp") && this.keys.has("ArrowUp");
    const lookDown = !this.isCodeBoundToAnyAction("ArrowDown") && this.keys.has("ArrowDown");
    const keyTurn = (Number(lookRight) - Number(lookLeft)) * 2.1 * rawDt;
    const keyPitch = (Number(lookUp) - Number(lookDown)) * 1.6 * rawDt;
    if (keyTurn !== 0 || keyPitch !== 0) {
      this.yaw += keyTurn;
      this.pitch = clamp(this.pitch + keyPitch, -1.32, 1.32);
    }

    // 1 & 2. Sub-stepped 60Hz Moving Decks + Player 3D Kinematics (ported from Hollow Wake entry-module.js)
    const forwardInput =
      Number(isActionActive(this.keyBindings, "moveForward", this.keys)) -
      Number(isActionActive(this.keyBindings, "moveBackward", this.keys));
    const rightInput =
      Number(isActionActive(this.keyBindings, "moveRight", this.keys)) -
      Number(isActionActive(this.keyBindings, "moveLeft", this.keys));
    const targetWalkRoll =
      -rightInput * 0.017 * (1 - this.viewmodel.adsBlend * 0.65) +
      (this.physics.slideTimer > 0 ? 0.035 : 0);
    this.walkRoll += (targetWalkRoll - this.walkRoll) * Math.min(1, rawDt * 12);

    const crouchHeld = isActionActive(this.keyBindings, "crouchHold", this.keys);
    const wantsCrouch = crouchHeld || this.crouchToggled;
    const isDagger = this.arsenal.activeWeapon === "dagger";
    const wantsSprint =
      isActionActive(this.keyBindings, "sprint", this.keys) &&
      forwardInput > 0 &&
      !this.adsHeld &&
      (isDagger || (!this.fireHeld && this.arsenal.fireCooldown <= 0.02));

    let collisionWorld = this.buildCurrentCollisionWorld();
    const lungeBoost = this.daggerLungeTimer > 0 ? 5.6 * (this.daggerLungeTimer / 0.16) : 0;
    const wasGrounded = this.physics.grounded;
    const preFallSpeed = Math.max(0, -this.physics.vel.y);
    const { steps: physSteps, subDt } = partitionSimulationSubsteps(dt, 0.017);
    let fellInGap = false;
    let jumpPending = this.jumpQueued;
    this.jumpQueued = false;

    for (let s = 0; s < physSteps; s++) {
      this.levelTime += subDt;
      updateMovingDecks(this.decks, this.levelTime);
      collisionWorld = this.buildCurrentCollisionWorld();
      const subRes = stepPlayerPhysics(
        this.physics,
        {
          forward: forwardInput,
          right: rightInput,
          yaw: this.yaw,
          sprint: wantsSprint,
          crouch: wantsCrouch,
          jumpPressed: jumpPending,
          ads: this.adsHeld && !isDagger,
          daggerEquipped: isDagger,
          lungeBoost
        },
        collisionWorld,
        subDt
      );
      jumpPending = false;
      if (subRes.fellInGap) {
        fellInGap = true;
        break;
      }
    }

    const onMetalDeck =
      this.stage.theme === "factory" ||
      this.stage.theme === "river" ||
      this.physics.rideId !== null ||
      this.physics.pos.y > 0.45;

    // Tactile landing knee compression & physicalized landing thud
    if (!wasGrounded && this.physics.grounded && preFallSpeed > 2.1 && !fellInGap) {
      this.landingCompress = Math.min(0.14, preFallSpeed * 0.014);
      this.addCameraShake(Math.min(0.2, preFallSpeed * 0.02), 0, 0);
      this.sound.playLandingThud(preFallSpeed, onMetalDeck);
    }

    // Slide scrape cue & rhythmic physicalized footsteps synced to bobPhase
    const isSliding = this.physics.slideTimer > 0;
    if (isSliding && !this.prevSliding && this.physics.grounded) {
      this.sound.playCue("slide");
    }
    this.prevSliding = isSliding;

    const horizSpeed = Math.hypot(this.physics.vel.x, this.physics.vel.z);
    const bobStep = Math.floor(this.physics.bobPhase / Math.PI);
    if (bobStep !== this.prevBobStep) {
      this.prevBobStep = bobStep;
      if (this.physics.grounded && !isSliding && horizSpeed > 1.85) {
        this.sound.playFootstep(this.physics.sprinting, onMetalDeck);
      }
    }

    // Subtle forward acceleration / braking camera pitch impulse (Hollow Wake orpheus-run.js)
    const forwardSpeed =
      this.physics.vel.x * Math.cos(this.yaw) + this.physics.vel.z * Math.sin(this.yaw);
    const rawAccel = clamp((forwardSpeed - this.prevForwardSpeed) / Math.max(0.004, rawDt), -26, 26);
    this.prevForwardSpeed = forwardSpeed;
    this.accelTilt += (rawAccel * 0.00055 - this.accelTilt) * (1 - Math.exp(-rawDt * 11));

    if (fellInGap) {
      this.hud.pushBanner("跌入深沟险段 · 已拉回安全栈桥边缘", 2.4);
      this.damagePlayer(1, "跌落深沟", null);
      if (this.mode !== "playing") return;
    }

    if (this.physics.crouched && Math.hypot(this.physics.vel.x, this.physics.vel.z) < 2.2) {
      this.crouchDuration += dt;
    } else {
      this.crouchDuration = 0;
    }

    // 3. Step Arsenal, Early Mag Refill, Queued Shots & Hold-to-Combo Dagger
    const { reloadCompleted, queuedDaggerAttack } = stepArsenalTimers(this.arsenal, rawDt);
    if (reloadCompleted) {
      this.sound.playReloadComplete();
    }
    if (this.arsenal.activeWeapon !== "dagger") {
      this.pendingDaggerStrike = null;
    } else if (this.pendingDaggerStrike) {
      this.pendingDaggerStrike.delay -= rawDt;
      // Trigger forward lunge boost right as chamber coil finishes (~45ms before peak pierce)
      if (!this.pendingDaggerStrike.lungeTriggered && this.pendingDaggerStrike.delay <= 0.045) {
        this.pendingDaggerStrike.lungeTriggered = true;
        this.daggerLungeTimer = 0.16;
      }
      if (this.pendingDaggerStrike.delay <= 0) {
        const strike = this.pendingDaggerStrike;
        this.pendingDaggerStrike = null;
        this.resolveDaggerContact(strike.heavy, strike.comboSide, collisionWorld);
      }
    }

    if (queuedDaggerAttack) {
      this.beginDaggerSwing(
        queuedDaggerAttack.heavy,
        queuedDaggerAttack.comboSide as 1 | -1,
        collisionWorld
      );
    } else if (this.fireHeld && isDagger) {
      this.tryDaggerAttack(false, collisionWorld);
    } else if (
      (this.fireHeld && this.arsenal.activeWeapon === "rifle") ||
      (this.arsenal.queuedFireTimer > 0 &&
        this.arsenal.fireCooldown <= 0 &&
        this.arsenal.reloadTimer <= 0)
    ) {
      this.tryShoot();
    }

    // 4. Step Checkpoints & Pickups
    this.checkSectionsAndPickups();

    // 5. Step Enemies, Bosses & Bridge Warden Orbs (includes bridge/catwalk railings in cover check)
    const enemyRes = stepEnemiesAndBosses({
      stage: this.stage,
      enemies: this.enemies,
      orbs: this.orbs,
      playerPos: this.physics.pos,
      playerCrouched: this.physics.crouched,
      crouchDuration: this.crouchDuration,
      slowActive: this.arsenal.slowTimer > 0,
      worldBoxes: collisionWorld.boxes,
      dt
    });
    if (enemyRes.spawnedShots.length > 0) {
      this.projectiles.push(...enemyRes.spawnedShots);
      this.sound.playSpatialCue("enemyFire", enemyRes.spawnedShots[0].pos, 0.95);
    }
    for (const cue of enemyRes.cues) {
      if (cue === "enemyFire" && enemyRes.spawnedShots.length > 0) continue;
      this.sound.playCue(cue);
    }
    for (const note of enemyRes.notices) {
      this.hud.pushBanner(note, 3.8);
    }
    if (enemyRes.contactDamageSource) {
      if (this.arsenal.shieldTimer > 0) {
        this.sound.playCue("shieldBlock");
      } else {
        this.damagePlayer(1, enemyRes.contactDamageSource, enemyRes.contactDamagePos);
        if (this.mode !== "playing") return;
      }
    }

    const orbRes = stepEnergyOrbs(
      this.orbs,
      this.physics.pos,
      this.physics.crouched,
      this.arsenal.slowTimer > 0,
      dt
    );
    this.orbs = orbRes.activeOrbs;
    for (const cue of orbRes.cues) {
      this.sound.playCue(cue);
    }
    if (orbRes.hitPlayer) {
      if (this.arsenal.shieldTimer > 0) {
        this.sound.playCue("shieldBlock");
      } else {
        this.damagePlayer(1, "涡翼锁定能量球", orbRes.hitOrbPos);
        if (this.mode !== "playing") return;
      }
    }

    // 6. Step All 3D Projectiles (Raycast Bridges, Ramps, Ferries, Railings & Enemies)
    this.stepProjectiles(dt, collisionWorld);
    if (this.mode !== "playing") return;

    // 7. Dynamic Soundtrack Intensity
    const engagedNearby = this.enemies.some(
      e => e.hp > 0 && e.type !== "target" && Math.abs(e.pos.x - this.physics.pos.x) < 34
    );
    this.sound.updateCombatIntensity(engagedNearby, rawDt);

    // 8. Check Stage Clear Condition
    if (this.isBossDefeated() && this.physics.pos.x >= this.stage.goalX) {
      this.triggerStageEnding();
      return;
    }

    // 9. Update Viewmodel, Tactical Laser Sight, 3D World & Tactical HUD
    this.viewmodel.update(this.arsenal, this.physics, this.adsHeld, timeSec, rawDt);
    const fov =
      HIP_FOV -
      this.viewmodel.adsBlend *
        (this.arsenal.activeWeapon === "special" && this.arsenal.specialKind === "pulse" ? 26 : 18);

    const eyePos = this.getEyePosition();
    const aimLook = this.getLookDirection(false);
    const camLook = this.getLookDirection(true);
    this.sound.updateListener(eyePos, camLook);
    const laser = this.computeTacticalLaserSight(eyePos, aimLook, collisionWorld);

    this.sceneManager.updateFrame({
      eyePos,
      lookDir: camLook,
      cameraRoll: this.walkRoll + this.shake.z,
      fov,
      laserOrigin: laser?.origin ?? null,
      laserTarget: laser?.target ?? null,
      laserAds: this.viewmodel.adsBlend > 0.5,
      decks: this.decks,
      enemies: this.enemies,
      orbs: this.orbs,
      projectiles: this.projectiles,
      supplies: this.supplies,
      gear: this.gear,
      wardenDone: this.isWardenDefeated(),
      bossDone: this.isBossDefeated(),
      endingTime: 0,
      timeSec,
      dt: rawDt,
      playerPos: this.physics.pos,
      playerSpeed: horizSpeed,
      onArcStrike: pos => this.sound.playSpatialCue("arcFault", pos, 0.9)
    });

    this.hud.updateGameplayHud({
      stage: this.stage,
      physics: this.physics,
      arsenal: this.arsenal,
      enemies: this.enemies,
      playerYaw: this.yaw,
      adsBlend: this.viewmodel.adsBlend,
      shield: this.shield,
      lives: this.lives,
      score: this.score,
      wardenDone: this.isWardenDefeated(),
      bossDone: this.isBossDefeated(),
      dt: rawDt
    });

    this.hud.drawTacticalLocator({
      active: this.locatorHold || this.locatorPulseTimer > 0,
      camera: this.sceneManager.camera,
      stage: this.stage,
      playerPos: this.physics.pos,
      playerYaw: this.yaw,
      enemies: this.enemies,
      gear: this.gear,
      supplies: this.supplies,
      wardenDone: this.isWardenDefeated(),
      bossDone: this.isBossDefeated(),
      cleanHud: this.cleanHud
    });
  }

  private checkSectionsAndPickups(): void {
    // Advance checkpoints & apply ammo floor quota (Review Focus #2)
    for (let i = this.sectionIndex + 1; i < this.stage.sections.length; i++) {
      const sec = this.stage.sections[i];
      if (this.physics.pos.x >= sec.x) {
        this.sectionIndex = i;
        const before = getTotalRifleAmmo(this.arsenal);
        applyCheckpointSupply(this.arsenal, sec.ammoFloor);
        const added = getTotalRifleAmmo(this.arsenal) - before;
        this.checkpointSnapshot = this.captureCheckpointSnapshot();
        this.locatorPulseTimer = 3.2;
        this.sound.playCue("pickup");
        this.hud.pushBanner(
          `检查点【${sec.name}】${added > 0 ? ` · 保底补弹 +${added}` : ""} · ${sec.hint}`,
          4.0
        );
      }
    }

    // Supplies
    this.supplies = this.supplies.filter(s => {
      const horiz = Math.hypot(s.x - this.physics.pos.x, s.z - this.physics.pos.z);
      const vert = Math.abs(s.y - (this.physics.pos.y + 0.6));
      if (horiz > 1.55 || vert > 1.7) return true;

      if (s.type === "ammo") {
        const amt = s.amount ?? 16;
        this.arsenal.reserveAmmo += amt;
        this.collectedSupplyIds.add(s.id);
        this.sound.playCue("pickup");
        this.hud.pushBanner(`拾取步枪弹药 +${amt}`, 2.0);
        return false;
      }

      if (this.shield < MAX_SHIELD) {
        this.shield = Math.min(MAX_SHIELD, this.shield + 1);
        this.collectedSupplyIds.add(s.id);
        this.sound.playCue("pickup");
        this.hud.pushBanner("战术护盾充能 +1", 2.0);
        return false;
      }
      return true;
    });

    // Special Gear
    this.gear = this.gear.filter(g => {
      const horiz = Math.hypot(g.x - this.physics.pos.x, g.z - this.physics.pos.z);
      const vert = Math.abs(g.y - (this.physics.pos.y + 0.6));
      if (horiz > 1.65 || vert > 1.8) return true;

      this.collectedGearIds.add(g.id);
      this.sound.playCue("pickup");
      if (g.type === "weapon") {
        const amt = g.amount ?? 8;
        this.arsenal.specialAmmo += amt;
        selectWeapon(this.arsenal, "special");
        this.hud.pushBanner(`已装备【${this.stage.special?.label}】×${this.arsenal.specialAmmo}`, 3.0);
      } else if (g.type === "guard") {
        this.arsenal.hasShieldCharge = true;
        this.hud.pushBanner(
          `获得【中南校徽防暴盾】· 按 [${this.keyLabel("shield")}] 展开 1.0s 正面格挡`,
          3.2
        );
      } else if (g.type === "slow") {
        this.arsenal.slowTimer = SLOW_MODULE_DURATION;
        this.hud.pushBanner("战术缓速力场已启动 · 敌军火力与机动减速 12s", 3.2);
      } else if (g.type === "rocket") {
        this.arsenal.rocketState = "held";
        selectWeapon(this.arsenal, "rocket");
        this.hud.pushBanner("已装备【单兵高爆火箭筒】· 远离目标 7.5m 以上发射！", 3.5);
      }
      return false;
    });
  }

  private stepProjectiles(dt: number, collisionWorld: CollisionWorld): void {
    const slowScale = this.arsenal.slowTimer > 0 ? 0.6 : 1.0;
    const eyePos = this.getEyePosition();

    for (const proj of this.projectiles) {
      if (proj.life <= 0) continue;

      if (!proj.enemy) {
        // Player ballistic / pulse / RPG round (blocked by ALL bridges, decks, ramps, ferries & railings!)
        const stepX = proj.vel.x * dt;
        const stepY = proj.vel.y * dt;
        const stepZ = proj.vel.z * dt;
        const stepDist = Math.hypot(stepX, stepY, stepZ) || 0.001;
        const dir = { x: stepX / stepDist, y: stepY / stepDist, z: stepZ / stepDist };

        const wallHitDist = raycastWorld(proj.pos, dir, stepDist, collisionWorld);
        const maxEnemyDist = wallHitDist ?? stepDist;

        // Check Bridge Warden energy orbs along ray
        if (!proj.rocket) {
          let hitOrb = false;
          for (const orb of this.orbs) {
            if (orb.life <= 0) continue;
            const ox = orb.pos.x - proj.pos.x;
            const oy = orb.pos.y - proj.pos.y;
            const oz = orb.pos.z - proj.pos.z;
            const along = clamp(ox * dir.x + oy * dir.y + oz * dir.z, 0, maxEnemyDist);
            const perpSq =
              (ox - dir.x * along) ** 2 + (oy - dir.y * along) ** 2 + (oz - dir.z * along) ** 2;
            if (perpSq <= 0.48 * 0.48) {
              orb.life = 0;
              this.sceneManager.spawnSparks(orb.pos, "#7cf6ff", 10, 1.1, false);
              this.hud.triggerHitmarker("normal");
              this.sound.playHitmarker("normal");
              hitOrb = true;
              if (!proj.piercing) break;
            }
          }
          if (hitOrb && !proj.piercing) {
            proj.life = 0;
            continue;
          }
        }

        const bulletRadius = proj.rocket ? 0.14 : proj.weapon === "scatter" ? 0.055 : 0.085;
        const enemyHit = raycastEnemies(
          proj.pos,
          dir,
          maxEnemyDist,
          this.enemies,
          this.stage.index,
          proj.hitIds,
          bulletRadius
        );

        if (proj.rocket) {
          const nextY = proj.pos.y + stepY;
          if (enemyHit || wallHitDist !== null || nextY <= 0.05) {
            const impactDist = enemyHit ? enemyHit.distance : (wallHitDist ?? stepDist);
            const blastPos: Vec3 = {
              x: proj.pos.x + dir.x * impactDist,
              y: Math.max(0.1, proj.pos.y + dir.y * impactDist),
              z: proj.pos.z + dir.z * impactDist
            };
            this.sceneManager.flashExplosion(blastPos);
            this.sound.playSpatialCue("explosion", blastPos, 1.15);
            this.addCameraShake(0.45, 0, (Math.random() - 0.5) * 0.7);
            const blastRes = resolveRocketExplosion(blastPos, this.enemies, eyePos);
            for (const h of blastRes.hits) {
              this.applyEnemyDamage(h.enemy, h.damage, "crit", blastPos);
            }
            if (blastRes.selfDamaged) {
              this.damagePlayer(1, "火箭筒近距爆炸波及", blastPos);
            }
            proj.life = 0;
            continue;
          }
        } else if (enemyHit) {
          if (enemyHit.zone === "armor") {
            this.sceneManager.spawnSparks(enemyHit.point, "#9ad4e8", 7, 1.0, false);
            this.hud.triggerHitmarker("armor");
            this.sound.playHitmarker("armor");
            const pt = this.projectWorldToViewport(enemyHit.point);
            if (pt) this.hud.spawnWorldHitFeedback(pt.x, pt.y, 0, "armor");
            if (proj.piercing) {
              proj.hitIds?.add(enemyHit.enemy.id);
              if (wallHitDist !== null) {
                const hitPt = {
                  x: proj.pos.x + dir.x * wallHitDist,
                  y: proj.pos.y + dir.y * wallHitDist,
                  z: proj.pos.z + dir.z * wallHitDist
                };
                this.sceneManager.spawnSparks(hitPt, "#ffd591", 5, 0.85, true);
                proj.life = 0;
                continue;
              }
            } else {
              proj.life = 0;
              continue;
            }
          } else {
            const isCrit = enemyHit.zone === "weakspot" || enemyHit.zone === "core";
            const finalDmg =
              proj.weapon === "pulse" && enemyHit.zone === "weakspot"
                ? 5
                : proj.damage * enemyHit.multiplier;
            this.applyEnemyDamage(
              enemyHit.enemy,
              finalDmg,
              isCrit ? "crit" : "normal",
              enemyHit.point
            );
            if (proj.piercing) {
              proj.hitIds?.add(enemyHit.enemy.id);
              if (wallHitDist !== null) {
                const hitPt = {
                  x: proj.pos.x + dir.x * wallHitDist,
                  y: proj.pos.y + dir.y * wallHitDist,
                  z: proj.pos.z + dir.z * wallHitDist
                };
                this.sceneManager.spawnSparks(hitPt, "#ffd591", 5, 0.85, true);
                proj.life = 0;
                continue;
              }
            } else {
              proj.life = 0;
              continue;
            }
          }
        } else if (wallHitDist !== null) {
          const hitPt = {
            x: proj.pos.x + dir.x * wallHitDist,
            y: proj.pos.y + dir.y * wallHitDist,
            z: proj.pos.z + dir.z * wallHitDist
          };
          this.sceneManager.spawnSparks(hitPt, "#ffd591", 5, 0.85, true);
          this.sound.playSpatialCue("ricochet", hitPt, 0.78);
          proj.life = 0;
          continue;
        }

        proj.pos.x += stepX;
        proj.pos.y += stepY;
        proj.pos.z += stepZ;
        proj.life -= dt;
        continue;
      }

      // Enemy Projectiles, Expanding Shockwave Rings & Twin-Tower Sweeps
      const eDt = dt * slowScale;
      if (proj.ringOrigin && proj.ringSpeed !== undefined) {
        proj.ringRadius = (proj.ringRadius ?? 0.8) + proj.ringSpeed * eDt;
        proj.life -= eDt;
        if (doesEnemyProjectileHitPlayer(proj, this.physics.pos, this.physics.crouched)) {
          this.damagePlayer(proj.damage, "首领环形冲击波", proj.ringOrigin);
          if (this.mode !== "playing") return;
        }
        continue;
      }

      if (proj.towerLane) {
        proj.pos.x += proj.vel.x * eDt;
        proj.life -= eDt;
        if (doesEnemyProjectileHitPlayer(proj, this.physics.pos, this.physics.crouched)) {
          if (doesShieldBlockProjectile(this.arsenal, proj)) {
            this.sound.playCue("shieldBlock");
            proj.life = 0;
          } else {
            this.damagePlayer(proj.damage, "双塔潮汐扫射", {
              x: proj.pos.x,
              y: proj.pos.y,
              z: this.physics.pos.z
            });
            proj.life = 0;
            if (this.mode !== "playing") return;
          }
        }
        continue;
      }

      // Standard 3D enemy tracer (occluded by cover, bridges, ramps, ferries & railings!)
      const sx = proj.vel.x * eDt;
      const sy = proj.vel.y * eDt;
      const sz = proj.vel.z * eDt;
      const sDist = Math.hypot(sx, sy, sz) || 0.001;
      const sDir = { x: sx / sDist, y: sy / sDist, z: sz / sDist };
      const coverHit = raycastWorld(proj.pos, sDir, sDist, collisionWorld);
      if (coverHit !== null) {
        this.sceneManager.spawnSparks(
          {
            x: proj.pos.x + sDir.x * coverHit,
            y: proj.pos.y + sDir.y * coverHit,
            z: proj.pos.z + sDir.z * coverHit
          },
          "#ff9d7a",
          4,
          0.7,
          true
        );
        proj.life = 0;
        continue;
      }

      proj.pos.x += sx;
      proj.pos.y += sy;
      proj.pos.z += sz;
      proj.life -= eDt;

      if (doesEnemyProjectileHitPlayer(proj, this.physics.pos, this.physics.crouched)) {
        if (doesShieldBlockProjectile(this.arsenal, proj)) {
          this.sound.playCue("shieldBlock");
          this.sceneManager.spawnSparks(proj.pos, "#7ef7e1", 8, 0.9, false);
        } else {
          this.damagePlayer(proj.damage, "敌方曳光弹", proj.pos);
        }
        proj.life = 0;
        if (this.mode !== "playing") return;
      }
    }

    this.projectiles = this.projectiles.filter(p => p.life > 0);
  }

  private triggerStageEnding(): void {
    this.mode = "ending";
    this.endingTime = 0.01;
    this.fireHeld = false;
    this.adsHeld = false;
    this.releaseMouseLock();
    this.sound.playCue("explosion");

    const totalRemainingRounds = getTotalRifleAmmo(this.arsenal);
    this.clearAward = calculateStageClearScore(
      this.levelIndex,
      Math.round(this.levelTime),
      totalRemainingRounds
    );
    this.score +=
      this.stage.clearBonus + this.clearAward.timeBonus + this.clearAward.ammoBonus;
    this.reviews[this.levelIndex].rounds = totalRemainingRounds;

    if (this.levelIndex === STAGES.length - 1) {
      const unusedRevives = Math.max(0, this.lives - 1);
      this.score += unusedRevives * POINTS_PER_UNUSED_REVIVE;
      this.hud.pushBanner("湘江停火塔已接通 · 两岸广播同步发射中！", 2.5);
    } else {
      this.hud.pushBanner(`${this.stage.name}突破成功 · 正在整理战区回执...`, 2.5);
    }
    this.syncAudioBar();
  }

  private stepEnding(dt: number, timeSec: number): void {
    this.endingTime += dt;
    this.viewmodel.update(this.arsenal, this.physics, false, timeSec, dt);
    this.sceneManager.updateFrame({
      eyePos: this.getEyePosition(),
      lookDir: this.getLookDirection(),
      fov: HIP_FOV,
      decks: this.decks,
      enemies: this.enemies,
      orbs: this.orbs,
      projectiles: [],
      supplies: this.supplies,
      gear: this.gear,
      wardenDone: true,
      bossDone: true,
      endingTime: this.endingTime,
      timeSec,
      dt
    });

    if (this.endingTime >= 2.05) {
      if (this.levelIndex === STAGES.length - 1) {
        this.startIntro(4, true);
      } else {
        this.mode = "cleared";
        this.showCurrentOverlay();
        this.syncAudioBar();
      }
    }
  }

  private sync3DPreview(timeSec: number): void {
    const camPos =
      this.mode === "title"
        ? { x: 12 + Math.sin(timeSec * 0.25) * 4, y: 3.2, z: Math.cos(timeSec * 0.2) * 3.5 }
        : this.getEyePosition();
    const lookDir =
      this.mode === "title"
        ? { x: 0.96, y: -0.06, z: -0.15 * Math.sin(timeSec * 0.2) }
        : this.getLookDirection();

    this.sceneManager.updateFrame({
      eyePos: camPos,
      lookDir,
      fov: 72,
      decks: this.decks,
      enemies: this.enemies,
      orbs: this.orbs,
      projectiles: this.projectiles,
      supplies: this.supplies,
      gear: this.gear,
      wardenDone: this.isWardenDefeated(),
      bossDone: this.isBossDefeated(),
      endingTime: 0,
      timeSec,
      dt: 0.016
    });
  }
}

window.addEventListener("DOMContentLoaded", () => {
  new YueluBeaconGame();
});
