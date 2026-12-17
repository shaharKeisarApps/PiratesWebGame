/**
 * Procedural ZzFX Web Audio Synthesizer for "שודדי הארכיפלג" (/tv Main Screen).
 * Zero external MP3s — synthesizes cannon blasts, explosions, water splashes,
 * coin clinks, construction hammering, ship bells, Kraken roar, card stings,
 * Bullet-Time whoosh, and victory fanfare in pure Web Audio API.
 */

type AudioCue =
  | 'cannon'
  | 'explosion'
  | 'splash'
  | 'coin'
  | 'build'
  | 'bell'
  | 'kraken'
  | 'card'
  | 'victory'
  | 'bullet_time'
  | 'dice';

class ProceduralSoundEngine {
  private ctx: AudioContext | null = null;
  private muted = false;

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(m: boolean) {
    this.muted = m;
  }

  public unlock() {
    if (!this.ctx && typeof window !== 'undefined') {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (Ctx) this.ctx = new Ctx();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  // ZzFX-inspired procedural synthesis helper
  private zzfx(
    volume = 0.5,
    frequency = 220,
    attack = 0.01,
    sustain = 0.08,
    release = 0.2,
    shape: OscillatorType = 'sine',
    slide = 0,
    noiseMix = 0
  ) {
    if (this.muted) return;
    this.unlock();
    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    const totalDur = attack + sustain + release;
    const masterGain = this.ctx.createGain();
    masterGain.gain.setValueAtTime(0.0001, now);
    masterGain.gain.linearRampToValueAtTime(volume, now + Math.max(0.005, attack));
    masterGain.gain.setValueAtTime(volume, now + attack + sustain);
    masterGain.gain.exponentialRampToValueAtTime(0.0001, now + totalDur);
    masterGain.connect(this.ctx.destination);

    if (noiseMix < 1) {
      const osc = this.ctx.createOscillator();
      osc.type = shape;
      osc.frequency.setValueAtTime(frequency, now);
      if (slide !== 0) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, frequency + slide), now + totalDur);
      }
      const oscGain = this.ctx.createGain();
      oscGain.gain.value = 1 - noiseMix;
      osc.connect(oscGain);
      oscGain.connect(masterGain);
      osc.start(now);
      osc.stop(now + totalDur + 0.02);
    }

    if (noiseMix > 0) {
      const sampleCount = Math.floor(this.ctx.sampleRate * totalDur);
      const buffer = this.ctx.createBuffer(1, sampleCount, this.ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < sampleCount; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      const noise = this.ctx.createBufferSource();
      noise.buffer = buffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(frequency * 3.5, now);
      const nGain = this.ctx.createGain();
      nGain.gain.value = noiseMix;
      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(masterGain);
      noise.start(now);
    }
  }

  public play(cue: AudioCue) {
    if (this.muted) return;
    switch (cue) {
      case 'cannon':
        this.zzfx(0.38, 125, 0.005, 0.06, 0.28, 'sawtooth', -95, 0.72);
        break;
      case 'explosion':
        this.zzfx(0.45, 90, 0.008, 0.14, 0.45, 'sawtooth', -65, 0.85);
        break;
      case 'splash':
        this.zzfx(0.25, 420, 0.01, 0.08, 0.3, 'sine', -180, 0.9);
        break;
      case 'coin':
        this.zzfx(0.28, 1180, 0.004, 0.05, 0.16, 'triangle', 320, 0);
        setTimeout(() => this.zzfx(0.26, 1580, 0.004, 0.06, 0.22, 'triangle', 140, 0), 75);
        break;
      case 'build':
        this.zzfx(0.32, 180, 0.004, 0.04, 0.12, 'square', -80, 0.4);
        setTimeout(() => this.zzfx(0.32, 230, 0.004, 0.04, 0.14, 'square', -90, 0.4), 110);
        break;
      case 'bell':
        this.zzfx(0.32, 740, 0.005, 0.12, 0.55, 'sine', -10, 0);
        this.zzfx(0.18, 1485, 0.005, 0.08, 0.4, 'triangle', 0, 0);
        break;
      case 'kraken':
        this.zzfx(0.48, 82, 0.08, 0.35, 0.65, 'sawtooth', -45, 0.55);
        break;
      case 'card':
        this.zzfx(0.34, 520, 0.006, 0.07, 0.22, 'triangle', 420, 0.15);
        break;
      case 'bullet_time':
        this.zzfx(0.38, 340, 0.02, 0.25, 0.55, 'sawtooth', -270, 0.2);
        break;
      case 'dice':
        this.zzfx(0.28, 320, 0.004, 0.03, 0.08, 'square', -120, 0.65);
        setTimeout(() => this.zzfx(0.25, 420, 0.004, 0.03, 0.09, 'square', -150, 0.65), 65);
        setTimeout(() => this.zzfx(0.22, 260, 0.004, 0.02, 0.08, 'triangle', 60, 0.35), 130);
        break;
      case 'victory': {
        const notes = [523, 659, 784, 1046];
        notes.forEach((f, idx) => {
          setTimeout(() => this.zzfx(0.35, f, 0.01, 0.12, 0.35, 'triangle', 0, 0), idx * 140);
        });
        break;
      }
    }
  }
}

export const soundEngine = new ProceduralSoundEngine();
