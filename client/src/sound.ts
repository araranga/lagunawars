/** Default synthesized sound effects (no audio assets required yet). */

class SoundEngine {
  private ctx: AudioContext | null = null;
  private noise: AudioBuffer | null = null;
  enabled = true;
  volume = 0.35;

  private ensure(): AudioContext | null {
    if (!this.enabled) return null;
    if (!this.ctx) {
      const Ctx = window.AudioContext || (window as any).webkitAudioContext;
      if (!Ctx) return null;
      this.ctx = new Ctx();
      const len = this.ctx.sampleRate * 0.5;
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    return this.ctx;
  }

  unlock() { this.ensure(); }

  private tone(freq: number, endFreq: number, duration: number, type: OscillatorType = 'sine', gain = 0.5, delay = 0) {
    const ctx = this.ensure();
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t + duration);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.001, gain * this.volume), t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    osc.connect(g).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + duration + 0.02);
  }

  private hiss(duration: number, gain = 0.35, filterFreq = 1800, filterType: BiquadFilterType = 'bandpass') {
    const ctx = this.ensure();
    if (!ctx || !this.noise) return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(filterFreq, t);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.001, gain * this.volume), t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    src.connect(filter).connect(g).connect(ctx.destination);
    src.start(t);
    src.stop(t + duration + 0.02);
  }

  attack(weaponId: string) {
    switch (weaponId) {
      case 'sword': this.hiss(0.11, 0.45, 2400); this.tone(520, 260, 0.09, 'triangle', 0.12); break;
      case 'greatsword': this.hiss(0.22, 0.6, 1100); this.tone(220, 90, 0.2, 'sawtooth', 0.18); break;
      case 'war_hammer': this.tone(140, 45, 0.24, 'sine', 0.55); this.hiss(0.13, 0.4, 500, 'lowpass'); break;
      case 'dual_axes': this.hiss(0.09, 0.45, 1800); this.tone(340, 180, 0.07, 'square', 0.08); break;
      case 'sword_shield': this.hiss(0.08, 0.35, 2200); this.tone(640, 420, 0.07, 'triangle', 0.12); break;
      case 'daggers': this.hiss(0.06, 0.35, 3200); this.tone(900, 500, 0.05, 'triangle', 0.1); break;
      case 'spear': this.hiss(0.1, 0.4, 2800); this.tone(420, 700, 0.08, 'sine', 0.1); break;
      case 'bow': this.tone(260, 120, 0.14, 'triangle', 0.22); this.hiss(0.07, 0.3, 3000); break;
      case 'crossbow': this.tone(180, 70, 0.11, 'square', 0.2); this.hiss(0.06, 0.4, 2200); break;
      case 'staff': this.tone(420, 880, 0.2, 'sine', 0.22); this.tone(630, 1200, 0.16, 'sine', 0.1, 0.03); break;
      default: this.hiss(0.1, 0.35);
    }
  }

  skill(category: string, skillId?: number) {
    switch (category) {
      case 'Melee': this.hiss(0.18, 0.5, 1400); this.tone(260, 110, 0.18, 'sawtooth', 0.18); break;
      case 'Ranged': this.tone(520, 980, 0.14, 'triangle', 0.22); this.hiss(0.1, 0.35, 2600); break;
      case 'Area': this.tone(160, 55, 0.38, 'sawtooth', 0.3); this.hiss(0.3, 0.4, 700, 'lowpass'); break;
      case 'Mobility': this.tone(320, 940, 0.15, 'sine', 0.22); this.hiss(0.12, 0.3, 3400); break;
      case 'Support': this.tone(440, 660, 0.2, 'sine', 0.2); this.tone(660, 880, 0.22, 'sine', 0.14, 0.06); break;
      default: this.tone(440, 660, 0.15);
    }
    if (skillId === 21 || skillId === 30) this.tone(110, 40, 0.5, 'sawtooth', 0.28, 0.15);
  }

  hit(crit = false) {
    this.tone(crit ? 900 : 320, crit ? 160 : 110, crit ? 0.14 : 0.08, 'square', crit ? 0.28 : 0.14);
    this.hiss(0.05, 0.25, 1600);
  }
  heal() { this.tone(520, 780, 0.18, 'sine', 0.16); }
  death() { this.tone(300, 55, 0.45, 'sawtooth', 0.25); this.hiss(0.25, 0.3, 600, 'lowpass'); }
  wave() { this.tone(330, 440, 0.16, 'triangle', 0.2); this.tone(440, 660, 0.24, 'triangle', 0.2, 0.14); }
  win() { [440, 554, 659, 880].forEach((f, i) => this.tone(f, f * 1.02, 0.3, 'triangle', 0.22, i * 0.12)); }
  lose() { [440, 370, 311, 220].forEach((f, i) => this.tone(f, f * 0.98, 0.35, 'sawtooth', 0.16, i * 0.14)); }
  ui() { this.tone(600, 720, 0.06, 'sine', 0.12); }
}

export const sound = new SoundEngine();
