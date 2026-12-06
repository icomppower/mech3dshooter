// Procedural SFX: every sound is synthesized with Web Audio oscillators in an
// OfflineAudioContext, encoded to an in-memory WAV data URI, and played back
// through Howler. No audio files on disk.
import { Howl } from 'howler';

export type SfxName =
  | 'rifle'
  | 'bazooka'
  | 'explosion'
  | 'boost'
  | 'saber'
  | 'overheat'
  | 'vent'
  | 'waveclear'
  | 'hit'
  | 'lock'
  | 'megabeam'
  | 'charge'
  | 'bossStep'
  | 'bossCharge'
  | 'bossBeam'
  | 'barrier'
  | 'groan'
  | 'stomp'
  | 'alarm';

const SAMPLE_RATE = 22050;

export class SFX {
  private sounds = new Map<SfxName, Howl>();
  private ready = false;
  private looping = new Set<SfxName>();
  private initializing = false;

  async init(): Promise<void> {
    if (this.ready || this.initializing) return;
    this.initializing = true;
    const defs: [SfxName, number, (ctx: OfflineAudioContext) => void][] = [
      ['rifle', 0.15, (ctx) => tone(ctx, 'sine', 220, 220, 0.15, 0.6)],
      ['bazooka', 0.3, (ctx) => tone(ctx, 'sine', 90, 40, 0.3, 0.9)],
      ['explosion', 0.4, (ctx) => noiseBurst(ctx, 0.4, 900)],
      ['boost', 0.2, (ctx) => tone(ctx, 'sawtooth', 400, 100, 0.2, 0.45)],
      ['saber', 0.3, (ctx) => tone(ctx, 'sawtooth', 150, 150, 0.3, 0.4)],
      ['overheat', 0.5, (ctx) => beeps(ctx, 880, 'square', [0, 0.25], 0.18, 0.4)],
      ['vent', 0.5, (ctx) => noiseBurst(ctx, 0.5, 3000, 0.25)],
      ['waveclear', 0.7, (ctx) => beeps(ctx, 0, 'sine', [0, 0.18, 0.36], 0.22, 0.5, [523, 659, 784])],
      ['hit', 0.06, (ctx) => tone(ctx, 'square', 1100, 700, 0.06, 0.3)],
      ['lock', 0.1, (ctx) => tone(ctx, 'sine', 1400, 1400, 0.1, 0.3)],
      ['megabeam', 0.9, (ctx) => { tone(ctx, 'sawtooth', 900, 60, 0.9, 0.7); noiseBurst(ctx, 0.9, 5000, 0.6); }],
      ['charge', 1.5, (ctx) => rise(ctx, 'sawtooth', 120, 900, 1.5, 0.35)],
      ['bossStep', 0.6, (ctx) => { tone(ctx, 'sine', 70, 28, 0.6, 1.0); noiseBurst(ctx, 0.35, 300, 0.7); }],
      ['bossCharge', 2.0, (ctx) => { rise(ctx, 'sawtooth', 60, 1100, 2.0, 0.5); rise(ctx, 'square', 90, 1650, 2.0, 0.18); }],
      ['bossBeam', 2.4, (ctx) => { tone(ctx, 'sawtooth', 520, 180, 2.4, 0.6); noiseBurst(ctx, 2.4, 7000, 0.55); }],
      ['barrier', 1.6, (ctx) => { tone(ctx, 'sine', 110, 110, 1.6, 0.5); tone(ctx, 'sine', 165.5, 164, 1.6, 0.3); }],
      ['groan', 1.4, (ctx) => { tone(ctx, 'sawtooth', 95, 38, 1.4, 0.55); tone(ctx, 'square', 61, 33, 1.4, 0.25); }],
      ['stomp', 0.9, (ctx) => { tone(ctx, 'sine', 55, 22, 0.9, 1.0); noiseBurst(ctx, 0.7, 600, 0.9); }],
      ['alarm', 0.9, (ctx) => beeps(ctx, 660, 'square', [0, 0.3, 0.6], 0.2, 0.3)],
    ];
    await Promise.all(
      defs.map(async ([name, dur, build]) => {
        const ctx = new OfflineAudioContext(1, Math.ceil(SAMPLE_RATE * dur), SAMPLE_RATE);
        build(ctx);
        const buffer = await ctx.startRendering();
        const uri = bufferToWavDataUri(buffer);
        this.sounds.set(name, new Howl({ src: [uri], format: ['wav'] }));
      }),
    );
    this.ready = true;
  }

  play(name: SfxName, volume = 1): void {
    if (!this.ready) return;
    const s = this.sounds.get(name);
    if (s) {
      const id = s.play();
      s.volume(volume, id);
    }
  }

  stop(name: SfxName): void {
    this.sounds.get(name)?.stop();
    this.looping.delete(name);
  }

  /** Start or stop a looping sound (barrier hum). */
  loop(name: SfxName, on: boolean, volume = 0.5): void {
    const s = this.sounds.get(name);
    if (!s) return;
    if (on && !this.looping.has(name)) {
      const id = s.play();
      s.loop(true, id);
      s.volume(volume, id);
      this.looping.add(name);
    } else if (!on && this.looping.has(name)) {
      s.stop();
      this.looping.delete(name);
    }
  }
}

/** Tone that swells and rises in pitch (charge-ups). */
function rise(ctx: OfflineAudioContext, type: OscillatorType, f0: number, f1: number, dur: number, gain: number): void {
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(f0, 0);
  osc.frequency.exponentialRampToValueAtTime(f1, dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(gain * 0.15, 0);
  g.gain.linearRampToValueAtTime(gain, dur * 0.92);
  g.gain.linearRampToValueAtTime(0.0001, dur);
  osc.connect(g).connect(ctx.destination);
  osc.start(0);
  osc.stop(dur);
}

function tone(
  ctx: OfflineAudioContext,
  type: OscillatorType,
  f0: number,
  f1: number,
  dur: number,
  gain: number,
): void {
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(f0, 0);
  if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(Math.max(f1, 1), dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(gain, 0);
  g.gain.exponentialRampToValueAtTime(0.001, dur);
  osc.connect(g).connect(ctx.destination);
  osc.start(0);
  osc.stop(dur);
}

function noiseBurst(ctx: OfflineAudioContext, dur: number, cutoff: number, gain = 0.8): void {
  const len = Math.ceil(ctx.sampleRate * dur);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(cutoff, 0);
  filter.frequency.exponentialRampToValueAtTime(80, dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(gain, 0);
  g.gain.exponentialRampToValueAtTime(0.001, dur);
  src.connect(filter).connect(g).connect(ctx.destination);
  src.start(0);
}

function beeps(
  ctx: OfflineAudioContext,
  freq: number,
  type: OscillatorType,
  starts: number[],
  beepDur: number,
  gain: number,
  freqs?: number[],
): void {
  starts.forEach((t, i) => {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freqs ? freqs[i] : freq, t);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.001, t + beepDur);
    osc.connect(g).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + beepDur);
  });
}

function bufferToWavDataUri(buffer: AudioBuffer): string {
  const data = buffer.getChannelData(0);
  const len = data.length;
  const wav = new ArrayBuffer(44 + len * 2);
  const view = new DataView(wav);
  const writeStr = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + len * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, buffer.sampleRate, true);
  view.setUint32(28, buffer.sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, len * 2, true);
  for (let i = 0; i < len; i++) {
    const v = Math.max(-1, Math.min(1, data[i]));
    view.setInt16(44 + i * 2, v < 0 ? v * 0x8000 : v * 0x7fff, true);
  }
  let bin = '';
  const bytes = new Uint8Array(wav);
  for (let i = 0; i < bytes.length; i += 8192) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return 'data:audio/wav;base64,' + btoa(bin);
}
