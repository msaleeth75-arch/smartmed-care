/**
 * SmartMed Care - Mobile-Resilient Web Audio + HTML5 WAV Fallback + Wake Lock Engine
 * Fixes mobile Safari/Chrome audio suspension with dual Web Audio + in-memory WAV <audio> playback,
 * Screen Wake Lock support, and mobile vibration patterns.
 */

class AlarmAudioManager {
  constructor() {
    this.audioCtx = null;
    this.currentSound = localStorage.getItem('smartmed_sound') || 'soundChime';
    this.volume = parseFloat(localStorage.getItem('smartmed_volume') || '0.8');
    this.isPlaying = false;
    this.isMobileArmed = false;
    this.activeNodes = [];
    this.loopTimer = null;
    this.fallbackAudioEl = null;
    this.fallbackWavUrl = null;
    this.wakeLock = null;
    this.wakeLockPreferred = localStorage.getItem('smartmed_wakelock') === 'true';
  }

  initAudioContext() {
    if (!this.audioCtx) {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (AudioContext) {
        this.audioCtx = new AudioContext();
      }
    }
    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      this.audioCtx.resume().catch(() => {});
    }
    this._ensureFallbackAudioElement();
  }

  _ensureFallbackAudioElement() {
    if (this.fallbackAudioEl) return this.fallbackAudioEl;
    if (!this.fallbackWavUrl) {
      this.fallbackWavUrl = this._generateChimeWavUrl();
    }
    const audio = new Audio(this.fallbackWavUrl);
    audio.setAttribute('playsinline', '');
    audio.preload = 'auto';
    audio.volume = this.volume;
    this.fallbackAudioEl = audio;
    return audio;
  }

  // Synthesizes a 0.9s pleasant dual-note medical chime as a tiny in-memory WAV Blob URL
  // Works reliably on iOS Safari & Android Chrome alongside Web Audio API.
  _generateChimeWavUrl() {
    const sampleRate = 16000;
    const durationSec = 0.9;
    const numSamples = Math.floor(sampleRate * durationSec);
    const buffer = new ArrayBuffer(44 + numSamples * 2);
    const view = new DataView(buffer);

    const writeStr = (offset, str) => {
      for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
    };

    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + numSamples * 2, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true); // PCM
    view.setUint16(22, 1, true); // Mono
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, 'data');
    view.setUint32(40, numSamples * 2, true);

    for (let i = 0; i < numSamples; i++) {
      const t = i / sampleRate;
      const freq = t < 0.28 ? 659.25 : (t < 0.56 ? 783.99 : 1046.5);
      const localT = t < 0.28 ? t : (t < 0.56 ? t - 0.28 : t - 0.56);
      const env = Math.min(1, localT / 0.02) * Math.exp(-localT * 5.2);
      const sample = Math.sin(2 * Math.PI * freq * t) * env * 0.65;
      view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, sample)) * 32767, true);
    }

    const blob = new Blob([buffer], { type: 'audio/wav' });
    return URL.createObjectURL(blob);
  }

  // Must be called from a direct user tap/click on mobile to unlock iOS/Android audio
  async unlockMobileAudio(playConfirmation = false) {
    this.initAudioContext();
    try {
      if (this.audioCtx) {
        if (this.audioCtx.state === 'suspended') {
          await this.audioCtx.resume();
        }
        // Play 10ms ultra-quiet primer buffer to unlock iOS Web Audio
        const silentBuf = this.audioCtx.createBuffer(1, 160, 16000);
        const src = this.audioCtx.createBufferSource();
        src.buffer = silentBuf;
        src.connect(this.audioCtx.destination);
        src.start(0);
      }

      const el = this._ensureFallbackAudioElement();
      if (el) {
        el.muted = !playConfirmation;
        el.currentTime = 0;
        const p = el.play();
        if (p && typeof p.then === 'function') {
          await p.catch(() => {});
        }
        if (!playConfirmation) {
          el.pause();
          el.currentTime = 0;
          el.muted = false;
        }
      }

      this.isMobileArmed = true;
      if (this.wakeLockPreferred) {
        this.requestWakeLock();
      }
      window.dispatchEvent(new CustomEvent('smartmed:mobileAudioArmed', { detail: { armed: true } }));
      return true;
    } catch (e) {
      return false;
    }
  }

  async requestWakeLock() {
    if (!('wakeLock' in navigator)) return false;
    try {
      this.wakeLock = await navigator.wakeLock.request('screen');
      this.wakeLockPreferred = true;
      localStorage.setItem('smartmed_wakelock', 'true');
      this.wakeLock.addEventListener('release', () => {
        window.dispatchEvent(new CustomEvent('smartmed:wakeLockChanged', { detail: { active: false } }));
      });
      window.dispatchEvent(new CustomEvent('smartmed:wakeLockChanged', { detail: { active: true } }));
      return true;
    } catch (e) {
      return false;
    }
  }

  async releaseWakeLock() {
    this.wakeLockPreferred = false;
    localStorage.setItem('smartmed_wakelock', 'false');
    if (this.wakeLock) {
      try { await this.wakeLock.release(); } catch (e) {}
      this.wakeLock = null;
    }
    window.dispatchEvent(new CustomEvent('smartmed:wakeLockChanged', { detail: { active: false } }));
  }

  isWakeLockActive() {
    return !!(this.wakeLock && !this.wakeLock.released);
  }

  setSound(soundType) {
    this.currentSound = soundType;
    localStorage.setItem('smartmed_sound', soundType);
  }

  setVolume(vol) {
    this.volume = Math.max(0, Math.min(1, vol));
    localStorage.setItem('smartmed_volume', this.volume.toString());
    if (this.fallbackAudioEl) this.fallbackAudioEl.volume = this.volume;
  }

  triggerVibration(pattern = [500, 200, 500, 200, 600]) {
    if ('vibrate' in navigator) {
      try { navigator.vibrate(pattern); } catch (e) {}
    }
  }

  stopVibration() {
    if ('vibrate' in navigator) {
      try { navigator.vibrate(0); } catch (e) {}
    }
  }

  async playToneBurst(soundType = this.currentSound) {
    this.initAudioContext();

    // Always try HTML5 WAV element on mobile if WebAudio is suspended or as dual reinforcement
    const fallbackEl = this._ensureFallbackAudioElement();
    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      try { await this.audioCtx.resume(); } catch (e) {}
    }

    if (!this.audioCtx || this.audioCtx.state !== 'running') {
      if (fallbackEl) {
        fallbackEl.volume = this.volume;
        fallbackEl.currentTime = 0;
        fallbackEl.play().catch(() => {});
      }
      return;
    }

    const ctx = this.audioCtx;
    const now = ctx.currentTime;
    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(this.volume, now);
    masterGain.connect(ctx.destination);
    this.activeNodes.push(masterGain);

    if (soundType === 'soundChime') {
      const freqs = [523.25, 659.25, 783.99, 1046.50];
      freqs.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const noteGain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + idx * 0.15);
        noteGain.gain.setValueAtTime(0, now + idx * 0.15);
        noteGain.gain.linearRampToValueAtTime(0.45 * this.volume, now + idx * 0.15 + 0.05);
        noteGain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.15 + 1.15);
        osc.connect(noteGain);
        noteGain.connect(masterGain);
        osc.start(now + idx * 0.15);
        osc.stop(now + idx * 0.15 + 1.2);
        this.activeNodes.push(osc, noteGain);
      });
    } else if (soundType === 'soundBell') {
      const baseFreq = 440;
      const harmonics = [1, 2.76, 5.4, 8.93];
      harmonics.forEach((mult, idx) => {
        const osc = ctx.createOscillator();
        const noteGain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(baseFreq * mult, now);
        const amp = (0.5 / (idx + 1)) * this.volume;
        noteGain.gain.setValueAtTime(amp, now);
        noteGain.gain.exponentialRampToValueAtTime(0.0001, now + 2.4);
        osc.connect(noteGain);
        noteGain.connect(masterGain);
        osc.start(now);
        osc.stop(now + 2.5);
        this.activeNodes.push(osc, noteGain);
      });
    } else if (soundType === 'soundBeep') {
      [0, 0.25].forEach((startOffset) => {
        const osc = ctx.createOscillator();
        const noteGain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(880, now + startOffset);
        noteGain.gain.setValueAtTime(0, now + startOffset);
        noteGain.gain.linearRampToValueAtTime(0.55 * this.volume, now + startOffset + 0.02);
        noteGain.gain.setValueAtTime(0.55 * this.volume, now + startOffset + 0.15);
        noteGain.gain.linearRampToValueAtTime(0.001, now + startOffset + 0.18);
        osc.connect(noteGain);
        noteGain.connect(masterGain);
        osc.start(now + startOffset);
        osc.stop(now + startOffset + 0.2);
        this.activeNodes.push(osc, noteGain);
      });
    } else {
      const osc = ctx.createOscillator();
      const noteGain = ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(820, now);
      osc.frequency.setValueAtTime(620, now + 0.2);
      osc.frequency.setValueAtTime(820, now + 0.4);
      osc.frequency.setValueAtTime(620, now + 0.6);
      noteGain.gain.setValueAtTime(0.32 * this.volume, now);
      noteGain.gain.linearRampToValueAtTime(0.001, now + 0.8);
      osc.connect(noteGain);
      noteGain.connect(masterGain);
      osc.start(now);
      osc.stop(now + 0.85);
      this.activeNodes.push(osc, noteGain);
    }
  }

  startAlarmLoop() {
    if (this.isPlaying) return;
    this.isPlaying = true;
    this.playToneBurst();
    this.triggerVibration();

    this.loopTimer = setInterval(() => {
      if (this.isPlaying) {
        this.playToneBurst();
        this.triggerVibration();
      }
    }, 3000);
  }

  stopAlarmLoop() {
    this.isPlaying = false;
    if (this.loopTimer) {
      clearInterval(this.loopTimer);
      this.loopTimer = null;
    }
    this.stopVibration();

    if (this.fallbackAudioEl && !this.fallbackAudioEl.paused) {
      try {
        this.fallbackAudioEl.pause();
        this.fallbackAudioEl.currentTime = 0;
      } catch (e) {}
    }

    this.activeNodes.forEach(node => {
      try {
        if (node.stop) node.stop();
        if (node.disconnect) node.disconnect();
      } catch (e) {}
    });
    this.activeNodes = [];
  }
}

window.alarmAudio = new AlarmAudioManager();
