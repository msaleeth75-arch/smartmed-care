/**
 * SmartMed Care - Lightweight Animated Tutorial Walkthrough Player (Lazy-Loaded)
 * Renders an interactive 8-chapter HD Canvas walkthrough of the actual SmartMed Care workflow
 * with Play/Pause, scrubbable progress bar, Fullscreen, CC Subtitles, optional voice narration,
 * mobile responsiveness, and full transcript — zero heavy MP4 downloads and zero autoplay.
 */

class SmartMedTutorialPlayer {
  constructor(mountId) {
    this.mountId = mountId;
    this.durationSec = 80;
    this.currentTime = 0;
    this.isPlaying = false;
    this.hasStarted = false;
    this.subtitlesOn = true;
    this.narrationOn = false;
    this.lastFrameTs = null;
    this.rafId = null;
    this.lastSpokenChapter = -1;

    this.chapters = [
      {
        start: 0, end: 10, step: 'Step 1 of 8',
        title: 'Register & Log In Securely',
        subtitle: 'Step 1: Register and Log In. Tap Sign In, create your private account with email or Google, and protect your health data.',
        uiTag: '🔐 Private Account Vault',
        bullets: ['Enter Full Name & Email', 'Remember Login Securely', 'Separate Private Dashboard'],
        accent: '#0284c7'
      },
      {
        start: 10, end: 20, step: 'Step 2 of 8',
        title: 'Access Your Smart Dashboard',
        subtitle: 'Step 2: Access Your Dashboard. Open Today\'s Schedule to view your live countdown, daily adherence ring, and pending doses.',
        uiTag: '📅 Today\'s Schedule',
        bullets: ['Live Next-Dose Countdown', 'Daily Adherence Ring %', 'Morning / Afternoon / Night'],
        accent: '#0ea5e9'
      },
      {
        start: 20, end: 30, step: 'Step 3 of 8',
        title: 'Add a Medicine & Dosage',
        subtitle: 'Step 3: Add a Medicine. Add a resident or profile, then enter the medicine name, dosage, and meal instructions.',
        uiTag: '💊 Add Medicine Schedule',
        bullets: ['Medicine Name & Dosage', 'Before / After Meals Rule', 'Optional Stock & Expiry'],
        accent: '#10b981'
      },
      {
        start: 30, end: 40, step: 'Step 4 of 8',
        title: 'Set Reminders & Arm Mobile Audio',
        subtitle: 'Step 4: Set Medicine Reminders. Choose one or more daily times, repeat days, and arm mobile audio alerts.',
        uiTag: '🔔 Mobile Alarm Ready',
        bullets: ['Multiple Daily Reminder Times', 'Tap "Arm Mobile Alarm"', '30-Min Catch-Up Protection'],
        accent: '#f59e0b'
      },
      {
        start: 40, end: 50, step: 'Step 5 of 8',
        title: 'Track Taken & Missed Doses',
        subtitle: 'Step 5: Track Taken and Missed Medicines. Tap TAKEN when completed, SNOOZE for 5 minutes, or mark MISSED for caregiver review.',
        uiTag: '✅ Dose Status Tracking',
        bullets: ['1-Tap TAKEN Button', '5-Minute Snooze Option', 'Weekly & Monthly Reports'],
        accent: '#16a34a'
      },
      {
        start: 50, end: 60, step: 'Step 6 of 8',
        title: 'Connect Phone & Smartwatches',
        subtitle: 'Step 6: Connect Supported Devices. Enable browser notifications and forward phone alerts to Noise, Apple Watch, or Wear OS.',
        uiTag: '⌚ Device Connections',
        bullets: ['NoiseFit App Forwarding', 'Apple Watch iOS Mirroring', 'Wear OS & Test Alert Button'],
        accent: '#6366f1'
      },
      {
        start: 60, end: 70, step: 'Step 7 of 8',
        title: 'Family Care & Caregiver Access',
        subtitle: 'Step 7: Family Monitoring with Permission. Open Care Modules to authorize family caregivers, emergency contacts, and Senior Mode.',
        uiTag: '👨‍👩‍👧 Family Care Consent',
        bullets: ['Grant Caregiver Permissions', 'Emergency 1-Tap Phone Link', 'Enable Senior Mode Anytime'],
        accent: '#ec4899'
      },
      {
        start: 70, end: 80, step: 'Step 8 of 8',
        title: 'Switch Language & Voice Care',
        subtitle: 'Step 8: Change Language Anytime. Pick English, Kannada, Hindi, Malayalam, Tamil, Arabic, or Urdu for spoken and screen reminders.',
        uiTag: '🌐 17 Languages + Voice',
        bullets: ['English, Kannada, Hindi', 'Malayalam, Tamil, Arabic, Urdu', 'Spoken Voice Reminders'],
        accent: '#0891b2'
      }
    ];

    this.init();
  }

  init() {
    const host = document.getElementById(this.mountId);
    if (!host) return;

    host.innerHTML = `
      <div id="tutorial-player-shell" class="tutorial-player-shell glass-card">
        <div class="tutorial-stage-wrap">
          <canvas id="tutorial-canvas" width="960" height="540" aria-label="SmartMed Care Interactive Tutorial Video"></canvas>

          <!-- Thumbnail Poster Overlay (Shown before playback — zero autoplay) -->
          <div id="tutorial-poster-overlay" class="tutorial-poster-overlay">
            <img src="./images/hero-smartmed-3d.jpg" alt="SmartMed Care Tutorial Preview" width="1100" height="619" loading="lazy" class="tutorial-poster-img" />
            <div class="tutorial-poster-scrim">
              <button type="button" id="tutorial-big-play" class="tutorial-big-play-btn" aria-label="Play SmartMed Care Tutorial">
                ▶ <span>Watch Interactive Walkthrough (01:20)</span>
              </button>
              <small>Includes 8 guided steps, subtitles, fullscreen &amp; transcript</small>
            </div>
          </div>

          <!-- Live Subtitle Caption Bar -->
          <div id="tutorial-subtitle-bar" class="tutorial-subtitle-bar" aria-live="polite"></div>
        </div>

        <!-- Custom Video Controls -->
        <div class="tutorial-controls-bar">
          <button type="button" id="tut-play-btn" class="btn btn-primary btn-sm" aria-label="Play or Pause">▶ Play</button>
          <span id="tut-time-label" class="tut-time-label">00:00 / 01:20</span>
          <input type="range" id="tut-seek-bar" class="tut-seek-bar" min="0" max="80" step="0.1" value="0" aria-label="Seek tutorial timeline" />
          <button type="button" id="tut-cc-btn" class="btn btn-outline btn-sm active-cc" aria-pressed="true" title="Toggle Subtitles">CC On</button>
          <button type="button" id="tut-voice-btn" class="btn btn-outline btn-sm" aria-pressed="false" title="Toggle Spoken Narration">🔇 Voice</button>
          <button type="button" id="tut-fs-btn" class="btn btn-outline btn-sm" title="Fullscreen">⛶</button>
        </div>

        <!-- Chapter Jump Pills -->
        <div class="tutorial-chapters-row">
          ${this.chapters.map((ch, idx) => `
            <button type="button" class="tut-chapter-chip" data-tut-chapter="${idx}">
              ${idx + 1}. ${ch.title.split(' ').slice(0, 3).join(' ')}
            </button>
          `).join('')}
        </div>
      </div>
    `;

    this.canvas = document.getElementById('tutorial-canvas');
    this.ctx = this.canvas ? this.canvas.getContext('2d') : null;
    this.posterOverlay = document.getElementById('tutorial-poster-overlay');
    this.subtitleBar = document.getElementById('tutorial-subtitle-bar');
    this.playBtn = document.getElementById('tut-play-btn');
    this.seekBar = document.getElementById('tut-seek-bar');
    this.timeLabel = document.getElementById('tut-time-label');
    this.ccBtn = document.getElementById('tut-cc-btn');
    this.voiceBtn = document.getElementById('tut-voice-btn');
    this.fsBtn = document.getElementById('tut-fs-btn');
    this.shell = document.getElementById('tutorial-player-shell');

    this._bindEvents();
    this._renderFrame();
  }

  _bindEvents() {
    document.getElementById('tutorial-big-play').onclick = () => this.play();
    this.playBtn.onclick = () => (this.isPlaying ? this.pause() : this.play());
    if (this.canvas) {
      this.canvas.onclick = () => (this.isPlaying ? this.pause() : this.play());
    }

    this.seekBar.oninput = (e) => {
      this.hasStarted = true;
      if (this.posterOverlay) this.posterOverlay.style.display = 'none';
      this.currentTime = parseFloat(e.target.value) || 0;
      this.lastSpokenChapter = -1;
      this._renderFrame();
    };

    this.ccBtn.onclick = () => {
      this.subtitlesOn = !this.subtitlesOn;
      this.ccBtn.textContent = this.subtitlesOn ? 'CC On' : 'CC Off';
      this.ccBtn.setAttribute('aria-pressed', String(this.subtitlesOn));
      this.ccBtn.classList.toggle('active-cc', this.subtitlesOn);
      this._updateSubtitle();
    };

    this.voiceBtn.onclick = () => {
      this.narrationOn = !this.narrationOn;
      this.voiceBtn.textContent = this.narrationOn ? '🔊 Voice' : '🔇 Voice';
      this.voiceBtn.setAttribute('aria-pressed', String(this.narrationOn));
      if (!this.narrationOn && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      } else if (this.narrationOn && this.isPlaying) {
        this.lastSpokenChapter = -1;
        this._maybeSpeakChapter();
      }
    };

    this.fsBtn.onclick = () => {
      if (!document.fullscreenElement) {
        const target = this.shell;
        if (target.requestFullscreen) target.requestFullscreen();
        else if (target.webkitRequestFullscreen) target.webkitRequestFullscreen();
      } else {
        document.exitFullscreen().catch(() => {});
      }
    };

    document.querySelectorAll('[data-tut-chapter]').forEach(btn => {
      btn.onclick = () => {
        const idx = parseInt(btn.getAttribute('data-tut-chapter'), 10);
        const ch = this.chapters[idx];
        if (!ch) return;
        this.currentTime = ch.start + 0.1;
        this.lastSpokenChapter = -1;
        this.play();
      };
    });
  }

  play() {
    this.hasStarted = true;
    if (this.posterOverlay) this.posterOverlay.style.display = 'none';
    if (this.currentTime >= this.durationSec) {
      this.currentTime = 0;
      this.lastSpokenChapter = -1;
    }
    this.isPlaying = true;
    this.playBtn.textContent = '⏸ Pause';
    this.lastFrameTs = performance.now();
    this._tick();
  }

  pause() {
    this.isPlaying = false;
    this.playBtn.textContent = '▶ Play';
    if (this.rafId) cancelAnimationFrame(this.rafId);
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
  }

  _tick() {
    if (!this.isPlaying) return;
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.lastFrameTs) / 1000);
    this.lastFrameTs = now;
    this.currentTime += dt;

    if (this.currentTime >= this.durationSec) {
      this.currentTime = this.durationSec;
      this._renderFrame();
      this.pause();
      return;
    }

    this._renderFrame();
    this.rafId = requestAnimationFrame(() => this._tick());
  }

  _getCurrentChapterIndex() {
    const t = Math.min(this.durationSec - 0.01, Math.max(0, this.currentTime));
    const idx = this.chapters.findIndex(c => t >= c.start && t < c.end);
    return idx >= 0 ? idx : 0;
  }

  _maybeSpeakChapter() {
    if (!this.narrationOn || !this.isPlaying || !('speechSynthesis' in window)) return;
    const idx = this._getCurrentChapterIndex();
    if (idx !== this.lastSpokenChapter) {
      this.lastSpokenChapter = idx;
      window.speechSynthesis.cancel();
      const utt = new SpeechSynthesisUtterance(this.chapters[idx].subtitle);
      utt.rate = 0.95;
      window.speechSynthesis.speak(utt);
    }
  }

  _updateSubtitle() {
    if (!this.subtitleBar) return;
    if (!this.subtitlesOn || !this.hasStarted) {
      this.subtitleBar.style.display = 'none';
      return;
    }
    const ch = this.chapters[this._getCurrentChapterIndex()];
    this.subtitleBar.style.display = 'block';
    this.subtitleBar.textContent = ch.subtitle;
  }

  _formatSec(sec) {
    const s = Math.floor(sec);
    return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  }

  _renderFrame() {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const w = 960;
    const h = 540;
    const chIdx = this._getCurrentChapterIndex();
    const ch = this.chapters[chIdx];
    const chapterProgress = Math.min(1, Math.max(0, (this.currentTime - ch.start) / (ch.end - ch.start)));

    // Sync UI controls
    if (this.seekBar) this.seekBar.value = String(this.currentTime.toFixed(1));
    if (this.timeLabel) this.timeLabel.textContent = `${this._formatSec(this.currentTime)} / 01:20`;
    document.querySelectorAll('[data-tut-chapter]').forEach((el, i) => {
      el.classList.toggle('active', i === chIdx && this.hasStarted);
    });
    this._updateSubtitle();
    this._maybeSpeakChapter();

    // Background studio gradient
    const bg = ctx.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, '#0b1628');
    bg.addColorStop(0.6, '#0f2744');
    bg.addColorStop(1, '#083344');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Subtle animated glow orb
    ctx.save();
    ctx.globalAlpha = 0.22;
    ctx.fillStyle = ch.accent;
    ctx.beginPath();
    ctx.arc(730 + Math.sin(this.currentTime * 1.3) * 18, 170 + Math.cos(this.currentTime) * 14, 170, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Top Header Bar inside Video Walkthrough
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fillRect(42, 32, w - 84, 52);
    ctx.fillStyle = '#38bdf8';
    ctx.font = 'bold 20px system-ui, sans-serif';
    ctx.fillText('💊 SmartMed Care Walkthrough', 64, 65);
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '600 17px system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(ch.step, w - 64, 65);
    ctx.textAlign = 'left';

    // Left Story Copy
    ctx.fillStyle = ch.accent;
    this._roundRect(ctx, 48, 118, 250, 36, 18);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 16px system-ui, sans-serif';
    ctx.fillText(ch.uiTag, 66, 142);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 34px system-ui, sans-serif';
    this._wrapText(ctx, ch.title, 48, 200, 420, 42);

    // Animated Checklist Bullets
    ch.bullets.forEach((b, idx) => {
      const reveal = Math.min(1, Math.max(0, (chapterProgress - idx * 0.2) * 3));
      ctx.save();
      ctx.globalAlpha = 0.25 + 0.75 * reveal;
      const by = 290 + idx * 50;
      ctx.fillStyle = 'rgba(255,255,255,0.09)';
      this._roundRect(ctx, 48, by, 405, 38, 10);
      ctx.fill();
      ctx.fillStyle = '#4ade80';
      ctx.font = 'bold 18px system-ui, sans-serif';
      ctx.fillText('✓', 64, by + 25);
      ctx.fillStyle = '#f8fafc';
      ctx.font = '600 18px system-ui, sans-serif';
      ctx.fillText(b, 92, by + 25);
      ctx.restore();
    });

    // Right Animated Mockup Card representing Actual SmartMed UI
    const cardX = 505;
    const cardY = 118;
    const cardW = 408;
    const cardH = 318;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.96)';
    this._roundRect(ctx, cardX, cardY, cardW, cardH, 20);
    ctx.fill();

    // Accent strip inside UI preview card
    ctx.fillStyle = ch.accent;
    this._roundRect(ctx, cardX + 20, cardY + 20, cardW - 40, 56, 12);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 18px system-ui, sans-serif';
    ctx.fillText(ch.uiTag, cardX + 36, cardY + 54);

    // Simulated UI rows inside card
    const pulse = 0.5 + 0.5 * Math.sin(this.currentTime * 4);
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 20px system-ui, sans-serif';
    ctx.fillText('Metformin 500 mg • 08:30 AM', cardX + 24, cardY + 114);
    ctx.fillStyle = '#475569';
    ctx.font = '16px system-ui, sans-serif';
    ctx.fillText('Ramesh Patil (Room 104-A) • After Meals', cardX + 24, cardY + 142);

    // Interactive Animated Action Button inside preview
    ctx.fillStyle = chIdx === 4 ? '#16a34a' : ch.accent;
    this._roundRect(ctx, cardX + 24, cardY + 174, cardW - 48, 52, 12);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 19px system-ui, sans-serif';
    const actionLabel = chIdx === 0 ? 'Sign In Privately' :
      chIdx === 3 ? '🔔 Arm Mobile Alarm' :
      chIdx === 4 ? '✓ MARK TAKEN' :
      chIdx === 7 ? '🌐 English / ಕನ್ನಡ / हिन्दी' : 'Next Step →';
    ctx.fillText(actionLabel, cardX + 44, cardY + 206);

    // Progress meter inside card
    ctx.fillStyle = '#e2e8f0';
    this._roundRect(ctx, cardX + 24, cardY + 254, cardW - 48, 16, 8);
    ctx.fill();
    ctx.fillStyle = '#16a34a';
    const fillW = Math.max(24, (cardW - 48) * (0.35 + 0.65 * Math.abs(Math.sin(this.currentTime * 0.6 + pulse * 0.2))));
    this._roundRect(ctx, cardX + 24, cardY + 254, fillW, 16, 8);
    ctx.fill();
    ctx.fillStyle = '#334155';
    ctx.font = '600 14px system-ui, sans-serif';
    ctx.fillText('Live SmartMed Care Sync & Adherence', cardX + 24, cardY + 292);
  }

  _roundRect(ctx, x, y, width, height, radius) {
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + width - radius, y);
    ctx.quadraticCurveTo(x + width, y, x + width, y + radius);
    ctx.lineTo(x + width, y + height - radius);
    ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
    ctx.lineTo(x + radius, y + height);
    ctx.quadraticCurveTo(x, y + height, x, y + height - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.closePath();
  }

  _wrapText(ctx, text, x, y, maxWidth, lineHeight) {
    const words = text.split(' ');
    let line = '';
    let currY = y;
    for (let n = 0; n < words.length; n++) {
      const testLine = line + words[n] + ' ';
      if (ctx.measureText(testLine).width > maxWidth && n > 0) {
        ctx.fillText(line.trim(), x, currY);
        line = words[n] + ' ';
        currY += lineHeight;
      } else {
        line = testLine;
      }
    }
    ctx.fillText(line.trim(), x, currY);
  }
}

window.SmartMedTutorialPlayer = SmartMedTutorialPlayer;
