import type { GameMode } from "../types.ts";

export type MusicStyle = "chip" | "tactical" | "custom";

const BATTLE_MIX_PROFILES = [
  { gain: 0.34, brightness: 4100, bass: -1.4 },
  { gain: 0.38, brightness: 5050, bass: -0.2 },
  { gain: 0.42, brightness: 6150, bass: 1.1 },
  { gain: 0.46, brightness: 7250, bass: 2.1 },
  { gain: 0.5, brightness: 8600, bass: 3.2 }
];

export class TacticalSoundEngine {
  public muted = false;
  public musicStyle: MusicStyle = "chip";

  private ctx: AudioContext | null = null;
  private sfxBus: GainNode | null = null;
  private musicBus: DynamicsCompressorNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private trackEl: HTMLAudioElement;
  private voiceEl: HTMLAudioElement;
  private customObjectUrl = "";

  private chipTracks: Record<string, string> | null = null;
  private chipBuffers: [string, AudioBuffer][] | null = null;
  private chipLoading: Promise<void> | null = null;
  private chipFailed = false;
  private chipLayers: Record<
    string,
    { gain: GainNode; source: AudioBufferSourceNode; lowpass?: BiquadFilterNode; lowshelf?: BiquadFilterNode }
  > | null = null;
  private chipStartedAt = 0;
  private chipOffset = 0;
  private currentBattleMix = -1;
  private currentMode: GameMode = "title";
  private isEpilogue = false;
  private levelIndex = 0;
  private inCombatHold = 0;

  // Procedural CoD Tactical Synth Loop state
  private synthTimer: number | null = null;
  private synthStep = 0;

  // Story voice playback state
  private encodedVoices: Record<string, string> | null = null;
  private playingVoiceKey = "";
  private cueLastPlayed = new Map<string, number>();

  constructor(trackEl: HTMLAudioElement, voiceEl: HTMLAudioElement) {
    this.trackEl = trackEl;
    this.voiceEl = voiceEl;
    this.voiceEl.volume = 0.95;

    for (const ev of ["playing", "pause", "ended", "error"]) {
      this.voiceEl.addEventListener(ev, () => {
        this.mixChipCue();
      });
    }
  }

  public init(): void {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!this.ctx && AudioCtx) {
      this.ctx = new AudioCtx();
      this.sfxBus = this.ctx.createGain();
      this.sfxBus.gain.value = this.muted ? 0 : 0.92;
      this.sfxBus.connect(this.ctx.destination);

      this.musicBus = this.ctx.createDynamicsCompressor();
      this.musicBus.threshold.value = -17;
      this.musicBus.knee.value = 20;
      this.musicBus.ratio.value = 2.6;
      this.musicBus.attack.value = 0.02;
      this.musicBus.release.value = 0.24;
      this.musicBus.connect(this.ctx.destination);

      // Build 1.2s white/pink noise buffer for realistic weapon transients & explosions
      const sampleRate = this.ctx.sampleRate;
      const length = Math.floor(sampleRate * 1.2);
      this.noiseBuffer = this.ctx.createBuffer(1, length, sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      let b0 = 0;
      let b1 = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.997 * b0 + white * 0.029;
        b1 = 0.985 * b1 + white * 0.032;
        data[i] = white * 0.65 + (b0 + b1) * 0.35;
      }
    }
    if (this.ctx?.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
  }

  private playNoiseBurst(
    duration: number,
    filterType: BiquadFilterType,
    freq: number,
    q: number,
    volume: number,
    delay = 0
  ): void {
    if (!this.ctx || !this.sfxBus || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.playbackRate.value = 0.92 + Math.random() * 0.16;

    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(freq, now);
    filter.Q.value = q;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(Math.max(0.001, volume), now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    src.connect(filter).connect(gain).connect(this.sfxBus);
    src.start(now, Math.random() * 0.3);
    src.stop(now + duration + 0.01);
  }

  private playPitchSweep(
    type: OscillatorType,
    startFreq: number,
    endFreq: number,
    duration: number,
    volume: number,
    delay = 0
  ): void {
    if (!this.ctx || !this.sfxBus || this.muted) return;
    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(18, endFreq), now + duration);

    gain.gain.setValueAtTime(Math.max(0.001, volume), now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain).connect(this.sfxBus);
    osc.start(now);
    osc.stop(now + duration + 0.01);
  }

  // ===========================================================================
  // Call of Duty Layered Weapon & Combat Sound Effects
  // ===========================================================================
  public playWeaponFire(kind: "rifle" | "scatter" | "pulse" | "rocket"): void {
    this.init();
    if (this.muted) return;

    if (kind === "rifle") {
      // Punchy sub-thump + supersonic crack + bolt clack
      this.playPitchSweep("triangle", 170, 44, 0.085, 0.34);
      this.playNoiseBurst(0.065, "bandpass", 1650, 0.9, 0.28);
      this.playNoiseBurst(0.025, "highpass", 4200, 1.2, 0.14, 0.018);
    } else if (kind === "scatter") {
      // Heavy 12-gauge chest boom + high-voltage arc snap
      this.playPitchSweep("sawtooth", 128, 32, 0.16, 0.42);
      this.playNoiseBurst(0.16, "lowpass", 1200, 0.8, 0.4);
      this.playPitchSweep("square", 2400, 680, 0.075, 0.12, 0.01);
    } else if (kind === "pulse") {
      // Electromagnetic railgun charge crack + ionized tail
      this.playPitchSweep("sawtooth", 620, 1980, 0.09, 0.22);
      this.playPitchSweep("triangle", 195, 38, 0.14, 0.36);
      this.playNoiseBurst(0.11, "bandpass", 2800, 1.6, 0.24);
    } else {
      // RPG-7 ignition whoosh + tube thump
      this.playPitchSweep("sawtooth", 115, 42, 0.28, 0.38);
      this.playNoiseBurst(0.32, "bandpass", 720, 0.7, 0.36);
    }
  }

  public playReloadStart(): void {
    this.init();
    // Mag release click + slide out
    this.playPitchSweep("triangle", 980, 420, 0.045, 0.14);
    this.playNoiseBurst(0.06, "bandpass", 2400, 2.2, 0.12, 0.05);
  }

  public playReloadComplete(): void {
    this.init();
    // Fresh mag lock-in thud + bolt release slap
    this.playPitchSweep("triangle", 260, 95, 0.055, 0.22);
    this.playNoiseBurst(0.04, "bandpass", 3100, 2.0, 0.18, 0.09);
  }

  public playHitmarker(kind: "normal" | "crit" | "armor"): void {
    this.init();
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    if (now - (this.cueLastPlayed.get(`hm-${kind}`) ?? 0) < 0.035) return;
    this.cueLastPlayed.set(`hm-${kind}`, now);

    if (kind === "normal") {
      // Signature CoD crisp high-frequency tick
      this.playNoiseBurst(0.022, "highpass", 3400, 1.5, 0.24);
      this.playPitchSweep("triangle", 1900, 1100, 0.025, 0.14);
    } else if (kind === "crit") {
      // Double crisp headshot/core chime
      this.playNoiseBurst(0.026, "highpass", 3800, 1.5, 0.28);
      this.playPitchSweep("triangle", 1560, 2340, 0.055, 0.2);
      this.playPitchSweep("sine", 2480, 1860, 0.065, 0.16, 0.032);
    } else {
      // Metallic armor ricochet ping
      this.playPitchSweep("square", 1720, 790, 0.085, 0.14);
      this.playNoiseBurst(0.04, "bandpass", 2900, 4.0, 0.16);
    }
  }

  public playCue(name: string): void {
    this.init();
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const minGap =
      name === "daggerSlash" ||
      name === "daggerHeavy" ||
      name === "daggerHit" ||
      name === "wallClang" ||
      name === "killConfirm"
        ? 0.04
        : 0.09;
    if (now - (this.cueLastPlayed.get(name) ?? 0) < minGap) return;
    this.cueLastPlayed.set(name, now);

    switch (name) {
      case "explosion":
        this.playPitchSweep("sine", 92, 21, 0.58, 0.55);
        this.playNoiseBurst(0.62, "lowpass", 460, 0.7, 0.52);
        break;
      case "knife":
      case "daggerSlash":
        this.playNoiseBurst(0.085, "bandpass", 2350, 1.25, 0.24);
        this.playPitchSweep("triangle", 1580, 540, 0.075, 0.16);
        this.playPitchSweep("sine", 2680, 1420, 0.05, 0.08, 0.012);
        break;
      case "daggerHeavy":
        this.playNoiseBurst(0.13, "bandpass", 1720, 0.95, 0.3);
        this.playPitchSweep("sawtooth", 420, 145, 0.12, 0.22);
        this.playPitchSweep("triangle", 2150, 760, 0.11, 0.2, 0.025);
        break;
      case "daggerHit":
        this.playPitchSweep("triangle", 210, 58, 0.09, 0.34);
        this.playNoiseBurst(0.065, "bandpass", 2850, 1.6, 0.28);
        this.playPitchSweep("sine", 1920, 980, 0.055, 0.16, 0.01);
        break;
      case "wallClang":
        // Metallic blade-on-steel/concrete ring (How to Fish Melee._levelHitSound)
        this.playPitchSweep("triangle", 2840, 1760, 0.11, 0.18);
        this.playPitchSweep("sine", 4120, 2980, 0.085, 0.12, 0.008);
        this.playNoiseBurst(0.035, "highpass", 3600, 2.5, 0.18);
        break;
      case "killConfirm":
        // Signature crisp takedown chime + punchy sub-drop (HitmarkerManager._hitMarkerKillModel)
        this.playPitchSweep("triangle", 1320, 2080, 0.07, 0.24);
        this.playPitchSweep("sine", 2640, 3120, 0.095, 0.19, 0.038);
        this.playPitchSweep("triangle", 165, 48, 0.12, 0.26);
        break;
      case "shieldRaise":
        this.playPitchSweep("triangle", 220, 540, 0.14, 0.22);
        this.playNoiseBurst(0.07, "bandpass", 1800, 2.0, 0.15);
        break;
      case "shieldBlock":
        this.playPitchSweep("triangle", 1420, 560, 0.09, 0.26);
        this.playNoiseBurst(0.055, "highpass", 2600, 1.8, 0.22);
        break;
      case "playerHit":
        this.playPitchSweep("sawtooth", 145, 46, 0.19, 0.34);
        this.playNoiseBurst(0.14, "lowpass", 680, 0.9, 0.3);
        break;
      case "pickup":
        this.playPitchSweep("triangle", 660, 990, 0.09, 0.16);
        this.playPitchSweep("triangle", 990, 1320, 0.11, 0.14, 0.07);
        break;
      case "emptyClick":
        this.playPitchSweep("square", 920, 520, 0.025, 0.12);
        break;
      case "enemyFire":
        this.playPitchSweep("sawtooth", 310, 120, 0.075, 0.09);
        break;
      case "lowLock":
      case "orbLock":
        this.playPitchSweep("square", 1180, 1180, 0.06, 0.12);
        this.playPitchSweep("square", 1480, 1480, 0.07, 0.12, 0.08);
        break;
      case "bossWarning":
      case "waveWarning":
      case "middleWarning":
      case "upperWarning":
      case "overload":
        this.playPitchSweep("sawtooth", 290, 440, 0.16, 0.18);
        this.playPitchSweep("sawtooth", 290, 440, 0.18, 0.18, 0.18);
        break;
      case "shockwave":
        this.playPitchSweep("triangle", 110, 34, 0.32, 0.34);
        this.playNoiseBurst(0.26, "lowpass", 580, 1.2, 0.26);
        break;
      case "coreReady":
        this.playPitchSweep("triangle", 520, 780, 0.12, 0.18);
        this.playPitchSweep("triangle", 780, 1040, 0.16, 0.18, 0.1);
        break;
      case "enemyDown":
        this.playPitchSweep("sawtooth", 150, 38, 0.24, 0.26);
        this.playNoiseBurst(0.22, "lowpass", 920, 0.8, 0.24);
        break;
    }
  }

  // ===========================================================================
  // Story Voiceover Playback (#story-voices)
  // ===========================================================================
  public voiceIsPlaying(): boolean {
    return (
      this.currentMode === "intro" &&
      Boolean(this.playingVoiceKey) &&
      !this.muted &&
      !this.voiceEl.paused &&
      !this.voiceEl.ended
    );
  }

  public stopStoryVoice(): void {
    if (!this.playingVoiceKey) return;
    this.playingVoiceKey = "";
    this.voiceEl.pause();
    this.voiceEl.removeAttribute("src");
    this.voiceEl.load();
  }

  public syncStoryVoice(chapterIdx: number, beatIdx: number, introTime: number, cueTime: number): void {
    if (this.currentMode !== "intro" || this.muted || beatIdx < 0) {
      this.stopStoryVoice();
      return;
    }
    const key = `${chapterIdx}-${beatIdx}`;
    if (key === this.playingVoiceKey) return;
    this.stopStoryVoice();

    if (!this.encodedVoices) {
      const el = document.getElementById("story-voices");
      this.encodedVoices = el?.textContent ? JSON.parse(el.textContent) : {};
    }
    const base64 = this.encodedVoices?.[key];
    if (!base64) return;
    this.playingVoiceKey = key;
    this.voiceEl.src = `data:audio/mpeg;base64,${base64}`;
    if (introTime - cueTime > 0.15) {
      this.voiceEl.currentTime = introTime - cueTime;
    }
    this.voiceEl.play().catch(() => {});
  }

  // ===========================================================================
  // Dual Music Transport: 《爽爽的中南》 8-Bit Dynamic Mix <-> CoD Tactical Synth
  // ===========================================================================
  public setCustomMusicFile(file: File): void {
    this.init();
    this.trackEl.pause();
    if (this.customObjectUrl) URL.revokeObjectURL(this.customObjectUrl);
    this.customObjectUrl = URL.createObjectURL(file);
    this.trackEl.src = this.customObjectUrl;
    this.musicStyle = "custom";
    this.syncMusic(this.currentMode, this.levelIndex, this.isEpilogue);
  }

  public toggleMusicStyle(): MusicStyle {
    this.init();
    this.musicStyle = this.musicStyle === "chip" ? "tactical" : "chip";
    this.syncMusic(this.currentMode, this.levelIndex, this.isEpilogue);
    return this.musicStyle;
  }

  public setMuted(nextMuted: boolean): void {
    this.init();
    this.muted = nextMuted;
    if (this.sfxBus) this.sfxBus.gain.value = this.muted ? 0 : 0.92;
    if (this.muted) this.stopStoryVoice();
    this.syncMusic(this.currentMode, this.levelIndex, this.isEpilogue);
  }

  public updateCombatIntensity(engagedNearby: boolean, dt: number): void {
    this.inCombatHold = engagedNearby ? 0.8 : Math.max(0, this.inCombatHold - dt);
    if (this.musicStyle === "chip" && this.chipLayers) {
      const desired = Math.min(
        BATTLE_MIX_PROFILES.length - 1,
        this.levelIndex + (this.inCombatHold > 0 ? 1 : 0)
      );
      if (desired !== this.currentBattleMix) {
        this.mixChipCue();
      }
    }
  }

  public syncMusic(mode: GameMode, levelIdx: number, epilogue = false): string {
    this.currentMode = mode;
    this.levelIndex = levelIdx;
    this.isEpilogue = epilogue;

    const cue =
      mode === "intro"
        ? epilogue
          ? "victory"
          : "opening"
        : mode === "playing"
          ? "battle"
          : ["ending", "cleared", "won"].includes(mode)
            ? "victory"
            : "";

    if (this.muted || !cue) {
      this.stopChipTransport(mode === "title");
      this.stopTacticalSynth();
      this.trackEl.pause();
      return this.muted ? "配乐已静音" : "待命静默";
    }

    if (this.musicStyle === "custom" && this.customObjectUrl) {
      this.stopChipTransport();
      this.stopTacticalSynth();
      this.trackEl.volume = this.voiceIsPlaying() ? 0.12 : mode === "playing" ? 0.36 : 0.5;
      this.trackEl.play().catch(() => {});
      return "配乐：自选音频";
    }

    if (this.musicStyle === "tactical") {
      this.stopChipTransport();
      this.trackEl.pause();
      this.startTacticalSynth();
      return "配乐：使命召唤战术电子脉冲";
    }

    // Default: 《爽爽的中南》 8-bit dynamic stems
    this.stopTacticalSynth();
    this.trackEl.pause();
    if (this.ctx && !this.chipLoading && !this.chipBuffers && !this.chipFailed) {
      this.chipLoading = this.loadChipStems()
        .then(() => {
          this.syncMusic(this.currentMode, this.levelIndex, this.isEpilogue);
        })
        .catch(() => {
          this.chipFailed = true;
        });
    }
    this.startChipTransport();
    this.mixChipCue();

    const suffix = { opening: "序曲", battle: "交战", victory: "凯旋" }[cue] ?? "";
    return `配乐：《爽爽的中南》动态混音${suffix ? " · " + suffix : ""}`;
  }

  private async loadChipStems(): Promise<void> {
    if (!this.ctx) return;
    if (!this.chipTracks) {
      const el = document.getElementById("chip-soundtrack");
      if (!el?.textContent) throw new Error("No chip-soundtrack element");
      this.chipTracks = JSON.parse(el.textContent);
    }
    const entries = Object.entries(this.chipTracks!);
    this.chipBuffers = await Promise.all(
      entries.map(async ([name, b64]) => {
        const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
        return [name, await this.ctx!.decodeAudioData(bytes.buffer)] as [string, AudioBuffer];
      })
    );
  }

  private startChipTransport(): void {
    if (this.chipLayers || !this.chipBuffers || !this.ctx || !this.musicBus) return;
    this.chipStartedAt = this.ctx.currentTime + 0.025;
    const loopEnd = Math.min(...this.chipBuffers.map(([, buf]) => buf.duration));
    this.chipOffset %= loopEnd;
    this.chipLayers = {};
    this.currentBattleMix = -1;

    for (const [name, buffer] of this.chipBuffers) {
      const source = this.ctx.createBufferSource();
      const gain = this.ctx.createGain();
      gain.gain.value = 0;
      source.buffer = buffer;
      source.loop = true;
      source.loopEnd = loopEnd;

      if (name === "battle") {
        const profile = BATTLE_MIX_PROFILES[Math.min(4, this.levelIndex)];
        const lowpass = this.ctx.createBiquadFilter();
        lowpass.type = "lowpass";
        lowpass.frequency.value = profile.brightness;
        lowpass.Q.value = 0.42;
        const lowshelf = this.ctx.createBiquadFilter();
        lowshelf.type = "lowshelf";
        lowshelf.frequency.value = 180;
        lowshelf.gain.value = profile.bass;
        source.connect(lowpass).connect(lowshelf).connect(gain);
        this.chipLayers[name] = { gain, source, lowpass, lowshelf };
      } else {
        source.connect(gain);
        this.chipLayers[name] = { gain, source };
      }
      gain.connect(this.musicBus);
      source.start(this.chipStartedAt, this.chipOffset);
    }
  }

  private mixChipCue(): void {
    if (!this.chipLayers || !this.ctx) return;
    const cue =
      this.currentMode === "intro"
        ? this.isEpilogue
          ? "victory"
          : "opening"
        : this.currentMode === "playing"
          ? "battle"
          : ["ending", "cleared", "won"].includes(this.currentMode)
            ? "victory"
            : "";

    const idx = Math.min(
      BATTLE_MIX_PROFILES.length - 1,
      this.levelIndex + (this.inCombatHold > 0 ? 1 : 0)
    );
    const profile = BATTLE_MIX_PROFILES[idx];
    if (idx !== this.currentBattleMix && this.chipLayers.battle?.lowpass && this.chipLayers.battle?.lowshelf) {
      const now = this.ctx.currentTime;
      this.chipLayers.battle.lowpass.frequency.setTargetAtTime(profile.brightness, now, 0.3);
      this.chipLayers.battle.lowshelf.gain.setTargetAtTime(profile.bass, now, 0.35);
      this.currentBattleMix = idx;
    }

    const speaking = this.voiceIsPlaying();
    const now = this.ctx.currentTime;
    for (const [name, layer] of Object.entries(this.chipLayers)) {
      const targetGain =
        cue !== name
          ? 0
          : this.currentMode === "intro"
            ? speaking
              ? 0.09
              : 0.28
            : name === "battle"
              ? profile.gain
              : 0.48;
      layer.gain.gain.setTargetAtTime(targetGain, now, speaking ? 0.08 : 0.2);
    }
  }

  private stopChipTransport(resetOffset = false): void {
    if (this.chipLayers && this.ctx) {
      const now = this.ctx.currentTime;
      this.chipOffset += Math.max(0, now - this.chipStartedAt);
      for (const layer of Object.values(this.chipLayers)) {
        layer.gain.gain.setTargetAtTime(0, now, 0.03);
        try {
          layer.source.stop(now + 0.12);
        } catch {
          // ignore
        }
      }
      this.chipLayers = null;
    }
    if (resetOffset) this.chipOffset = 0;
  }

  private startTacticalSynth(): void {
    if (this.synthTimer !== null || !this.ctx || !this.musicBus) return;
    const bassLine = [38, 38, 50, 38, 41, 38, 45, 43]; // D-minor dark tactical pulse
    this.synthStep = 0;
    this.synthTimer = window.setInterval(() => {
      if (!this.ctx || !this.musicBus || this.muted || this.musicStyle !== "tactical") return;
      const now = this.ctx.currentTime;
      const speaking = this.voiceIsPlaying();
      const volScale = speaking ? 0.25 : this.currentMode === "playing" ? 1.0 : 0.65;
      const midi = bassLine[this.synthStep % bassLine.length];
      const freq = 440 * 2 ** ((midi - 69) / 12);

      const osc = this.ctx.createOscillator();
      const filter = this.ctx.createBiquadFilter();
      const gain = this.ctx.createGain();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(freq, now);
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(this.inCombatHold > 0 ? 780 : 420, now);
      gain.gain.setValueAtTime(0.14 * volScale, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.17);
      osc.connect(filter).connect(gain).connect(this.musicBus);
      osc.start(now);
      osc.stop(now + 0.18);

      if (this.synthStep % 4 === 0 && this.currentMode === "playing") {
        // Sub kick pulse
        this.playPitchSweep("sine", 86, 28, 0.14, 0.16 * volScale);
      }
      this.synthStep++;
    }, 185);
  }

  private stopTacticalSynth(): void {
    if (this.synthTimer !== null) {
      clearInterval(this.synthTimer);
      this.synthTimer = null;
    }
  }
}
