// Boss theme, synthesized live with Web Audio: a step sequencer in D minor
// whose tempo, bass line and layers change with the fight's phase.
//   phase 1  slow siege march: kick, bass, drone
//   phase 2  barrier: faster, adds an arpeggio and off-beat hats
//   phase 3  exposed core: fastest, octave bass, driving 16th arpeggio
// No audio files; the context is created on the first user gesture.

interface PhaseStyle {
  bpm: number;
  bass: number[]; // semitones from D1, one per 8th note (-1 = rest)
  arp: number[] | null; // semitones from D3, one per 16th note
  hats: boolean;
  drive: number; // filter brightness 0..1
}

const STYLES: Record<number, PhaseStyle> = {
  1: { bpm: 96, bass: [0, -1, 0, -1, 0, -1, 3, -1, 0, -1, 0, -1, -2, -1, 5, -1], arp: null, hats: false, drive: 0.25 },
  2: { bpm: 116, bass: [0, 0, -1, 0, 3, 3, -1, 3, 5, 5, -1, 5, 3, -1, 2, -1], arp: [0, 7, 12, 7, 3, 7, 12, 15], hats: true, drive: 0.5 },
  3: { bpm: 138, bass: [0, 12, 0, 12, 3, 15, 3, 15, 5, 17, 5, 17, 7, 19, 8, 20], arp: [12, 15, 19, 24, 19, 15, 12, 7, 10, 15, 19, 22, 19, 15, 10, 7], hats: true, drive: 0.85 },
};

const D1 = 36.71;
const freq = (base: number, semis: number) => base * Math.pow(2, semis / 12);

export class Music {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private drone: OscillatorNode | null = null;
  private droneGain: GainNode | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private style = STYLES[1];
  private pending: PhaseStyle | null = null;
  private step = 0;
  private nextTime = 0;
  private playing = false;
  volume = 0.2;

  /** Start (or restart) the theme at a phase. Safe to call before any gesture. */
  start(phase = 1): void {
    try {
      if (!this.ctx) {
        this.ctx = new AudioContext();
        this.master = this.ctx.createGain();
        this.master.connect(this.ctx.destination);
      }
    } catch {
      return; // no audio available
    }
    const ctx = this.ctx!;
    void ctx.resume();
    this.stopNow();
    this.style = STYLES[phase] ?? STYLES[1];
    this.pending = null;
    this.step = 0;
    this.nextTime = ctx.currentTime + 0.08;
    this.master!.gain.cancelScheduledValues(ctx.currentTime);
    this.master!.gain.setValueAtTime(0.0001, ctx.currentTime);
    this.master!.gain.exponentialRampToValueAtTime(this.volume, ctx.currentTime + 1.2);
    // low drone under everything
    this.drone = ctx.createOscillator();
    this.drone.type = 'sawtooth';
    this.drone.frequency.value = D1 * 2;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 180;
    this.droneGain = ctx.createGain();
    this.droneGain.gain.value = 0.22;
    this.drone.connect(filter).connect(this.droneGain).connect(this.master!);
    this.drone.start();
    this.playing = true;
    this.timer = setInterval(() => this.schedule(), 60);
  }

  /** Switch style at the next bar line. */
  setPhase(phase: number): void {
    const next = STYLES[phase];
    if (next && next !== this.style) this.pending = next;
  }

  setPaused(paused: boolean): void {
    if (!this.ctx || !this.playing) return;
    if (paused) void this.ctx.suspend();
    else void this.ctx.resume();
  }

  /** Fade out and stop. */
  stop(fade = 1.5): void {
    if (!this.ctx || !this.master || !this.playing) return;
    void this.ctx.resume();
    const t = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(t);
    this.master.gain.setValueAtTime(Math.max(0.0001, this.master.gain.value), t);
    this.master.gain.exponentialRampToValueAtTime(0.0001, t + fade);
    const drone = this.drone;
    this.drone = null;
    drone?.stop(t + fade + 0.05);
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.playing = false;
  }

  get active(): boolean {
    return this.playing;
  }

  debug(): { playing: boolean; bpm: number; context: string; step: number } {
    return { playing: this.playing, bpm: this.style.bpm, context: this.ctx?.state ?? 'none', step: this.step };
  }

  private stopNow(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    try {
      this.drone?.stop();
    } catch {
      // already stopped
    }
    this.drone = null;
    this.playing = false;
  }

  private schedule(): void {
    const ctx = this.ctx;
    if (!ctx || !this.playing || ctx.state !== 'running') return;
    while (this.nextTime < ctx.currentTime + 0.2) {
      if (this.step % 16 === 0 && this.pending) {
        this.style = this.pending;
        this.pending = null;
      }
      this.playStep(this.step, this.nextTime);
      this.nextTime += 60 / this.style.bpm / 4; // 16th notes
      this.step += 1;
    }
  }

  private playStep(step: number, t: number): void {
    const s = this.style;
    const i = step % 16;
    if (i % 4 === 0) this.kick(t, i === 0 ? 1 : 0.8);
    if (s.drive > 0.7 && i % 4 === 2 && i > 8) this.kick(t, 0.5);
    if (i % 2 === 0) {
      const note = s.bass[(step / 2) % s.bass.length | 0];
      if (note >= 0) this.voice('sawtooth', freq(D1 * 2, note), t, 0.2, 0.32, 300 + s.drive * 900);
    }
    if (s.arp) {
      const every = s.drive > 0.7 ? 1 : 2;
      if (i % every === 0) {
        const note = s.arp[(step / every | 0) % s.arp.length];
        this.voice('square', freq(D1 * 4, note), t, 0.11, 0.075, 1400 + s.drive * 2600);
      }
    }
    if (s.hats && i % 2 === 1) this.hat(t, i % 4 === 3 ? 0.11 : 0.06);
    // a long pad note at the top of every second bar
    if (step % 32 === 0) this.voice('triangle', freq(D1 * 8, step % 64 === 0 ? 0 : 3), t, 60 / s.bpm * 7, 0.07, 2000);
  }

  private voice(type: OscillatorType, f: number, t: number, dur: number, gain: number, cutoff: number): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = f;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoff, t);
    filter.frequency.exponentialRampToValueAtTime(Math.max(80, cutoff * 0.3), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(filter).connect(g).connect(this.master!);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  private kick(t: number, gain: number): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.frequency.setValueAtTime(130, t);
    osc.frequency.exponentialRampToValueAtTime(38, t + 0.16);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain * 0.7, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
    osc.connect(g).connect(this.master!);
    osc.start(t);
    osc.stop(t + 0.26);
  }

  private noise: AudioBuffer | null = null;

  private hat(t: number, gain: number): void {
    const ctx = this.ctx!;
    if (!this.noise) {
      this.noise = ctx.createBuffer(1, ctx.sampleRate * 0.1, ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 7000;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
    src.connect(filter).connect(g).connect(this.master!);
    src.start(t);
  }
}
