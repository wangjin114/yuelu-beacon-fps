import type {
  ArsenalState,
  ClearAward,
  EnemyInstance,
  GameMode,
  PlayerPhysicsState,
  StageConfig,
  StageRunReview,
  Vec3
} from "../types.ts";
import { MISSION_RECEIPTS, STORIES, type StoryChapter } from "../generated/story-meta.ts";
import { MAX_SHIELD, POINTS_PER_UNUSED_REVIVE } from "../combat/scoring.ts";
import { STAGES } from "../world/stages.ts";

interface ScoreFeedEntry {
  el: HTMLDivElement;
  life: number;
}

interface WorldHitEntry {
  markerEl: HTMLDivElement;
  numEl: HTMLDivElement;
  baseX: number;
  baseY: number;
  driftX: number;
  rotDeg: number;
  age: number;
  maxLife: number;
}

export interface OverlayActionHandlers {
  onPrimary: () => void;
  onSecondary: () => void;
  onTertiary: () => void;
  onSkipIntro: () => void;
  onToggleMusicStyle: () => void;
  onSelectCustomMusic: (file: File) => void;
  onToggleMute: () => void;
  onTogglePause: () => void;
  onSensitivityChange: (sens: number) => void;
}

export class HudController {
  private readonly viewportEl: HTMLElement;
  private readonly hudEl: HTMLElement;
  private readonly introEl: HTMLElement;
  private readonly overlayEl: HTMLElement;

  // Masthead & footer controls
  private readonly csuEmblemEl: HTMLImageElement;
  private readonly hnuEmblemEl: HTMLImageElement;
  private readonly musicStyleBtn: HTMLButtonElement;
  private readonly musicUploadBtn: HTMLButtonElement;
  private readonly audioFileInput: HTMLInputElement;
  private readonly contrastBtn: HTMLButtonElement;
  private readonly muteBtn: HTMLButtonElement;
  private readonly pauseBtn: HTMLButtonElement;
  private readonly soundStatusEl: HTMLElement;

  // Screen FX
  private readonly lowShieldFx: HTMLElement;
  private readonly shieldActiveFx: HTMLElement;
  private readonly slowActiveFx: HTMLElement;

  // Top HUD
  private readonly compassEl: HTMLElement;
  private readonly stageLabelEl: HTMLElement;
  private readonly objectiveTagEl: HTMLElement;
  private readonly stageProgressEl: HTMLProgressElement;
  private readonly scoreHudEl: HTMLElement;
  private readonly bossHudEl: HTMLElement;
  private readonly bossNameEl: HTMLElement;
  private readonly bossStateEl: HTMLElement;
  private readonly bossHpFillEl: HTMLElement;
  private readonly lockWarningEl: HTMLElement;
  private readonly radioBannerEl: HTMLElement;

  // Reticle, Hitmarker, Damage Arc, World Hit Layer & Score Popups
  private readonly worldHitLayerEl: HTMLElement;
  private readonly crosshairEl: HTMLElement;
  private readonly hitmarkerEl: HTMLElement;
  private readonly damageArcEl: HTMLElement;
  private readonly scoreFeedEl: HTMLElement;

  // Bottom Left & Right HUD
  private readonly shieldBarEls: HTMLElement[];
  private readonly livesCountEl: HTMLElement;
  private readonly knifeStateEl: HTMLElement;
  private readonly buffPillsEl: HTMLElement;
  private readonly weaponTitleEl: HTMLElement;
  private readonly ammoMagEl: HTMLElement;
  private readonly ammoReserveEl: HTMLElement;
  private readonly slot1El: HTMLElement;
  private readonly slot2El: HTMLElement;
  private readonly slot3El: HTMLElement;
  private readonly slot4El: HTMLElement;

  // Story Intro Layer
  private readonly storyCanvas: HTMLCanvasElement;
  private readonly storyCtx: CanvasRenderingContext2D;
  private readonly storyFilmEl: HTMLVideoElement;
  private readonly dossierKickerEl: HTMLElement;
  private readonly introTitleEl: HTMLElement;
  private readonly introLocationEl: HTMLElement;
  private readonly commsSpeakerEl: HTMLElement;
  private readonly commsCaptionEl: HTMLElement;
  private readonly skipBtn: HTMLButtonElement;

  // Menu Overlay Layer
  private readonly menuOverlineEl: HTMLElement;
  private readonly menuTitleEl: HTMLElement;
  private readonly menuDescEl: HTMLElement;
  private readonly menuScoreEl: HTMLElement;
  private readonly menuAwardEl: HTMLElement;
  private readonly menuReviveEl: HTMLElement;
  private readonly primaryBtn: HTMLButtonElement;
  private readonly secondaryBtn: HTMLButtonElement;
  private readonly tertiaryBtn: HTMLButtonElement;
  private readonly sensSlider: HTMLInputElement;
  private readonly sensValEl: HTMLElement;
  private readonly runReviewEl: HTMLDetailsElement;
  private readonly runReviewListEl: HTMLUListElement;

  // Embedded media caches
  private schoolBadgeUri = "";
  private robotBadgeUri = "";
  private encodedFilms: string[] | null = null;
  private plateImages: (HTMLImageElement | null)[] = [];
  private activeFilmChapter = -1;
  private activeFilmUrl = "";
  private filmUnavailable = false;

  // Transient HUD timers
  private bannerTimer = 0;
  private hitmarkerTimer = 0;
  private damageArcTimer = 0;
  private damageArcAngleDeg = 0;
  private scoreEntries: ScoreFeedEntry[] = [];
  private worldHits: WorldHitEntry[] = [];
  private highContrast = false;

  constructor(handlers: OverlayActionHandlers) {
    const q = <T extends HTMLElement>(id: string): T => {
      const el = document.getElementById(id);
      if (!el) throw new Error(`Missing required HUD element #${id}`);
      return el as T;
    };

    this.viewportEl = q("viewport");
    this.hudEl = q("hud");
    this.introEl = q("intro");
    this.overlayEl = q("overlay");

    this.csuEmblemEl = q("csu-emblem");
    this.hnuEmblemEl = q("hnu-emblem");
    this.musicStyleBtn = q("music-style-btn");
    this.musicUploadBtn = q("music-upload-btn");
    this.audioFileInput = q("audio-file");
    this.contrastBtn = q("contrast-btn");
    this.muteBtn = q("mute-btn");
    this.pauseBtn = q("pause-btn");
    this.soundStatusEl = q("sound-status");

    this.lowShieldFx = q("low-shield-fx");
    this.shieldActiveFx = q("shield-active-fx");
    this.slowActiveFx = q("slow-active-fx");

    this.compassEl = q("compass-strip");
    this.stageLabelEl = q("stage-label");
    this.objectiveTagEl = q("objective-tag");
    this.stageProgressEl = q("stage-progress");
    this.scoreHudEl = q("score-hud");
    this.bossHudEl = q("boss-hud");
    this.bossNameEl = q("boss-name");
    this.bossStateEl = q("boss-state");
    this.bossHpFillEl = q("boss-hp-fill");
    this.lockWarningEl = q("lock-warning");
    this.radioBannerEl = q("radio-banner");

    this.worldHitLayerEl = q("world-hit-layer");
    this.crosshairEl = q("crosshair");
    this.hitmarkerEl = q("hitmarker");
    this.damageArcEl = q("damage-arc");
    this.scoreFeedEl = q("score-feed");

    const shieldBarsContainer = q("shield-bars");
    this.shieldBarEls = Array.from(shieldBarsContainer.querySelectorAll("i"));
    this.livesCountEl = q("lives-count");
    this.knifeStateEl = q("knife-state");
    this.buffPillsEl = q("buff-pills");
    this.weaponTitleEl = q("weapon-title");
    this.ammoMagEl = q("ammo-mag");
    this.ammoReserveEl = q("ammo-reserve");
    this.slot1El = q("slot-1");
    this.slot2El = q("slot-2");
    this.slot3El = q("slot-3");
    this.slot4El = q("slot-4");

    this.storyCanvas = q("story-canvas");
    this.storyCtx = this.storyCanvas.getContext("2d")!;
    this.storyFilmEl = q("story-film");
    this.dossierKickerEl = q("dossier-kicker");
    this.introTitleEl = q("intro-title");
    this.introLocationEl = q("intro-location");
    this.commsSpeakerEl = q("comms-speaker");
    this.commsCaptionEl = q("comms-caption");
    this.skipBtn = q("skip-btn");

    this.menuOverlineEl = q("menu-overline");
    this.menuTitleEl = q("menu-title");
    this.menuDescEl = q("menu-desc");
    this.menuScoreEl = q("menu-score");
    this.menuAwardEl = q("menu-award");
    this.menuReviveEl = q("menu-revive");
    this.primaryBtn = q("primary-btn");
    this.secondaryBtn = q("secondary-btn");
    this.tertiaryBtn = q("tertiary-btn");
    this.sensSlider = q("sens-slider");
    this.sensValEl = q("sens-val");
    this.runReviewEl = q("run-review");
    this.runReviewListEl = q("run-review-list");

    this.loadEmbeddedAssets();
    this.bindEvents(handlers);
  }

  private loadEmbeddedAssets(): void {
    // 1. Campus Emblems (#campus-emblems)
    const emblemsEl = document.getElementById("campus-emblems");
    if (emblemsEl?.textContent) {
      try {
        const parsed = JSON.parse(emblemsEl.textContent) as {
          schoolBadge?: string;
          robotBadge?: string;
        };
        if (parsed.schoolBadge) {
          this.schoolBadgeUri = parsed.schoolBadge;
          this.csuEmblemEl.src = parsed.schoolBadge;
        }
        if (parsed.robotBadge) {
          this.robotBadgeUri = parsed.robotBadge;
          this.hnuEmblemEl.src = parsed.robotBadge;
        }
      } catch {
        // Ignore malformed optional emblem payload
      }
    }

    // 2. Story Plates (#cinematic-plates + #story-finale-plate)
    const platesEl = document.getElementById("cinematic-plates");
    const finaleEl = document.getElementById("story-finale-plate");
    const rawPlates: string[] = [];
    if (platesEl?.textContent) {
      try {
        const arr = JSON.parse(platesEl.textContent) as string[];
        if (Array.isArray(arr)) rawPlates.push(...arr);
      } catch {
        // Ignore
      }
    }
    if (finaleEl?.textContent) {
      try {
        const finaleB64 = JSON.parse(finaleEl.textContent) as string;
        if (typeof finaleB64 === "string") rawPlates[4] = finaleB64;
      } catch {
        // Ignore
      }
    }
    this.plateImages = rawPlates.map(b64 => {
      if (!b64) return null;
      const img = new Image();
      img.src = b64.startsWith("data:") ? b64 : `data:image/webp;base64,${b64}`;
      return img;
    });
  }

  private bindEvents(handlers: OverlayActionHandlers): void {
    this.primaryBtn.addEventListener("click", () => handlers.onPrimary());
    this.secondaryBtn.addEventListener("click", () => handlers.onSecondary());
    this.tertiaryBtn.addEventListener("click", () => handlers.onTertiary());
    this.skipBtn.addEventListener("click", () => handlers.onSkipIntro());

    this.musicStyleBtn.addEventListener("click", () => handlers.onToggleMusicStyle());
    this.musicUploadBtn.addEventListener("click", () => this.audioFileInput.click());
    this.audioFileInput.addEventListener("change", () => {
      const file = this.audioFileInput.files?.[0];
      if (file) handlers.onSelectCustomMusic(file);
    });

    this.contrastBtn.addEventListener("click", () => {
      this.highContrast = !this.highContrast;
      this.viewportEl.classList.toggle("high-contrast", this.highContrast);
      this.contrastBtn.textContent = this.highContrast ? "高对比度：开" : "高对比度";
    });

    this.muteBtn.addEventListener("click", () => handlers.onToggleMute());
    this.pauseBtn.addEventListener("click", () => handlers.onTogglePause());

    this.sensSlider.addEventListener("input", () => {
      const val = Number(this.sensSlider.value) || 1.0;
      this.sensValEl.textContent = `${val.toFixed(1)}x`;
      handlers.onSensitivityChange(val);
    });

    this.storyFilmEl.addEventListener("error", () => {
      this.filmUnavailable = true;
      this.storyFilmEl.hidden = true;
    });
  }

  public getEmblemUris(): { schoolBadge: string; robotBadge: string } {
    return { schoolBadge: this.schoolBadgeUri, robotBadge: this.robotBadgeUri };
  }

  public updateTopBarStatus(params: {
    soundText: string;
    musicStyle: "chip" | "tactical" | "custom";
    muted: boolean;
    canPause: boolean;
  }): void {
    this.soundStatusEl.textContent = params.soundText;
    this.musicStyleBtn.textContent =
      params.musicStyle === "tactical"
        ? "配乐：使命召唤脉冲"
        : params.musicStyle === "custom"
          ? "配乐：自选音频"
          : "配乐：爽爽的中南";
    this.muteBtn.textContent = params.muted ? "取消静音" : "静音";
    this.pauseBtn.disabled = !params.canPause;
  }

  public pushBanner(text: string, duration = 3.4): void {
    this.radioBannerEl.textContent = `📡 ${text}`;
    this.radioBannerEl.hidden = false;
    this.bannerTimer = duration;
  }

  public triggerHitmarker(kind: "normal" | "crit" | "armor" | "kill"): void {
    this.hitmarkerEl.classList.remove("crit", "armor", "kill");
    if (kind === "crit") this.hitmarkerEl.classList.add("crit");
    if (kind === "armor") this.hitmarkerEl.classList.add("armor");
    if (kind === "kill") this.hitmarkerEl.classList.add("kill");
    this.hitmarkerEl.classList.add("active");
    this.hitmarkerTimer = kind === "kill" ? 0.26 : kind === "crit" ? 0.2 : 0.13;
  }

  public spawnWorldHitFeedback(
    screenX: number,
    screenY: number,
    damage: number,
    kind: "normal" | "crit" | "armor" | "kill"
  ): void {
    const markerEl = document.createElement("div");
    markerEl.className = `world-hitmarker${kind !== "normal" ? ` ${kind}` : ""}`;
    markerEl.style.left = `${screenX.toFixed(1)}px`;
    markerEl.style.top = `${screenY.toFixed(1)}px`;

    const numEl = document.createElement("div");
    numEl.className = `world-dmg-num${kind !== "normal" ? ` ${kind}` : ""}`;
    const scaled = Math.max(1, Math.round(damage * 10));
    if (kind === "armor" && damage <= 0) {
      numEl.textContent = "跳弹";
    } else if (kind === "kill") {
      numEl.textContent = `-${scaled} 击破!`;
    } else if (kind === "crit") {
      numEl.textContent = `-${scaled} 暴击!`;
    } else {
      numEl.textContent = `-${scaled}`;
    }

    const rotDeg = (Math.random() * 2 - 1) * 22;
    const driftX = (Math.random() * 2 - 1) * 22;
    numEl.style.left = `${(screenX + 10).toFixed(1)}px`;
    numEl.style.top = `${(screenY - 18).toFixed(1)}px`;
    numEl.style.transform = `translate(-50%, -50%) rotate(${rotDeg.toFixed(1)}deg) scale(1.28)`;

    this.worldHitLayerEl.append(markerEl, numEl);
    this.worldHits.push({
      markerEl,
      numEl,
      baseX: screenX + 10,
      baseY: screenY - 18,
      driftX,
      rotDeg,
      age: 0,
      maxLife: kind === "kill" ? 0.62 : 0.5
    });

    while (this.worldHits.length > 14) {
      const oldest = this.worldHits.shift();
      oldest?.markerEl.remove();
      oldest?.numEl.remove();
    }
  }

  public triggerDamageArc(sourcePos: Vec3 | null, playerPos: Vec3, playerYaw: number): void {
    if (!sourcePos) {
      this.damageArcAngleDeg = 0;
    } else {
      const dx = sourcePos.x - playerPos.x;
      const dz = sourcePos.z - playerPos.z;
      const forwardDot = dx * Math.cos(playerYaw) + dz * Math.sin(playerYaw);
      const rightDot = -dx * Math.sin(playerYaw) + dz * Math.cos(playerYaw);
      this.damageArcAngleDeg = (Math.atan2(rightDot, forwardDot) * 180) / Math.PI;
    }
    this.damageArcTimer = 0.65;
  }

  public pushScorePopup(points: number, label: string): void {
    if (points <= 0) return;
    const item = document.createElement("div");
    item.textContent = `+${points}  ${label}`;
    this.scoreFeedEl.prepend(item);
    this.scoreEntries.unshift({ el: item, life: 1.45 });

    while (this.scoreEntries.length > 4) {
      const oldest = this.scoreEntries.pop();
      oldest?.el.remove();
    }
  }

  public clearTransientHud(): void {
    this.bannerTimer = 0;
    this.radioBannerEl.hidden = true;
    this.hitmarkerTimer = 0;
    this.hitmarkerEl.classList.remove("active", "crit", "armor", "kill");
    this.damageArcTimer = 0;
    this.damageArcEl.style.opacity = "0";
    for (const s of this.scoreEntries) s.el.remove();
    this.scoreEntries = [];
    for (const wh of this.worldHits) {
      wh.markerEl.remove();
      wh.numEl.remove();
    }
    this.worldHits = [];
  }

  // ===========================================================================
  // Story Cutscene / Tactical Briefing Layer (#intro)
  // ===========================================================================
  public stopIntroMedia(): void {
    this.storyFilmEl.pause();
    this.storyFilmEl.hidden = true;
    this.storyFilmEl.removeAttribute("src");
    this.storyFilmEl.load();
    if (this.activeFilmUrl) {
      URL.revokeObjectURL(this.activeFilmUrl);
      this.activeFilmUrl = "";
    }
    this.activeFilmChapter = -1;
  }

  private ensureIntroFilmLoaded(chapterIdx: number): void {
    if (this.activeFilmChapter === chapterIdx) return;
    this.stopIntroMedia();
    this.activeFilmChapter = chapterIdx;
    this.filmUnavailable = false;

    if (!this.encodedFilms) {
      const el = document.getElementById("cinematic-films");
      try {
        this.encodedFilms = el?.textContent ? (JSON.parse(el.textContent) as string[]) : [];
      } catch {
        this.encodedFilms = [];
      }
    }

    const b64 = this.encodedFilms?.[chapterIdx];
    if (!b64) {
      this.filmUnavailable = true;
      return;
    }

    try {
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const blob = new Blob([bytes], { type: "video/mp4" });
      this.activeFilmUrl = URL.createObjectURL(blob);
      this.storyFilmEl.src = this.activeFilmUrl;
      this.storyFilmEl.currentTime = 0;
      this.storyFilmEl.play().catch(() => {
        this.filmUnavailable = true;
      });
    } catch {
      this.filmUnavailable = true;
    }
  }

  public updateIntro(chapterIdx: number, introTime: number): { beatIdx: number; beatCueTime: number } {
    this.hudEl.hidden = true;
    this.overlayEl.hidden = true;
    this.introEl.hidden = false;

    const story: StoryChapter = STORIES[Math.min(STORIES.length - 1, Math.max(0, chapterIdx))];
    this.introEl.style.setProperty("--shot-accent", story.accent);
    this.dossierKickerEl.textContent = `${story.codeName} · ${story.timestamp}`;
    this.introTitleEl.textContent = story.title;

    let locationText = story.locations[0]?.[1] ?? "";
    for (const [t, loc] of story.locations) {
      if (introTime >= t) locationText = loc;
    }
    this.introLocationEl.textContent = `📍 ${locationText}`;

    let beatIdx = -1;
    let beatCueTime = 0;
    let speaker = "战地通讯";
    let caption = "";
    story.beats.forEach(([t, spk, cap], idx) => {
      if (introTime >= t) {
        beatIdx = idx;
        beatCueTime = t;
        speaker = spk;
        caption = cap;
      }
    });
    this.commsSpeakerEl.textContent = speaker;
    this.commsCaptionEl.textContent = caption;

    this.ensureIntroFilmLoaded(chapterIdx);
    const inVideoSegment =
      introTime < story.footage && !this.filmUnavailable && !this.storyFilmEl.ended;
    this.storyFilmEl.hidden = !inVideoSegment;
    if (
      inVideoSegment &&
      this.storyFilmEl.paused &&
      !this.storyFilmEl.ended &&
      this.storyFilmEl.readyState >= 2
    ) {
      this.storyFilmEl.play().catch(() => {});
    } else if (!inVideoSegment && !this.storyFilmEl.paused) {
      this.storyFilmEl.pause();
    }

    this.renderStoryCanvas(chapterIdx, story, introTime);
    return { beatIdx, beatCueTime };
  }

  private renderStoryCanvas(chapterIdx: number, story: StoryChapter, t: number): void {
    const ctx = this.storyCtx;
    const w = this.storyCanvas.width;
    const h = this.storyCanvas.height;
    ctx.clearRect(0, 0, w, h);

    // Painted plate background with slow Ken Burns pan
    const plate = this.plateImages[chapterIdx];
    if (plate && plate.complete && plate.naturalWidth > 0) {
      const zoom = 1.04 + Math.min(0.08, t * 0.004);
      const dw = w * zoom;
      const dh = h * zoom;
      ctx.globalAlpha = t >= story.footage ? 0.34 : 0.92;
      ctx.drawImage(plate, (w - dw) * 0.5, (h - dh) * 0.5, dw, dh);
      ctx.globalAlpha = 1;
    } else {
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, "#101c28");
      grad.addColorStop(1, "#070c12");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    }

    // Tactical scanlines
    ctx.fillStyle = "rgba(8, 18, 26, 0.36)";
    for (let y = 0; y < h; y += 4) {
      ctx.fillRect(0, y, w, 1);
    }

    if (t < story.footage) return;

    // Call of Duty Tactical Dossier Insert Panel (for final segment of each briefing)
    const boxX = 150;
    const boxY = 128;
    const boxW = 660;
    const boxH = 264;
    ctx.fillStyle = "rgba(7, 15, 22, 0.88)";
    ctx.fillRect(boxX, boxY, boxW, boxH);
    ctx.strokeStyle = story.accent;
    ctx.lineWidth = 2;
    ctx.strokeRect(boxX, boxY, boxW, boxH);

    ctx.fillStyle = story.accent;
    ctx.font = "bold 16px Consolas, Microsoft YaHei, monospace";

    if (story.insert === "radio") {
      ctx.fillText("SIGINT // 异常重复广播波形比对 [438.500 MHz]", boxX + 24, boxY + 36);
      ctx.strokeStyle = "#7cefd2";
      ctx.beginPath();
      for (let i = 0; i < 600; i += 4) {
        const amp = Math.sin(i * 0.09 + t * 12) * 28 * Math.sin(i * 0.02 + t * 3);
        const py = boxY + 145 + amp;
        if (i === 0) ctx.moveTo(boxX + 30 + i, py);
        else ctx.lineTo(boxX + 30 + i, py);
      }
      ctx.stroke();
      ctx.fillStyle = "#dce9ee";
      ctx.font = "15px Microsoft YaHei, sans-serif";
      ctx.fillText("帧间隔误差：0.000s（无人值守录音循环）", boxX + 24, boxY + 232);
    } else if (story.insert === "trace") {
      ctx.fillText("CABLE TRACE // 检修总厂高压馈线流向", boxX + 24, boxY + 36);
      ctx.strokeStyle = "#ffc383";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(boxX + 48, boxY + 195);
      ctx.lineTo(boxX + 240, boxY + 195);
      ctx.lineTo(boxX + 360, boxY + 115);
      ctx.lineTo(boxX + 590, boxY + 115);
      ctx.stroke();
      const pulseX = boxX + 48 + (((t - story.footage) * 190) % 540);
      ctx.fillStyle = "#7cefd2";
      ctx.beginPath();
      ctx.arc(pulseX, pulseX > boxX + 300 ? boxY + 115 : boxY + 195, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#dce9ee";
      ctx.font = "15px Microsoft YaHei, sans-serif";
      ctx.fillText("主控日志上行节点 -> 岳麓山脊无线电中继站", boxX + 24, boxY + 236);
    } else if (story.insert === "terminal") {
      ctx.fillText("ARCHIVE LOG // 双方防区停火协议电子回执", boxX + 24, boxY + 38);
      ctx.fillStyle = "rgba(18, 42, 48, 0.92)";
      ctx.fillRect(boxX + 28, boxY + 64, 286, 146);
      ctx.fillRect(boxX + 346, boxY + 64, 286, 146);
      ctx.strokeStyle = "#7cefd2";
      ctx.strokeRect(boxX + 28, boxY + 64, 286, 146);
      ctx.strokeRect(boxX + 346, boxY + 64, 286, 146);

      ctx.fillStyle = "#b5e7fb";
      ctx.font = "bold 17px Microsoft YaHei, sans-serif";
      ctx.fillText("中南大学防区值班台", boxX + 48, boxY + 102);
      ctx.fillStyle = "#ffc5a3";
      ctx.fillText("湖南大学防区值班台", boxX + 366, boxY + 102);

      ctx.fillStyle = "#7cefd2";
      ctx.font = "bold 20px Microsoft YaHei, sans-serif";
      ctx.fillText("✓ 确认停火 [已签章]", boxX + 48, boxY + 148);
      ctx.fillText("✓ 确认停火 [已签章]", boxX + 366, boxY + 148);

      ctx.fillStyle = "#ffe2ab";
      ctx.font = "14px Microsoft YaHei, sans-serif";
      ctx.fillText("状态：被湘江双塔劫持阻断，未送达对岸", boxX + 48, boxY + 188);
      ctx.fillText("状态：被湘江双塔劫持阻断，未送达对岸", boxX + 366, boxY + 188);
    } else if (story.insert === "bridge") {
      ctx.fillText("SHORTWAVE LINK // 中南前锋 <-> 湖大值班室 直连恢复", boxX + 24, boxY + 38);
      ctx.strokeStyle = "#abe9e5";
      ctx.beginPath();
      for (let i = 0; i < 600; i += 5) {
        const yOff = Math.sin(i * 0.05 - t * 9) * 22 + Math.cos(i * 0.03 + t * 5) * 10;
        const py = boxY + 145 + yOff;
        if (i === 0) ctx.moveTo(boxX + 30 + i, py);
        else ctx.lineTo(boxX + 30 + i, py);
      }
      ctx.stroke();
      ctx.fillStyle = "#e8fff9";
      ctx.font = "16px Microsoft YaHei, sans-serif";
      ctx.fillText("最终目标：突破湘江双层浮桥，手动接通停火广播塔", boxX + 24, boxY + 232);
    } else {
      ctx.fillText("CEASEFIRE BROADCAST // 湘江两岸全域通联正常", boxX + 24, boxY + 42);
      ctx.fillStyle = "#fff3d6";
      ctx.font = "bold 22px Microsoft YaHei, sans-serif";
      ctx.fillText("中南大学 × 湖南大学 · 联合校区晨间通告", boxX + 24, boxY + 108);
      ctx.fillStyle = "#cbe8e2";
      ctx.font = "17px Microsoft YaHei, sans-serif";
      ctx.fillText("湘江浮桥人行步道已开放通行，早八跨江摆渡准点发车。", boxX + 24, boxY + 158);
      ctx.fillStyle = "#7cefd2";
      ctx.fillText("信标状态：永久绿灯 · 停火协议生效中", boxX + 24, boxY + 206);
    }
  }

  // ===========================================================================
  // In-Game Call of Duty Tactical HUD Update
  // ===========================================================================
  public updateGameplayHud(params: {
    stage: StageConfig;
    physics: PlayerPhysicsState;
    arsenal: ArsenalState;
    enemies: EnemyInstance[];
    playerYaw: number;
    adsBlend: number;
    shield: number;
    lives: number;
    score: number;
    wardenDone: boolean;
    bossDone: boolean;
    dt: number;
  }): void {
    const {
      stage,
      physics,
      arsenal,
      enemies,
      playerYaw,
      adsBlend,
      shield,
      lives,
      score,
      wardenDone,
      bossDone,
      dt
    } = params;

    this.introEl.hidden = true;
    this.overlayEl.hidden = true;
    this.hudEl.hidden = false;

    // 1. Screen FX overlays
    this.lowShieldFx.style.opacity = shield <= 1 ? String(0.62 + Math.sin(performance.now() * 0.01) * 0.25) : "0";
    this.shieldActiveFx.style.opacity = arsenal.shieldTimer > 0 ? "1" : "0";
    this.slowActiveFx.style.opacity = arsenal.slowTimer > 0 ? "1" : "0";

    // 2. 360° Tactical Compass (0 yaw = +X = East 90°)
    const rawDeg = (((playerYaw * 180) / Math.PI) + 90) % 360;
    const heading = Math.round((rawDeg + 360) % 360);
    this.compassEl.textContent = this.formatCompassStrip(heading);

    // 3. Stage progress & objective marker
    this.stageLabelEl.textContent = `0${stage.index + 1} · ${stage.name}`;
    let targetX = stage.goalX;
    let targetName = stage.index === 3 ? "湘江停火塔" : "信标封锁线";
    if (stage.warden && !wardenDone) {
      targetX = stage.warden.barrierX;
      targetName = "浮桥涡翼巡卫";
    } else if (!bossDone && physics.pos.x >= stage.boss.minX - 28) {
      targetX = stage.boss.maxX - 4;
      targetName = stage.boss.name;
    }
    const distMeters = Math.max(0, Math.round(targetX - physics.pos.x));
    this.objectiveTagEl.textContent = `◆ ${targetName} · ${distMeters}m`;
    this.stageProgressEl.value = Math.min(100, Math.max(0, (physics.pos.x / stage.goalX) * 100));
    this.scoreHudEl.textContent = `SCORE ${score}`;

    // 4. Boss / Bridge Warden Health Bar
    const activeBoss = enemies.find(
      e => e.hp > 0 && (e.type === "boss" || e.type === "warden") && (e.engaged || Math.abs(e.pos.x - physics.pos.x) < 34)
    );
    if (activeBoss) {
      this.bossHudEl.hidden = false;
      this.bossNameEl.textContent = activeBoss.type === "warden" ? "浮桥涡翼巡卫" : stage.boss.name;
      const isExposed = activeBoss.phase === "exposed";
      this.bossStateEl.textContent = isExposed
        ? "[核心暴露 · 集火打击]"
        : activeBoss.overload
          ? "[潮汐过载 · 高频扫射]"
          : activeBoss.phase === "warning"
            ? "[高能预警 · 注意规避]"
            : "重甲闭合 · 等待散热";
      this.bossStateEl.classList.toggle("exposed", isExposed);
      this.bossHpFillEl.classList.toggle("exposed", isExposed);
      const pct = Math.max(0, Math.min(100, (activeBoss.hp / activeBoss.maxHp) * 100));
      this.bossHpFillEl.style.width = `${pct.toFixed(1)}%`;
    } else {
      this.bossHudEl.hidden = true;
    }

    // 5. Infrared lowAim lock-on warning
    const lockedByEnemy = enemies.some(e => e.hp > 0 && e.lowAim !== null);
    this.lockWarningEl.hidden = !lockedByEnemy;

    // 6. Radio banner decay
    if (this.bannerTimer > 0) {
      this.bannerTimer = Math.max(0, this.bannerTimer - dt);
      if (this.bannerTimer === 0) this.radioBannerEl.hidden = true;
    }

    // 7. Dynamic Hipfire Crosshair (hides cleanly when ADS sight aligns)
    const moveSpeed = Math.hypot(physics.vel.x, physics.vel.z);
    const isDagger = arsenal.activeWeapon === "dagger";
    this.crosshairEl.classList.toggle("dagger", isDagger);
    const spreadPx =
      (isDagger
        ? 5
        : arsenal.activeWeapon === "special" && arsenal.specialKind === "scatter"
          ? 10
          : 2) +
      moveSpeed * (isDagger ? 0.45 : 0.9) +
      arsenal.recoilKick * 8;
    this.crosshairEl.style.setProperty("--spread", `${spreadPx.toFixed(1)}px`);
    this.crosshairEl.style.opacity = adsBlend > 0.58 ? "0" : String((1 - adsBlend * 1.4).toFixed(2));

    // 8. Hitmarker, World Hit Popups & 360° Damage Arc decay
    if (this.hitmarkerTimer > 0) {
      this.hitmarkerTimer = Math.max(0, this.hitmarkerTimer - dt);
      if (this.hitmarkerTimer === 0) {
        this.hitmarkerEl.classList.remove("active", "crit", "armor", "kill");
      }
    }
    for (const wh of this.worldHits) {
      wh.age += dt;
      const t = Math.min(1, wh.age / wh.maxLife);
      const markerAlpha = Math.max(0, 1 - wh.age / 0.25);
      const markerScale = 0.85 + Math.sin(Math.min(1, wh.age / 0.12) * Math.PI) * 0.36;
      wh.markerEl.style.opacity = markerAlpha.toFixed(2);
      wh.markerEl.style.transform = `scale(${markerScale.toFixed(2)})`;

      const riseY = wh.baseY - t * 34;
      const curX = wh.baseX + wh.driftX * t;
      const popScale = t < 0.18 ? 0.85 + (t / 0.18) * 0.42 : 1.27 - ((t - 0.18) / 0.82) * 0.32;
      const numAlpha = t < 0.65 ? 1 : Math.max(0, (1 - t) / 0.35);
      wh.numEl.style.left = `${curX.toFixed(1)}px`;
      wh.numEl.style.top = `${riseY.toFixed(1)}px`;
      wh.numEl.style.opacity = numAlpha.toFixed(2);
      wh.numEl.style.transform = `translate(-50%, -50%) rotate(${wh.rotDeg.toFixed(1)}deg) scale(${popScale.toFixed(2)})`;
    }
    this.worldHits = this.worldHits.filter(wh => {
      if (wh.age >= wh.maxLife) {
        wh.markerEl.remove();
        wh.numEl.remove();
        return false;
      }
      return true;
    });
    if (this.damageArcTimer > 0) {
      this.damageArcTimer = Math.max(0, this.damageArcTimer - dt);
      this.damageArcEl.style.opacity = (this.damageArcTimer / 0.65).toFixed(2);
      this.damageArcEl.style.transform = `rotate(${this.damageArcAngleDeg.toFixed(1)}deg)`;
    } else {
      this.damageArcEl.style.opacity = "0";
    }

    // 9. CoD Score Popups decay
    for (const entry of this.scoreEntries) {
      entry.life -= dt;
      entry.el.style.opacity = Math.min(1, Math.max(0, entry.life / 0.45)).toFixed(2);
    }
    this.scoreEntries = this.scoreEntries.filter(entry => {
      if (entry.life <= 0) {
        entry.el.remove();
        return false;
      }
      return true;
    });

    // 10. Shield Bars, Lives, Knife & Tactical Gear Pills
    for (let i = 0; i < MAX_SHIELD; i++) {
      const bar = this.shieldBarEls[i];
      if (bar) bar.classList.toggle("empty", i >= shield);
    }
    this.livesCountEl.textContent = String(Math.max(0, lives - 1));
    this.knifeStateEl.textContent = arsenal.meleeCooldown > 0 ? "冷却中" : "[V] 就绪";

    const pills: string[] = [];
    if (arsenal.shieldTimer > 0) {
      pills.push(`<span class="buff-tag">🛡 校徽防暴盾 ${arsenal.shieldTimer.toFixed(1)}s</span>`);
    } else if (arsenal.hasShieldCharge) {
      pills.push(`<span class="buff-tag">[F] 校徽战术盾 就绪</span>`);
    }
    if (arsenal.slowTimer > 0) {
      pills.push(`<span class="buff-tag">⏱ 缓速力场 ${arsenal.slowTimer.toFixed(1)}s</span>`);
    }
    this.buffPillsEl.innerHTML = pills.join("");

    // 11. Weapon Readout & 4-Slot Strip
    if (arsenal.activeWeapon === "rifle") {
      this.weaponTitleEl.textContent =
        arsenal.reloadTimer > 0 ? "QBZ-191 制式步枪 · [换弹中...]" : "QBZ-191 制式突击步枪";
      this.ammoMagEl.textContent = String(arsenal.magAmmo);
      this.ammoMagEl.classList.toggle("low", arsenal.magAmmo <= 8);
      this.ammoReserveEl.textContent = String(arsenal.reserveAmmo);
    } else if (arsenal.activeWeapon === "dagger") {
      this.weaponTitleEl.textContent = "龙牙战术近战匕首 · [左键连斩 / 右键重刺]";
      this.ammoMagEl.textContent = "∞";
      this.ammoMagEl.classList.remove("low");
      this.ammoReserveEl.textContent = "CQC";
    } else if (arsenal.activeWeapon === "special") {
      this.weaponTitleEl.textContent = arsenal.specialLabel || "战术特殊武器";
      this.ammoMagEl.textContent = String(arsenal.specialAmmo);
      this.ammoMagEl.classList.toggle("low", arsenal.specialAmmo <= 2);
      this.ammoReserveEl.textContent = "SP";
    } else {
      this.weaponTitleEl.textContent = "单兵高爆火箭筒（7.5m 自伤半径）";
      this.ammoMagEl.textContent = arsenal.rocketState === "held" ? "1" : "0";
      this.ammoMagEl.classList.remove("low");
      this.ammoReserveEl.textContent = "HE";
    }

    this.slot1El.classList.toggle("active", arsenal.activeWeapon === "rifle");
    this.slot2El.classList.toggle("active", arsenal.activeWeapon === "dagger");
    this.slot3El.classList.toggle("active", arsenal.activeWeapon === "special");
    this.slot3El.textContent =
      arsenal.specialKind && arsenal.specialAmmo > 0
        ? `[3] ${arsenal.specialShort} (${arsenal.specialAmmo})`
        : "[3] 特殊武器";
    this.slot4El.classList.toggle("active", arsenal.activeWeapon === "rocket");
    this.slot4El.textContent =
      arsenal.rocketState === "held" ? "[4] 火箭筒 (1)" : "[4] 火箭筒";
  }

  private formatCompassStrip(heading: number): string {
    const labels: Record<number, string> = {
      0: "N",
      45: "NE",
      90: "E◆",
      135: "SE",
      180: "S",
      225: "SW",
      270: "W",
      315: "NW"
    };
    const parts: string[] = [];
    const snapped = Math.round(heading / 15) * 15;
    for (let offset = -60; offset <= 60; offset += 15) {
      const deg = ((snapped + offset) % 360 + 360) % 360;
      parts.push(labels[deg] ?? String(deg).padStart(3, "0"));
    }
    return `${parts.join(" · ")}   [${String(heading).padStart(3, "0")}°]`;
  }

  // ===========================================================================
  // Menus & After-Action Review (#overlay)
  // ===========================================================================
  public showMenuOverlay(params: {
    mode: Exclude<GameMode, "intro" | "playing" | "ending">;
    stage: StageConfig;
    sectionName: string;
    score: number;
    lives: number;
    clearAward: ClearAward | null;
    reviews: StageRunReview[];
  }): void {
    const { mode, stage, sectionName, score, lives, clearAward, reviews } = params;
    this.hudEl.hidden = true;
    this.introEl.hidden = true;
    this.overlayEl.hidden = false;

    this.menuScoreEl.hidden = mode === "title";
    this.menuScoreEl.textContent = `当前总计得分：${score}`;
    this.menuAwardEl.hidden = true;
    this.menuReviveEl.hidden = true;
    this.secondaryBtn.hidden = true;
    this.tertiaryBtn.hidden = true;
    this.runReviewEl.hidden = true;

    if (mode === "title") {
      this.menuOverlineEl.textContent = "CALL OF YUELU // 第一人称现代战术战役";
      this.menuTitleEl.textContent = "岳麓信标";
      this.menuDescEl.textContent =
        "电台里反复播放着停顿分毫不差的开战广播。作为中南前锋突击手，切入第一人称三维视角穿越岳麓山道、夜班检修厂、山脊总部与湘江双层浮桥，查明两校停火回执真相并重启停火塔。";
      this.primaryBtn.textContent = "开始行动";
      return;
    }

    if (mode === "paused") {
      this.menuOverlineEl.textContent = `PAUSED // 0${stage.index + 1} · ${stage.name} · ${sectionName}`;
      this.menuTitleEl.textContent = "战术暂停";
      this.menuDescEl.textContent =
        "提示：右键打开三维全息红点镜可消除散射精准点射敌机红眼与暴露核心；蹲在掩体后过久会触发红外激光锁定，注意战术冲刺转移。";
      this.primaryBtn.textContent = "继续任务（锁定鼠标）";
      this.secondaryBtn.hidden = false;
      this.secondaryBtn.textContent = "重开当前检查点";
      this.tertiaryBtn.hidden = false;
      this.tertiaryBtn.textContent = "返回标题";
      return;
    }

    if (mode === "lost") {
      this.menuOverlineEl.textContent = `KIA // 0${stage.index + 1} · ${stage.name} · ${sectionName}`;
      this.menuTitleEl.textContent = "护盾击穿 · 前锋倒地";
      this.menuDescEl.textContent = `已在检查点【${sectionName}】建立战术重生信标。剩余备用复活次数：${Math.max(0, lives)}。`;
      this.primaryBtn.textContent = "从检查点部署";
      this.tertiaryBtn.hidden = false;
      this.tertiaryBtn.textContent = "返回标题";
      return;
    }

    if (mode === "failed") {
      this.menuOverlineEl.textContent = `MISSION FAILED // 0${stage.index + 1} · ${stage.name}`;
      this.menuTitleEl.textContent = "通讯中断 · 行动受挫";
      this.menuDescEl.textContent =
        "备用复活信标已全部耗尽。可查看下方行动复盘定位受挫战区，调整掩体推进与弹药分配后重新发起行动。";
      this.primaryBtn.textContent = "重新开始战役";
      this.secondaryBtn.hidden = false;
      this.secondaryBtn.textContent = "重打当前关卡";
      this.populateRunReview(reviews);
      return;
    }

    if (mode === "cleared") {
      this.menuOverlineEl.textContent = `STAGE CLEARED // 0${stage.index + 1} · ${stage.name}`;
      this.menuTitleEl.textContent = `${stage.name} · 突破完成`;
      this.menuDescEl.textContent =
        MISSION_RECEIPTS[stage.index] ?? "当前防区封锁已解除，准备向下一信标推进。";
      if (clearAward) {
        this.menuAwardEl.hidden = false;
        this.menuAwardEl.textContent = `过关奖 +${stage.clearBonus}  |  耗时 ${clearAward.seconds}s (+${clearAward.timeBonus})  |  余弹 ${clearAward.rounds} (+${clearAward.ammoBonus})`;
      }
      this.primaryBtn.textContent = "推进下一战区";
      this.tertiaryBtn.hidden = false;
      this.tertiaryBtn.textContent = "返回标题";
      return;
    }

    // mode === "won"
    const unusedRevives = Math.max(0, lives - 1);
    this.menuOverlineEl.textContent = "CEASEFIRE RESTORED // 最中幻想 · 湘江两岸";
    this.menuTitleEl.textContent = "停火塔已接通";
    this.menuDescEl.textContent =
      "两份早已签好的停火回执终于越过湘江送达两岸。中南与湖大解除战备封锁，清晨的跨江浮桥重新迎来赶去早八上课的人群。";
    if (clearAward) {
      this.menuAwardEl.hidden = false;
      this.menuAwardEl.textContent = `终章过关 +${stage.clearBonus}  |  耗时 ${clearAward.seconds}s (+${clearAward.timeBonus})  |  余弹 ${clearAward.rounds} (+${clearAward.ammoBonus})`;
    }
    this.menuReviveEl.hidden = false;
    this.menuReviveEl.textContent = `未使用复活奖励：${unusedRevives} × ${POINTS_PER_UNUSED_REVIVE} = +${unusedRevives * POINTS_PER_UNUSED_REVIVE}`;
    this.primaryBtn.textContent = "再次体验战役";
    this.populateRunReview(reviews);
  }

  private populateRunReview(reviews: StageRunReview[]): void {
    this.runReviewListEl.innerHTML = "";
    STAGES.forEach((st, idx) => {
      const rev = reviews[idx];
      if (!rev) return;
      const li = document.createElement("li");
      const downsSummary =
        rev.downs.length === 0
          ? "零倒地通过"
          : `倒地 ${rev.downs.length} 次（${rev.downs.map(d => `${d.section}:${d.source}`).join("、")}）`;
      const ammoSummary = rev.rounds !== null ? `通关余弹 ${rev.rounds} 发` : "未抵达终点";
      const bossSummary = rev.bossRetries > 0 ? `，首领战重试 ${rev.bossRetries} 次` : "";
      li.textContent = `第 ${idx + 1} 关【${st.name}】：${downsSummary}${bossSummary}，${ammoSummary}`;
      this.runReviewListEl.appendChild(li);
    });
    this.runReviewEl.hidden = false;
    this.runReviewEl.open = true;
  }
}
