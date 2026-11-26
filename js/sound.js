(function (global) {
  'use strict';

  const Kishitan = (global.Kishitan = global.Kishitan || {});

  class SoundEngine {
    constructor() {
      this.ctx = null;
      this.enabled = true;
      this.volume = 0.55;
    }

    ensureContext() {
      if (!this.enabled) return null;
      if (typeof window === 'undefined') return null;
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      if (!this.ctx) {
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    setEnabled(flag) {
      this.enabled = !!flag;
    }

    setVolume(vol) {
      this.volume = Math.max(0, Math.min(1, Number(vol) || 0));
    }

    playTone({ freq = 440, endFreq = null, duration = 0.14, type = 'triangle', gain = 0.25, delay = 0, attack = 0.01 }) {
      const ctx = this.ensureContext();
      if (!ctx) return;

      const now = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();

      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (endFreq !== null) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
      }

      const peak = Math.max(0.0001, gain * this.volume);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(peak, now + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, now + duration);

      osc.connect(g);
      g.connect(ctx.destination);

      osc.start(now);
      osc.stop(now + duration + 0.02);
    }

    playNoise({ duration = 0.08, gain = 0.16, filterFreq = 1200, filterType = 'bandpass', delay = 0 }) {
      const ctx = this.ensureContext();
      if (!ctx) return;

      const now = ctx.currentTime + delay;
      const bufferSize = Math.max(1, Math.floor(ctx.sampleRate * duration));
      const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.45));
      }

      const source = ctx.createBufferSource();
      source.buffer = buffer;

      const filter = ctx.createBiquadFilter();
      filter.type = filterType;
      filter.frequency.setValueAtTime(filterFreq, now);

      const g = ctx.createGain();
      const peak = Math.max(0.0001, gain * this.volume);
      g.gain.setValueAtTime(peak, now);
      g.gain.exponentialRampToValueAtTime(0.0001, now + duration);

      source.connect(filter);
      filter.connect(g);
      g.connect(ctx.destination);

      source.start(now);
      source.stop(now + duration + 0.02);
    }

    play(name) {
      if (!this.enabled) return;
      switch (name) {
        case 'click':
          this.playTone({ freq: 520, endFreq: 380, duration: 0.055, type: 'sine', gain: 0.16 });
          break;

        case 'undo':
          this.playTone({ freq: 440, endFreq: 310, duration: 0.09, type: 'triangle', gain: 0.18 });
          this.playTone({ freq: 310, endFreq: 240, duration: 0.1, type: 'triangle', gain: 0.14, delay: 0.055 });
          break;

        case 'build':
          // Wooden thud + warm rising chime
          this.playNoise({ duration: 0.07, gain: 0.22, filterFreq: 420, filterType: 'lowpass' });
          this.playTone({ freq: 180, endFreq: 110, duration: 0.11, type: 'triangle', gain: 0.25 });
          this.playTone({ freq: 440, duration: 0.15, type: 'triangle', gain: 0.18, delay: 0.04 });
          this.playTone({ freq: 554.37, duration: 0.18, type: 'triangle', gain: 0.16, delay: 0.1 });
          break;

        case 'upgrade':
          // Noble anvil + triad
          this.playTone({ freq: 330, duration: 0.16, type: 'triangle', gain: 0.22, delay: 0 });
          this.playTone({ freq: 440, duration: 0.18, type: 'triangle', gain: 0.22, delay: 0.07 });
          this.playTone({ freq: 659.25, duration: 0.28, type: 'sine', gain: 0.24, delay: 0.14 });
          break;

        case 'minus':
          this.playTone({ freq: 290, endFreq: 185, duration: 0.12, type: 'triangle', gain: 0.18 });
          break;

        case 'knight':
          // Metallic unsheath shimmer
          this.playNoise({ duration: 0.13, gain: 0.24, filterFreq: 3400, filterType: 'bandpass' });
          this.playTone({ freq: 880, endFreq: 1320, duration: 0.14, type: 'sine', gain: 0.16, delay: 0.02 });
          this.playTone({ freq: 1174, duration: 0.18, type: 'triangle', gain: 0.12, delay: 0.05 });
          break;

        case 'knightRest':
          this.playTone({ freq: 420, endFreq: 250, duration: 0.1, type: 'sine', gain: 0.14 });
          break;

        case 'metropolis':
          // Regal brass-like fanfare
          [392.0, 493.88, 587.33, 783.99].forEach((f, idx) => {
            this.playTone({
              freq: f,
              duration: idx === 3 ? 0.55 : 0.18,
              type: 'sawtooth',
              gain: 0.13,
              delay: idx * 0.085
            });
            this.playTone({
              freq: f,
              duration: idx === 3 ? 0.55 : 0.18,
              type: 'triangle',
              gain: 0.18,
              delay: idx * 0.085
            });
          });
          break;

        case 'award':
          // Merchant / Longest road / Hero / VP card
          this.playTone({ freq: 523.25, duration: 0.13, type: 'triangle', gain: 0.2, delay: 0 });
          this.playTone({ freq: 659.25, duration: 0.15, type: 'triangle', gain: 0.2, delay: 0.08 });
          this.playTone({ freq: 783.99, duration: 0.24, type: 'sine', gain: 0.22, delay: 0.16 });
          break;

        case 'dice':
          // Wooden dice rattling
          [0, 0.055, 0.11, 0.175, 0.24].forEach((d, idx) => {
            this.playNoise({
              duration: 0.045,
              gain: 0.22 - idx * 0.02,
              filterFreq: 950 + (idx % 3) * 380,
              filterType: 'bandpass',
              delay: d
            });
            this.playTone({
              freq: 280 + idx * 45,
              endFreq: 190,
              duration: 0.04,
              type: 'triangle',
              gain: 0.1,
              delay: d
            });
          });
          break;

        case 'barbarianStep':
          // Ominous war drum & low horn
          this.playTone({ freq: 110, endFreq: 72, duration: 0.28, type: 'triangle', gain: 0.3 });
          this.playNoise({ duration: 0.1, gain: 0.16, filterFreq: 260, filterType: 'lowpass', delay: 0.02 });
          this.playTone({ freq: 146.83, endFreq: 138.59, duration: 0.34, type: 'sawtooth', gain: 0.11, delay: 0.06 });
          break;

        case 'raidAlarm':
          // Dramatic horn blast
          this.playTone({ freq: 130.81, endFreq: 123.47, duration: 0.55, type: 'sawtooth', gain: 0.18, delay: 0 });
          this.playTone({ freq: 196.0, endFreq: 185.0, duration: 0.55, type: 'sawtooth', gain: 0.14, delay: 0.05 });
          this.playTone({ freq: 98.0, endFreq: 68.0, duration: 0.45, type: 'triangle', gain: 0.28, delay: 0 });
          this.playTone({ freq: 116.54, duration: 0.55, type: 'sawtooth', gain: 0.16, delay: 0.32 });
          break;

        case 'defendSuccess':
          [261.63, 329.63, 392.0, 523.25].forEach((f, idx) => {
            this.playTone({ freq: f, duration: idx === 3 ? 0.5 : 0.18, type: 'triangle', gain: 0.22, delay: idx * 0.09 });
          });
          break;

        case 'destroy':
          // Heavy crumble
          this.playNoise({ duration: 0.38, gain: 0.3, filterFreq: 380, filterType: 'lowpass' });
          this.playTone({ freq: 150, endFreq: 48, duration: 0.42, type: 'sawtooth', gain: 0.22 });
          this.playTone({ freq: 110, endFreq: 42, duration: 0.45, type: 'triangle', gain: 0.24, delay: 0.06 });
          break;

        case 'robber':
          // Tense minor interval on 7
          this.playTone({ freq: 311.13, duration: 0.2, type: 'triangle', gain: 0.18, delay: 0 });
          this.playTone({ freq: 293.66, duration: 0.32, type: 'triangle', gain: 0.2, delay: 0.16 });
          break;

        case 'turn':
          this.playTone({ freq: 392, duration: 0.1, type: 'sine', gain: 0.15, delay: 0 });
          this.playTone({ freq: 523.25, duration: 0.14, type: 'sine', gain: 0.16, delay: 0.06 });
          break;

        case 'victory':
          // Full grand medieval fanfare
          [
            { f: 392.0, d: 0.0, len: 0.16 },
            { f: 392.0, d: 0.16, len: 0.14 },
            { f: 392.0, d: 0.3, len: 0.14 },
            { f: 523.25, d: 0.46, len: 0.42 },
            { f: 493.88, d: 0.9, len: 0.16 },
            { f: 523.25, d: 1.06, len: 0.16 },
            { f: 587.33, d: 1.24, len: 0.22 },
            { f: 659.25, d: 1.48, len: 0.55 },
            { f: 783.99, d: 1.48, len: 0.65 },
            { f: 523.25, d: 1.48, len: 0.7 }
          ].forEach((n) => {
            this.playTone({ freq: n.f, duration: n.len, type: 'triangle', gain: 0.2, delay: n.d });
            this.playTone({ freq: n.f * 0.5, duration: n.len, type: 'sawtooth', gain: 0.07, delay: n.d });
          });
          break;

        default:
          break;
      }
    }
  }

  Kishitan.Sound = new SoundEngine();
})(typeof window !== 'undefined' ? window : globalThis);
