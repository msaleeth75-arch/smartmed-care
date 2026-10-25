/**
 * SmartMed Care - Web Audio API Synthesizer & Alarm Engine
 * Generates alarm tones directly in the browser with zero external MP3 dependencies.
 * Handles audio context unlocking and mobile vibration.
 */

class AlarmAudioManager {
  constructor() {
    this.audioCtx = null;
    this.currentSound = localStorage.getItem('smartmed_sound') || 'soundChime';
    this.volume = parseFloat(localStorage.getItem('smartmed_volume') || '0.8');
    this.isPlaying = false;
    this.activeNodes = [];
    this.loopTimer = null;
  }

  initAudioContext() {
    if (!this.audioCtx) {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (AudioContext) {
        this.audioCtx = new AudioContext();
      }
    }
    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      this.audioCtx.resume();
    }
  }

  setSound(soundType) {
    this.currentSound = soundType;
    localStorage.setItem('smartmed_sound', soundType);
  }

  setVolume(vol) {
    this.volume = Math.max(0, Math.min(1, vol));
    localStorage.setItem('smartmed_volume', this.volume.toString());
  }

  triggerVibration(pattern = [500, 250, 500, 250, 500]) {
    if ('vibrate' in navigator) {
      try {
        navigator.vibrate(pattern);
      } catch (e) {
        console.warn('Vibration not permitted by browser:', e);
      }
    }
  }

  stopVibration() {
    if ('vibrate' in navigator) {
      try {
        navigator.vibrate(0);
      } catch (e) {
        // Ignore
      }
    }
  }

  // Plays a single burst of the selected synthesized tone
  playToneBurst(soundType = this.currentSound) {
    this.initAudioContext();
    if (!this.audioCtx) return;

    const ctx = this.audioCtx;
    const now = ctx.currentTime;
    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(this.volume, now);
    masterGain.connect(ctx.destination);
    this.activeNodes.push(masterGain);

    if (soundType === 'soundChime') {
      // Pleasant melodic chime (C5 - E5 - G5 - C6)
      const freqs = [523.25, 659.25, 783.99, 1046.50];
      freqs.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const noteGain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + idx * 0.15);

        noteGain.gain.setValueAtTime(0, now + idx * 0.15);
        noteGain.gain.linearRampToValueAtTime(0.4 * this.volume, now + idx * 0.15 + 0.05);
        noteGain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.15 + 1.2);

        osc.connect(noteGain);
        noteGain.connect(masterGain);

        osc.start(now + idx * 0.15);
        osc.stop(now + idx * 0.15 + 1.25);
        this.activeNodes.push(osc, noteGain);
      });
    } else if (soundType === 'soundBell') {
      // Deep soothing temple bell with harmonics
      const baseFreq = 440; // A4
      const harmonics = [1, 2.76, 5.4, 8.93];
      harmonics.forEach((mult, idx) => {
        const osc = ctx.createOscillator();
        const noteGain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(baseFreq * mult, now);

        const amp = (0.5 / (idx + 1)) * this.volume;
        noteGain.gain.setValueAtTime(amp, now);
        noteGain.gain.exponentialRampToValueAtTime(0.0001, now + 2.5);

        osc.connect(noteGain);
        noteGain.connect(masterGain);

        osc.start(now);
        osc.stop(now + 2.6);
        this.activeNodes.push(osc, noteGain);
      });
    } else if (soundType === 'soundBeep') {
      // Standard hospital monitor beep (2 short high beeps)
      [0, 0.25].forEach((startOffset) => {
        const osc = ctx.createOscillator();
        const noteGain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(880, now + startOffset);

        noteGain.gain.setValueAtTime(0, now + startOffset);
        noteGain.gain.linearRampToValueAtTime(0.5 * this.volume, now + startOffset + 0.02);
        noteGain.gain.setValueAtTime(0.5 * this.volume, now + startOffset + 0.15);
        noteGain.gain.linearRampToValueAtTime(0.001, now + startOffset + 0.18);

        osc.connect(noteGain);
        noteGain.connect(masterGain);

        osc.start(now + startOffset);
        osc.stop(now + startOffset + 0.2);
        this.activeNodes.push(osc, noteGain);
      });
    } else {
      // Urgent alert pulse (alternating 600Hz and 900Hz)
      const osc = ctx.createOscillator();
      const noteGain = ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(800, now);
      osc.frequency.setValueAtTime(600, now + 0.2);
      osc.frequency.setValueAtTime(800, now + 0.4);
      osc.frequency.setValueAtTime(600, now + 0.6);

      noteGain.gain.setValueAtTime(0.3 * this.volume, now);
      noteGain.gain.linearRampToValueAtTime(0.001, now + 0.8);

      osc.connect(noteGain);
      noteGain.connect(masterGain);

      osc.start(now);
      osc.stop(now + 0.85);
      this.activeNodes.push(osc, noteGain);
    }
  }

  // Starts recurring alarm loop
  startAlarmLoop() {
    if (this.isPlaying) return;
    this.isPlaying = true;
    this.playToneBurst();
    this.triggerVibration();

    // Repeat tone burst every 3 seconds until stopped
    this.loopTimer = setInterval(() => {
      if (this.isPlaying) {
        this.playToneBurst();
        this.triggerVibration();
      }
    }, 3200);
  }

  // Stops all active tones and loops
  stopAlarmLoop() {
    this.isPlaying = false;
    if (this.loopTimer) {
      clearInterval(this.loopTimer);
      this.loopTimer = null;
    }
    this.stopVibration();

    // Clean up nodes
    this.activeNodes.forEach(node => {
      try {
        if (node.stop) node.stop();
        if (node.disconnect) node.disconnect();
      } catch (e) {
        // Node already stopped
      }
    });
    this.activeNodes = [];
  }
}

window.alarmAudio = new AlarmAudioManager();
