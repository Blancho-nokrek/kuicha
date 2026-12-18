class MobaSoundEngine {
  private ctx: AudioContext | null = null;
  private muted = false;

  private ensureContext(): AudioContext | null {
    if (this.muted) return null;
    if (!this.ctx && typeof window !== 'undefined') {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public setMuted(mute: boolean): void {
    this.muted = mute;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public unlock(): void {
    this.ensureContext();
  }

  private playTone(
    freq: number,
    endFreq: number,
    duration: number,
    type: OscillatorType,
    volume: number,
    delay = 0,
  ): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t0 + duration);
    }
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(volume, t0 + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
  }

  public playClick(): void {
    this.playTone(540, 720, 0.06, 'triangle', 0.08);
  }

  public playAttack(isMelee: boolean): void {
    if (isMelee) {
      this.playTone(260, 95, 0.11, 'sawtooth', 0.07);
      this.playTone(420, 140, 0.08, 'triangle', 0.05);
    } else {
      this.playTone(760, 340, 0.09, 'sine', 0.07);
    }
  }

  public playSkill(isUlt: boolean): void {
    if (isUlt) {
      this.playTone(180, 520, 0.28, 'sawtooth', 0.11);
      this.playTone(360, 90, 0.36, 'triangle', 0.11, 0.06);
      this.playTone(587, 880, 0.24, 'sine', 0.08, 0.04);
    } else {
      this.playTone(320, 620, 0.15, 'triangle', 0.09);
      this.playTone(180, 90, 0.16, 'sine', 0.08, 0.03);
    }
  }

  public playHit(): void {
    this.playTone(165, 65, 0.08, 'square', 0.045);
  }

  public playGold(): void {
    this.playTone(988, 1318, 0.11, 'sine', 0.06);
    this.playTone(1318, 1568, 0.12, 'sine', 0.05, 0.05);
  }

  public playLevelUp(): void {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, i) => {
      this.playTone(n, n, 0.18, 'triangle', 0.08, i * 0.06);
    });
  }

  public playTurretWarning(): void {
    this.playTone(880, 660, 0.1, 'sawtooth', 0.06);
  }

  public playAnnouncer(tone: 'kill' | 'streak' | 'turret' | 'lord' | 'victory' | 'defeat'): void {
    if (tone === 'victory') {
      [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => {
        this.playTone(f, f, 0.35, 'triangle', 0.11, idx * 0.11);
      });
      return;
    }
    if (tone === 'defeat') {
      [392, 349.23, 311.13, 261.63].forEach((f, idx) => {
        this.playTone(f, f * 0.96, 0.35, 'sawtooth', 0.08, idx * 0.14);
      });
      return;
    }
    if (tone === 'streak' || tone === 'lord') {
      this.playTone(293.66, 440, 0.22, 'sawtooth', 0.1);
      this.playTone(587.33, 880, 0.3, 'triangle', 0.11, 0.12);
      return;
    }
    if (tone === 'turret') {
      this.playTone(140, 52, 0.42, 'sawtooth', 0.13);
      this.playTone(220, 110, 0.32, 'triangle', 0.09, 0.08);
      return;
    }
    this.playTone(440, 554.37, 0.16, 'triangle', 0.08);
  }
}

export const soundEngine = new MobaSoundEngine();
