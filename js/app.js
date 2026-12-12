/**
 * SmartMed Care - Main Application Controller
 * Coordinates authentication, cached storage, smart medicine dashboard, live countdown & alarm scheduler,
 * lazy-loaded AI/Reports/Care modules, theme, accessibility, and device connectivity.
 */

class SmartMedApp {
  constructor() {
    this.activeAlarm = null;
    this.snoozedDoses = [];
    this.schedulerTimer = null;
    this.countdownTimer = null;
    this.nextDueTimestamp = null;
    this.nextDueInfo = null;
    this.currentView = 'dashboard';
    this.activeResidentFilter = 'all';
    this.activeStatusFilter = 'all';
    this.searchTerm = '';
    this.announcements = [];

    this.tickScheduler = this.tickScheduler.bind(this);
    this.updateCountdownDisplay = this.updateCountdownDisplay.bind(this);
  }

  async init() {
    // 1. Apply saved theme & accessibility font size immediately (prevents flash)
    const savedTheme = localStorage.getItem('smartmed_theme') ||
      (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    this.setTheme(savedTheme, false);

    const storedFontSize = localStorage.getItem('smartmed_fontsize') || 'normal';
    this.setFontSize(storedFontSize);

    // 2. Initialize i18n
    window.i18n.applyTranslations();

    // 3. Initialize Auth & Cloud/Local Namespace
    await window.authManager.init();
    this._applyAuthState(window.authManager.getUser());

    window.addEventListener('smartmed:authChanged', async (e) => {
      this._applyAuthState(e.detail.user);
      await this._syncCloudAndConfig();
      this.updateResidentFilters();
      this.renderCurrentView();
    });

    // 4. Bind UI events & voice events
    this.bindEvents();
    this.updateVoiceStatusBadge();

    // Handle deep links from separate Home page (?view=..., ?demo=1, ?auth=login)
    const params = new URLSearchParams(window.location.search);
    const requestedView = params.get('view');
    const validViews = ['dashboard', 'residents', 'schedules', 'ai', 'history', 'care', 'devices', 'settings'];
    if (requestedView && validViews.includes(requestedView)) {
      this.currentView = requestedView;
    }
    if (params.get('demo') === '1') {
      window.storageManager.loadSampleDemoData();
      window.smartUtils.showToast(window.i18n.t('demoDataSuccess', 'Sample residents and schedules loaded!'), 'success');
    }
    if (params.get('senior') === '1') {
      this.setElderlyMode(true, true, false);
    }

    // 5. Render initial view & start timers
    this.updateResidentFilters();
    await this.switchView(this.currentView);
    this.startScheduler();
    this.startCountdownTicker();

    const authParam = params.get('auth');
    if (authParam === 'login' || authParam === 'register') {
      this.openAuthModal(authParam);
    }

    // 6. Update notification permission UI
    window.notifications.updatePermissionUI();

    // 7. Non-blocking cloud sync & admin-configured languages/announcements
    this._syncCloudAndConfig();
  }

  _applyAuthState(user) {
    const uid = user ? user.uid : 'guest_local';
    window.storageManager.setNamespace(uid);

    const care = window.storageManager.getCareSettings();
    const seniorOn = localStorage.getItem('smartmed_senior_mode') === 'true' || !!care.elderlyMode;
    this.setElderlyMode(seniorOn, false, false);

    if (user && user.displayName && user.mode !== 'guest' && window.voiceReminder) {
      if (!localStorage.getItem('smartmed_user_name')) {
        window.voiceReminder.setUserName(user.displayName);
      }
    }

    this.updateAuthHeaderUI(user);
  }

  async _syncCloudAndConfig() {
    const fb = window.firebaseService;
    if (!fb || !fb.isInitialized) return;

    const synced = await window.storageManager.syncFromCloud();
    if (synced) {
      this.updateResidentFilters();
      this.renderCurrentView();
    }

    // Fetch public enabled languages from systemConfig
    const langCfg = await fb.fetchSystemLanguages();
    if (langCfg && Array.isArray(langCfg.enabled) && langCfg.enabled.length > 0) {
      this.applyAdminLanguageFilter(langCfg.enabled);
    }

    // Fetch announcements if authenticated
    if (window.authManager.isAuthenticated()) {
      this.announcements = await fb.fetchAnnouncements();
      this.updateAnnouncementsUI();
    } else {
      this.announcements = [];
      this.updateAnnouncementsUI();
    }
  }

  applyAdminLanguageFilter(enabledCodes) {
    document.querySelectorAll('.language-select option').forEach(opt => {
      opt.hidden = !enabledCodes.includes(opt.value);
    });
  }

  updateAuthHeaderUI(user) {
    const badgeEl = document.getElementById('header-user-pill');
    const authGate = document.getElementById('auth-welcome-strip');
    if (badgeEl) {
      if (user && user.mode !== 'guest') {
        const modeTag = user.mode === 'firebase' ? '☁️' : '🔒';
        badgeEl.innerHTML = `${modeTag} <span>${window.smartUtils.escapeHTML(user.displayName)}</span>`;
        badgeEl.title = `${user.email || ''} (${user.mode === 'firebase' ? 'Cloud Synced' : 'Local Private Vault'})`;
      } else {
        badgeEl.innerHTML = `👤 <span data-i18n="signInBtn">${window.i18n.t('signInBtn', 'Sign In')}</span>`;
        badgeEl.title = 'Sign in or create a private account';
      }
    }

    if (authGate) {
      if (!user) {
        authGate.style.display = 'flex';
      } else {
        authGate.style.display = 'none';
      }
    }
  }

  updateAnnouncementsUI() {
    const bellBtn = document.getElementById('btn-announcements');
    const countEl = document.getElementById('announcements-count');
    if (!bellBtn || !countEl) return;
    if (this.announcements.length > 0) {
      bellBtn.style.display = 'inline-flex';
      countEl.textContent = String(this.announcements.length);
    } else {
      bellBtn.style.display = 'none';
    }
  }

  // --- NAVIGATION & LAZY LOADING ---
  async switchView(viewName) {
    this.currentView = viewName;

    document.querySelectorAll('.nav-link').forEach(link => {
      link.classList.toggle('active', link.getAttribute('data-view') === viewName);
    });

    document.querySelectorAll('.view-section').forEach(sec => {
      sec.classList.toggle('active-view', sec.id === `view-${viewName}`);
    });

    await this.renderCurrentView();
  }

  async renderCurrentView() {
    switch (this.currentView) {
      case 'home':
        this.renderHomeView();
        break;
      case 'dashboard':
        this.renderDashboard();
        break;
      case 'residents':
        this.renderResidentsList();
        break;
      case 'schedules':
        this.renderSchedulesList();
        break;
      case 'ai':
        await this.renderAIView();
        break;
      case 'history':
        await this.renderHistoryList();
        break;
      case 'care':
        await this.renderCareModulesView();
        break;
      case 'devices':
        await this.renderDevicesView();
        break;
      case 'settings':
        this.renderSettingsView();
        break;
    }
  }

  async renderAIView() {
    const container = document.getElementById('ai-assistant-container');
    if (!container) return;
    if (!window.aiAssistant) {
      container.innerHTML = `<div class="skeleton-card">Loading SmartMed AI Assistant...</div>`;
      await window.smartUtils.loadScriptOnce('./js/ai-assistant.js');
    }
    window.aiAssistant.renderView('ai-assistant-container');
  }

  async renderCareModulesView() {
    const container = document.getElementById('care-modules-container');
    if (!container) return;
    if (!window.careModules) {
      container.innerHTML = `<div class="skeleton-card">Loading Modular Care Extensions...</div>`;
      await window.smartUtils.loadScriptOnce('./js/modules-care.js');
    }
    window.careModules.renderView('care-modules-container');
  }

  // --- DASHBOARD (TODAY'S MEDICINES & COUNTDOWN) ---
  _isScheduleActiveOnDate(schedule, dateObj) {
    const dateStr = window.smartUtils.getLocalDateStr(dateObj);
    if (schedule.startDate && schedule.startDate > dateStr) return false;
    if (schedule.endDate && schedule.endDate < dateStr) return false;

    const dayOfWeek = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][dateObj.getDay()];
    const isWeekend = dayOfWeek === 'sat' || dayOfWeek === 'sun';
    if (!schedule.days || schedule.days.includes('all')) return true;
    if (schedule.days.includes('weekdays') && !isWeekend) return true;
    if (schedule.days.includes('weekends') && isWeekend) return true;
    return schedule.days.includes(dayOfWeek);
  }

  renderDashboard() {
    const container = document.getElementById('today-doses-container');
    if (!container) return;

    const esc = window.smartUtils.escapeHTML;
    const schedules = window.storageManager.getSchedules();
    const residents = window.storageManager.getResidents();
    const history = window.storageManager.getHistory();

    const now = new Date();
    const todayStr = window.smartUtils.getLocalDateStr(now);
    const currentTimeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

    let allTodayDoses = [];
    let nextUpcoming = null;

    schedules.forEach(schedule => {
      if (!this._isScheduleActiveOnDate(schedule, now)) return;

      (schedule.times || []).forEach(timeStr => {
        const doseKey = `${schedule.id}_${todayStr}_${timeStr}`;
        const takenLog = history.find(h =>
          h.scheduleId === schedule.id &&
          h.scheduledTime === timeStr &&
          window.storageManager._localDateFromISO(h.timestamp) === todayStr &&
          h.action === 'taken'
        );
        const missedLog = history.find(h =>
          h.scheduleId === schedule.id &&
          h.scheduledTime === timeStr &&
          window.storageManager._localDateFromISO(h.timestamp) === todayStr &&
          h.action === 'missed'
        );
        const snoozed = this.snoozedDoses.find(s => s.doseKey === doseKey);

        let status = 'upcoming';
        if (takenLog) status = 'taken';
        else if (missedLog) status = 'missed';
        else if (snoozed) status = 'snoozed';
        else if (timeStr < currentTimeStr) status = 'overdue';
        else if (timeStr === currentTimeStr) status = 'due';

        // Track next upcoming/due dose for live countdown
        if (status === 'upcoming' || status === 'due' || status === 'snoozed') {
          const targetTime = snoozed ? snoozed.snoozeUntil : timeStr;
          const [hh, mm] = targetTime.split(':').map(Number);
          const targetDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hh, mm, 0);
          const ts = targetDate.getTime();
          if (ts >= now.getTime() - 60000 && (!nextUpcoming || ts < nextUpcoming.ts)) {
            nextUpcoming = { ts, schedule, timeStr: targetTime };
          }
        }

        allTodayDoses.push({
          doseKey,
          schedule,
          timeStr,
          status,
          takenLog,
          missedLog,
          snoozeUntil: snoozed ? snoozed.snoozeUntil : null
        });
      });
    });

    // Update countdown state
    this.nextDueTimestamp = nextUpcoming ? nextUpcoming.ts : null;
    this.nextDueInfo = nextUpcoming ? {
      med: nextUpcoming.schedule.medicineName,
      dosage: nextUpcoming.schedule.dosage,
      resident: nextUpcoming.schedule.residentName || 'Resident',
      timeStr: nextUpcoming.timeStr
    } : null;
    this.updateCountdownDisplay();

    // Update Home quick-stats if present
    const homeCount = document.getElementById('home-stat-doses');
    const homeAdh = document.getElementById('home-stat-adherence');
    if (homeCount) homeCount.textContent = String(allTodayDoses.length);
    if (homeAdh) homeAdh.textContent = `${adherencePct}%`;

    // Update KPI cards from unfiltered today doses
    const totalDoses = allTodayDoses.length;
    const takenDoses = allTodayDoses.filter(d => d.status === 'taken').length;
    const missedDoses = allTodayDoses.filter(d => d.status === 'missed').length;
    const overdueDoses = allTodayDoses.filter(d => d.status === 'overdue').length;
    const pendingDoses = allTodayDoses.filter(d => ['upcoming', 'due', 'snoozed', 'overdue'].includes(d.status)).length;
    const adherencePct = (takenDoses + missedDoses) > 0
      ? Math.round((takenDoses / (takenDoses + missedDoses)) * 100)
      : (totalDoses > 0 ? Math.round((takenDoses / totalDoses) * 100) : 100);

    const setEl = (id, val) => { const e = document.getElementById(id); if (e) e.textContent = String(val); };
    setEl('stat-total-today', totalDoses);
    setEl('stat-taken-today', takenDoses);
    setEl('stat-upcoming-today', pendingDoses);
    setEl('stat-overdue-today', overdueDoses + missedDoses);
    setEl('stat-adherence-pct', `${adherencePct}%`);

    const ringCircle = document.getElementById('adherence-ring-progress');
    if (ringCircle) {
      const circumference = 2 * Math.PI * 26; // r = 26
      ringCircle.style.strokeDasharray = `${circumference}`;
      ringCircle.style.strokeDashoffset = `${circumference - (adherencePct / 100) * circumference}`;
    }

    const overdueBanner = document.getElementById('overdue-alert-banner');
    if (overdueBanner) {
      if (overdueDoses > 0) {
        overdueBanner.style.display = 'flex';
        const overdueMsg = document.getElementById('overdue-banner-msg');
        if (overdueMsg) {
          overdueMsg.textContent = `${overdueDoses} ${window.i18n.t('overdueAlert', 'medicines overdue!')}`;
        }
      } else {
        overdueBanner.style.display = 'none';
      }
    }

    // Apply user filters for visible list
    const filteredDoses = allTodayDoses.filter(d => {
      if (this.activeResidentFilter !== 'all' && d.schedule.residentId !== this.activeResidentFilter) return false;
      if (this.activeStatusFilter === 'pending' && !['upcoming', 'due', 'snoozed', 'overdue'].includes(d.status)) return false;
      if (this.activeStatusFilter === 'taken' && d.status !== 'taken') return false;
      if (this.activeStatusFilter === 'missed' && d.status !== 'missed' && d.status !== 'overdue') return false;
      if (this.searchTerm) {
        const q = this.searchTerm.toLowerCase();
        const hit = d.schedule.medicineName.toLowerCase().includes(q) ||
          (d.schedule.residentName && d.schedule.residentName.toLowerCase().includes(q));
        if (!hit) return false;
      }
      return true;
    });

    filteredDoses.sort((a, b) => a.timeStr.localeCompare(b.timeStr));

    if (filteredDoses.length === 0) {
      container.innerHTML = `
        <div class="empty-state-card glass-card">
          <div class="empty-icon">💊</div>
          <h3>${esc(window.i18n.t('noDataToday', 'No medicines scheduled for today.'))}</h3>
          <p>${esc(window.i18n.t('noResidents', "Click 'Add Resident' or 'Load Sample Demo Data' to get started."))}</p>
          <div style="display:flex; gap:10px; justify-content:center; flex-wrap:wrap;">
            <button class="btn btn-primary" onclick="window.app.loadDemoData()">⚡ ${esc(window.i18n.t('demoData', 'Load Sample Demo Data'))}</button>
            <button class="btn btn-outline" onclick="window.app.openResidentModal()">+ ${esc(window.i18n.t('addResident', 'Add Resident'))}</button>
          </div>
        </div>
      `;
      return;
    }

    container.innerHTML = filteredDoses.map(dose => {
      const resident = residents.find(r => r.id === dose.schedule.residentId) || { name: dose.schedule.residentName || 'Resident', room: 'General' };
      const timePeriod = this.getTimePeriod(dose.timeStr);
      const isTaken = dose.status === 'taken';
      const isMissed = dose.status === 'missed';
      const lowStock = typeof dose.schedule.stockCount === 'number' && dose.schedule.stockCount <= (dose.schedule.lowStockThreshold || 7);

      return `
        <div class="dose-card glass-card ${esc(dose.status)} ${isTaken ? 'is-taken' : ''}">
          <div class="dose-time-badge">
            <span class="dose-clock">⏰ ${esc(dose.timeStr)}</span>
            <span class="dose-period">${timePeriod}</span>
            <span class="status-pill status-${esc(dose.status)}">${esc(this.getStatusLabel(dose.status))}</span>
          </div>

          <div class="dose-info">
            <div class="dose-resident">
              <span class="resident-avatar">👤</span>
              <span class="resident-title"><strong>${esc(resident.name)}</strong> (${esc(resident.room || 'Room')})</span>
            </div>
            <h3 class="dose-med-title">${esc(dose.schedule.medicineName)}</h3>
            <div class="dose-dosage">💊 <strong>${esc(dose.schedule.dosage)}</strong>
              ${lowStock ? `<span class="status-badge badge-warning" style="margin-left:8px;">Low stock: ${dose.schedule.stockCount}</span>` : ''}
            </div>
            <div class="dose-instruction">
              ℹ️ ${esc(this.getInstructionLabel(dose.schedule.instructions, dose.schedule.customInstructions))}
            </div>
            ${dose.snoozeUntil ? `<div class="dose-snooze-notice">⏳ ${esc(window.i18n.t('statusSnoozed'))}: ${esc(dose.snoozeUntil)}</div>` : ''}
            ${dose.takenLog ? `<div class="dose-taken-timestamp">✓ ${esc(window.i18n.t('statusTaken'))} at ${new Date(dose.takenLog.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</div>` : ''}
            ${dose.missedLog ? `<div class="dose-missed-notice">✕ ${esc(window.i18n.t('statusMissed'))}</div>` : ''}
          </div>

          <div class="dose-actions">
            ${!isTaken && !isMissed ? `
              <button class="btn btn-success btn-lg btn-take" onclick="window.app.markDoseTaken('${esc(dose.schedule.id)}', '${esc(dose.timeStr)}')">
                ✓ ${esc(window.i18n.t('taken'))}
              </button>
              <div class="dose-secondary-actions">
                <button class="btn btn-warning btn-sm btn-snooze" onclick="window.app.snoozeDose('${esc(dose.schedule.id)}', '${esc(dose.timeStr)}')">
                  ⏳ ${esc(window.i18n.t('snooze'))}
                </button>
                <button class="btn btn-danger-outline btn-sm" onclick="window.app.markDoseMissed('${esc(dose.schedule.id)}', '${esc(dose.timeStr)}')">
                  ✕ ${esc(window.i18n.t('statusMissed'))}
                </button>
              </div>
            ` : isTaken ? `
              <span class="taken-check">✓ ${esc(window.i18n.t('statusTaken'))}</span>
            ` : `
              <button class="btn btn-success btn-sm" onclick="window.app.markDoseTaken('${esc(dose.schedule.id)}', '${esc(dose.timeStr)}')">
                ✓ ${esc(window.i18n.t('taken'))}
              </button>
            `}
          </div>
        </div>
      `;
    }).join('');
  }

  startCountdownTicker() {
    if (this.countdownTimer) clearInterval(this.countdownTimer);
    this.countdownTimer = setInterval(this.updateCountdownDisplay, 1000);
  }

  updateCountdownDisplay() {
    const timerEl = document.getElementById('next-reminder-countdown');
    const detailEl = document.getElementById('next-reminder-detail');
    const homeTimerEl = document.getElementById('home-next-countdown');
    const homeDetailEl = document.getElementById('home-next-detail');

    const text = (!this.nextDueTimestamp || !this.nextDueInfo)
      ? '--:--:--'
      : (() => {
          const diffMs = Math.max(0, this.nextDueTimestamp - Date.now());
          const totalSec = Math.floor(diffMs / 1000);
          const hrs = String(Math.floor(totalSec / 3600)).padStart(2, '0');
          const mins = String(Math.floor((totalSec % 3600) / 60)).padStart(2, '0');
          const secs = String(totalSec % 60).padStart(2, '0');
          return diffMs === 0 ? 'DUE NOW' : `${hrs}:${mins}:${secs}`;
        })();

    const subText = (!this.nextDueTimestamp || !this.nextDueInfo)
      ? window.i18n.t('noUpcomingToday', 'No remaining pending doses today')
      : `${this.nextDueInfo.med} (${this.nextDueInfo.dosage}) • ${this.nextDueInfo.resident} at ${this.nextDueInfo.timeStr}`;

    if (timerEl) timerEl.textContent = text;
    if (detailEl) detailEl.textContent = subText;
    if (homeTimerEl) homeTimerEl.textContent = text;
    if (homeDetailEl) homeDetailEl.textContent = subText;
  }

  renderHomeView() {
    // Ensure countdown & today's data are computed cleanly
    this.renderDashboard();
    this.updateMobileAlarmPill();

    const podsContainer = document.getElementById('home-3d-pillbox-pods');
    if (!podsContainer) return;

    const esc = window.smartUtils.escapeHTML;
    const schedules = window.storageManager.getSchedules();
    const history = window.storageManager.getHistory();
    const now = new Date();
    const todayStr = window.smartUtils.getLocalDateStr(now);

    const pods = [
      { key: 'morning', icon: '🌅', title: window.i18n.t('morning', 'Morning'), range: '05:00 – 11:59', check: h => h >= 5 && h < 12, items: [] },
      { key: 'afternoon', icon: '☀️', title: window.i18n.t('afternoon', 'Afternoon'), range: '12:00 – 16:59', check: h => h >= 12 && h < 17, items: [] },
      { key: 'evening', icon: '🌇', title: window.i18n.t('evening', 'Evening'), range: '17:00 – 20:59', check: h => h >= 17 && h < 21, items: [] },
      { key: 'night', icon: '🌙', title: window.i18n.t('night', 'Night'), range: '21:00 – 04:59', check: h => h >= 21 || h < 5, items: [] }
    ];

    schedules.forEach(sch => {
      if (!this._isScheduleActiveOnDate(sch, now)) return;
      (sch.times || []).forEach(t => {
        const hour = parseInt(t.split(':')[0], 10);
        const pod = pods.find(p => p.check(hour));
        if (!pod) return;
        const taken = history.some(h =>
          h.scheduleId === sch.id &&
          h.scheduledTime === t &&
          window.storageManager._localDateFromISO(h.timestamp) === todayStr &&
          h.action === 'taken'
        );
        pod.items.push({ med: sch.medicineName, dosage: sch.dosage, time: t, taken });
      });
    });

    podsContainer.innerHTML = pods.map(p => {
      const doneCount = p.items.filter(i => i.taken).length;
      return `
        <div class="pillbox-pod-3d tilt-3d glass-card" onclick="window.app.switchView('dashboard')" role="button" tabindex="0">
          <div class="pod-3d-top">
            <span class="pod-icon">${p.icon}</span>
            <span class="status-badge ${p.items.length > 0 && doneCount === p.items.length ? 'badge-active' : 'badge-neutral'}">
              ${doneCount}/${p.items.length} Done
            </span>
          </div>
          <h4>${esc(p.title)}</h4>
          <small class="muted-text">${p.range}</small>
          <div class="pod-med-list">
            ${p.items.length === 0
              ? `<span class="muted-text">No doses</span>`
              : p.items.slice(0, 3).map(it => `
                  <div class="pod-med-row ${it.taken ? 'is-done' : ''}">
                    <span>${it.taken ? '✅' : '💊'} ${esc(it.med)}</span>
                    <small>${esc(it.time)}</small>
                  </div>
                `).join('')
            }
          </div>
        </div>
      `;
    }).join('');
  }

  async armMobileAlarm() {
    const audioOk = await window.alarmAudio.unlockMobileAudio(true);
    let perm = window.notifications.getPermissionStatus();
    if (perm === 'default') {
      perm = await window.notifications.requestPermission();
    }
    if (audioOk) {
      window.alarmAudio.playToneBurst();
      window.alarmAudio.triggerVibration([200, 100, 200]);
    }
    this.updateMobileAlarmPill();
    if (perm === 'granted' && audioOk) {
      window.smartUtils.showToast('Mobile alarm audio, vibration, and notifications are armed!', 'success');
    } else if (audioOk) {
      window.smartUtils.showToast('Audio armed! Allow browser notifications for lock-screen alerts.', 'warning');
    }
  }

  async toggleWakeLock() {
    if (window.alarmAudio.isWakeLockActive()) {
      await window.alarmAudio.releaseWakeLock();
      window.smartUtils.showToast('Screen Wake Lock turned off.', 'info');
    } else {
      const ok = await window.alarmAudio.requestWakeLock();
      if (ok) {
        window.smartUtils.showToast('Screen Wake Lock active — screen stays awake for reliable alarms.', 'success');
      } else {
        window.smartUtils.showToast('Screen Wake Lock is not supported or blocked in this browser.', 'warning');
      }
    }
    this.updateMobileAlarmPill();
  }

  updateMobileAlarmPill() {
    const armBtn = document.getElementById('btn-arm-mobile-alarm');
    const wakeBtn = document.getElementById('btn-wake-lock-toggle');
    if (armBtn) {
      const permOk = window.notifications && window.notifications.getPermissionStatus() === 'granted';
      const armed = window.alarmAudio && window.alarmAudio.isMobileArmed;
      armBtn.className = `btn btn-sm ${armed && permOk ? 'btn-success' : 'btn-warning'}`;
      armBtn.innerHTML = armed && permOk ? '🔔 Mobile Alarm Armed' : '🔕 Tap to Arm Mobile Alarm';
    }
    if (wakeBtn) {
      const active = window.alarmAudio && window.alarmAudio.isWakeLockActive();
      wakeBtn.className = `btn btn-sm ${active ? 'btn-primary' : 'btn-outline'}`;
      wakeBtn.textContent = active ? '☀️ Screen Awake: ON' : '🌙 Keep Screen Awake';
    }
  }

  getTimePeriod(timeStr) {
    const hour = parseInt(timeStr.split(':')[0], 10);
    if (hour >= 5 && hour < 12) return `🌅 ${window.i18n.t('morning')}`;
    if (hour >= 12 && hour < 17) return `☀️ ${window.i18n.t('afternoon')}`;
    if (hour >= 17 && hour < 21) return `🌇 ${window.i18n.t('evening')}`;
    return `🌙 ${window.i18n.t('night')}`;
  }

  getStatusLabel(status) {
    switch (status) {
      case 'taken': return window.i18n.t('statusTaken');
      case 'missed': return window.i18n.t('statusMissed');
      case 'snoozed': return window.i18n.t('statusSnoozed');
      case 'due': return window.i18n.t('statusDue');
      case 'overdue': return window.i18n.t('statusOverdue');
      default: return window.i18n.t('statusUpcoming');
    }
  }

  getInstructionLabel(key, custom) {
    if (key === 'instCustom' && custom) return custom;
    return window.i18n.t(key, custom || window.i18n.t('instructions'));
  }

  // --- RESIDENTS LIST VIEW ---
  renderResidentsList() {
    const container = document.getElementById('residents-list-container');
    if (!container) return;

    const esc = window.smartUtils.escapeHTML;
    const residents = window.storageManager.getResidents();
    const schedules = window.storageManager.getSchedules();

    if (residents.length === 0) {
      container.innerHTML = `
        <div class="empty-state-card glass-card">
          <div class="empty-icon">👥</div>
          <h3>${esc(window.i18n.t('noResidents', 'No residents added yet.'))}</h3>
          <button class="btn btn-primary" onclick="window.app.openResidentModal()">+ ${esc(window.i18n.t('addResident'))}</button>
        </div>
      `;
      return;
    }

    container.innerHTML = residents.map(res => {
      const resSchedules = schedules.filter(s => s.residentId === res.id);
      return `
        <div class="resident-card glass-card">
          <div class="resident-card-header">
            <div class="resident-meta">
              <span class="resident-badge-room">${esc(res.room || 'Bed')}</span>
              <h3 class="resident-name">${esc(res.name)}</h3>
              <span class="resident-sub">${res.age ? esc(res.age) + ' yrs' : ''} ${res.gender ? '• ' + esc(window.i18n.t(res.gender, res.gender)) : ''}</span>
            </div>
            <div class="card-menu-actions">
              <button class="btn btn-outline btn-sm" onclick="window.app.openResidentModal('${esc(res.id)}')">✏️ ${esc(window.i18n.t('edit'))}</button>
              <button class="btn btn-danger-outline btn-sm" onclick="window.app.confirmDeleteResident('${esc(res.id)}')">🗑️ ${esc(window.i18n.t('delete'))}</button>
            </div>
          </div>
          <div class="resident-card-body">
            ${res.emergency ? `<div class="res-row"><strong>📞 ${esc(window.i18n.t('emergencyContact'))}:</strong> ${esc(res.emergency)}</div>` : ''}
            ${res.notes ? `<div class="res-row"><strong>📝 ${esc(window.i18n.t('notes'))}:</strong> ${esc(res.notes)}</div>` : ''}
            <div class="res-medicines-tag">
              <strong>💊 ${esc(window.i18n.t('activeSchedules'))}: ${resSchedules.length}</strong>
              <div class="med-chips">
                ${resSchedules.map(s => `<span class="chip-item">${esc(s.medicineName)} (${esc(s.dosage)})</span>`).join('')}
              </div>
            </div>
          </div>
          <div class="resident-card-footer">
            <button class="btn btn-primary btn-sm" onclick="window.app.openScheduleModal(null, '${esc(res.id)}')">
              + ${esc(window.i18n.t('addSchedule'))}
            </button>
          </div>
        </div>
      `;
    }).join('');
  }

  // --- SCHEDULES LIST VIEW ---
  renderSchedulesList() {
    const container = document.getElementById('schedules-list-container');
    if (!container) return;

    const esc = window.smartUtils.escapeHTML;
    const schedules = window.storageManager.getSchedules();
    const residents = window.storageManager.getResidents();

    if (schedules.length === 0) {
      container.innerHTML = `
        <div class="empty-state-card glass-card">
          <div class="empty-icon">📋</div>
          <h3>${esc(window.i18n.t('noSchedules', 'No medicine schedules found.'))}</h3>
          <button class="btn btn-primary" onclick="window.app.openScheduleModal()">+ ${esc(window.i18n.t('addSchedule'))}</button>
        </div>
      `;
      return;
    }

    container.innerHTML = schedules.map(sch => {
      const resident = residents.find(r => r.id === sch.residentId) || { name: sch.residentName || 'Resident' };
      const timesFormatted = (sch.times || []).map(t => `<span class="time-pill">⏰ ${esc(t)}</span>`).join(' ');

      return `
        <div class="schedule-card glass-card">
          <div class="schedule-header">
            <div>
              <span class="resident-pill">👤 ${esc(resident.name)}</span>
              <h3 class="schedule-med-title">${esc(sch.medicineName)}</h3>
              <div class="schedule-dosage">💊 ${esc(sch.dosage)}</div>
            </div>
            <div class="card-menu-actions">
              <button class="btn btn-outline btn-sm" onclick="window.app.openScheduleModal('${esc(sch.id)}')">✏️ ${esc(window.i18n.t('edit'))}</button>
              <button class="btn btn-danger-outline btn-sm" onclick="window.app.confirmDeleteSchedule('${esc(sch.id)}')">🗑️ ${esc(window.i18n.t('delete'))}</button>
            </div>
          </div>
          <div class="schedule-body">
            <div class="sched-row">
              <strong>${esc(window.i18n.t('reminderTimes'))}:</strong>
              <div class="times-group">${timesFormatted}</div>
            </div>
            <div class="sched-row">
              <strong>${esc(window.i18n.t('instructions'))}:</strong>
              <span>${esc(this.getInstructionLabel(sch.instructions, sch.customInstructions))}</span>
            </div>
            <div class="sched-row">
              <strong>${esc(window.i18n.t('startDate'))} / ${esc(window.i18n.t('endDate'))}:</strong>
              <span>${esc(sch.startDate || 'Any')} &rarr; ${esc(sch.endDate || 'Ongoing')}</span>
            </div>
            ${typeof sch.stockCount === 'number' || sch.expiryDate ? `
              <div class="sched-row">
                <strong>Stock / Expiry:</strong>
                <span>${typeof sch.stockCount === 'number' ? `${sch.stockCount} left` : '—'} ${sch.expiryDate ? `• Exp ${esc(sch.expiryDate)}` : ''}</span>
              </div>
            ` : ''}
          </div>
        </div>
      `;
    }).join('');
  }

  // --- HISTORY & WEEKLY/MONTHLY REPORTS VIEW ---
  async renderHistoryList() {
    const container = document.getElementById('history-list-container');
    const statsContainer = document.getElementById('adherence-stats-container');
    if (!container) return;

    const esc = window.smartUtils.escapeHTML;
    if (statsContainer) {
      if (!window.smartReports) {
        statsContainer.innerHTML = `<div class="skeleton-card">Loading Weekly & Monthly Reports...</div>`;
        await window.smartUtils.loadScriptOnce('./js/reports.js');
      }
      window.smartReports.renderReportsInto('adherence-stats-container');
    }

    const history = window.storageManager.getHistory();
    const residents = window.storageManager.getResidents();

    if (history.length === 0) {
      container.innerHTML = `
        <div class="empty-state-card glass-card">
          <p>No dose history recorded yet. Alarms marked as taken, snoozed, or missed will appear here.</p>
        </div>
      `;
      return;
    }

    container.innerHTML = `
      <div class="table-responsive glass-card">
        <table class="history-table">
          <thead>
            <tr>
              <th>Timestamp</th>
              <th>Resident</th>
              <th>Medicine</th>
              <th>Time</th>
              <th>Status</th>
              <th>Notes</th>
            </tr>
          </thead>
          <tbody>
            ${history.map(item => {
              const res = residents.find(r => r.id === item.residentId) || { name: 'Resident' };
              const dateStr = new Date(item.timestamp).toLocaleString();
              return `
                <tr>
                  <td>${esc(dateStr)}</td>
                  <td><strong>${esc(res.name)}</strong></td>
                  <td>${esc(item.medicineName)}</td>
                  <td>⏰ ${esc(item.scheduledTime)}</td>
                  <td><span class="status-pill status-${esc(item.action)}">${esc(this.getStatusLabel(item.action))}</span></td>
                  <td>${esc(item.note || '-')}</td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  // --- DEVICES & HONEST SMARTWATCH CONNECTIVITY VIEW ---
  async renderDevicesView() {
    const listContainer = document.getElementById('connected-devices-list');
    const capsContainer = document.getElementById('device-capabilities-matrix');
    const esc = window.smartUtils.escapeHTML;

    if (capsContainer) {
      const caps = await window.notifications.getLiveCapabilities();
      const pill = (ok, labelOk, labelNo) =>
        `<span class="status-badge ${ok ? 'badge-active' : 'badge-neutral'}">${ok ? labelOk : labelNo}</span>`;

      capsContainer.innerHTML = `
        <div class="cap-item"><strong>Browser Notification API</strong> ${pill(caps.permission === 'granted', 'Granted (Ready)', caps.permission === 'denied' ? 'Blocked' : 'Permission Needed')}</div>
        <div class="cap-item"><strong>Offline Service Worker</strong> ${pill(caps.serviceWorkerActive, 'Active', 'Not Active')}</div>
        <div class="cap-item"><strong>Web Push Server (VAPID)</strong> ${pill(caps.pushSubscribed && caps.vapidConfigured, 'Subscribed', 'Not Configured (Local SW Alerts Used)')}</div>
        <div class="cap-item"><strong>Smartphone Vibration</strong> ${pill(caps.vibration, 'Supported', 'Unavailable on This Device')}</div>
        <div class="cap-item"><strong>Direct Watch Bluetooth</strong> <span class="status-badge badge-neutral">Companion Notification Forwarding Only</span></div>
      `;

      if (caps.isIOS && !caps.isStandalonePWA) {
        capsContainer.innerHTML += `
          <div class="ai-warning-item severity-medium" style="grid-column: 1 / -1; margin-top: 8px;">
            <strong>iPhone / Apple Watch Requirement:</strong> On iOS 16.4+, Web Push notifications require tapping <em>Share → Add to Home Screen</em> first and opening the installed SmartMed app.
          </div>
        `;
      }
    }

    if (!listContainer) return;
    const devices = window.notifications.getConnectedDevices();
    const permGranted = window.notifications.getPermissionStatus() === 'granted';

    listContainer.innerHTML = devices.map(dev => {
      const isCompanionWatch = dev.connectionMode === 'companion_forwarding' || dev.type === 'smartwatch';
      const statusHtml = isCompanionWatch
        ? `<span class="status-badge badge-warning">Companion Forwarding Profile (Verify phone Bluetooth & companion app)</span>`
        : permGranted
          ? `<span class="status-badge badge-active">Verified Connected (Notifications Active)</span>`
          : `<span class="status-badge badge-danger">Notification Permission Required</span>`;

      return `
        <div class="device-card glass-card">
          <div class="device-icon">${dev.type === 'smartwatch' ? '⌚' : '📱'}</div>
          <div class="device-details">
            <h4>${esc(dev.name)}</h4>
            <span class="device-sub">${esc(dev.platform)} • Added on ${esc(dev.addedAt)}</span>
            ${statusHtml}
          </div>
          <div class="device-action">
            <button class="btn btn-outline btn-sm" onclick="window.notifications.sendTestNotification()">🔔 Test Alert</button>
            ${devices.length > 1 ? `
              <button class="btn btn-danger-outline btn-sm" onclick="window.app.disconnectDevice('${esc(dev.id)}')">
                ${esc(window.i18n.t('disconnect'))}
              </button>
            ` : ''}
          </div>
        </div>
      `;
    }).join('');
  }

  addCompanionDevice(e) {
    e.preventDefault();
    const nameInput = document.getElementById('new-device-name');
    const typeSelect = document.getElementById('new-device-category');
    if (!nameInput || !typeSelect) return;
    const cat = typeSelect.value;
    const type = (cat === 'smartphone') ? 'smartphone' : 'smartwatch';
    const created = window.notifications.addDevice(nameInput.value, type, cat);
    if (created) {
      nameInput.value = '';
      window.smartUtils.showToast(`Registered "${created.name}". Enable notification forwarding in your companion app.`, 'success');
      this.renderDevicesView();
    }
  }

  disconnectDevice(id) {
    if (confirm(window.i18n.t('confirmDelete', 'Are you sure you want to disconnect this device?'))) {
      window.notifications.removeDevice(id);
      this.renderDevicesView();
    }
  }

  // --- SETTINGS & PROFILE VIEW ---
  renderSettingsView() {
    const soundSelect = document.getElementById('setting-sound-type');
    const volumeSlider = document.getElementById('setting-volume');
    const snoozeSelect = document.getElementById('setting-snooze-duration');
    const fontSelect = document.getElementById('setting-font-size');
    const themeSelect = document.getElementById('setting-theme-mode');
    const userNameInput = document.getElementById('setting-user-name');
    const voiceEnabledChk = document.getElementById('setting-voice-enabled');
    const voiceVolSlider = document.getElementById('setting-voice-volume');
    const voiceRateSelect = document.getElementById('setting-voice-rate');

    if (soundSelect) soundSelect.value = window.alarmAudio.currentSound;
    if (volumeSlider) volumeSlider.value = window.alarmAudio.volume;
    if (snoozeSelect) snoozeSelect.value = localStorage.getItem('smartmed_snooze_mins') || '10';
    if (fontSelect) fontSelect.value = localStorage.getItem('smartmed_fontsize') || 'normal';
    if (themeSelect) themeSelect.value = localStorage.getItem('smartmed_theme') || 'light';

    if (window.voiceReminder) {
      if (userNameInput) userNameInput.value = window.voiceReminder.getUserName();
      if (voiceEnabledChk) voiceEnabledChk.checked = window.voiceReminder.isVoiceEnabled;
      if (voiceVolSlider) voiceVolSlider.value = window.voiceReminder.voiceVolume;
      if (voiceRateSelect) voiceRateSelect.value = String(window.voiceReminder.voiceRate);
    }

    this.updateVoiceStatusBadge();

    // Account profile box
    const user = window.authManager.getUser();
    const profSummary = document.getElementById('account-profile-summary');
    const importLegacyBtn = document.getElementById('btn-import-legacy-data');
    if (profSummary) {
      const esc = window.smartUtils.escapeHTML;
      if (user && user.mode !== 'guest') {
        profSummary.innerHTML = `
          <div><strong>${esc(user.displayName)}</strong> (${esc(user.email)})</div>
          <span class="status-badge badge-active">${user.mode === 'firebase' ? '☁️ Firebase Cloud Account' : '🔒 Local Encrypted Vault'}</span>
        `;
      } else {
        profSummary.innerHTML = `
          <div><strong>Guest / Demo Session</strong></div>
          <span class="status-badge badge-neutral">Data stored locally in this browser</span>
        `;
      }
    }
    if (importLegacyBtn) {
      importLegacyBtn.style.display = window.storageManager.hasLegacyData() ? 'inline-flex' : 'none';
    }

    const fbBadge = document.getElementById('firebase-status-badge');
    if (fbBadge) {
      if (window.firebaseService && window.firebaseService.isConfigured()) {
        fbBadge.className = 'status-badge badge-active';
        fbBadge.textContent = window.i18n.t('firebaseStatusConnected', 'Firebase Cloud Sync Configured');
      } else {
        fbBadge.className = 'status-badge badge-neutral';
        fbBadge.textContent = window.i18n.t('firebaseStatusLocal', 'Operating in Local Offline Mode');
      }
    }
  }

  updateVoiceStatusBadge() {
    const badge = document.getElementById('voice-detected-badge');
    const countEl = document.getElementById('voice-installed-count');
    const fallbackAlert = document.getElementById('voice-fallback-alert');
    if (!badge || !window.voiceReminder) return;

    const lang = window.i18n ? window.i18n.getLanguage() : 'en';
    const allVoices = window.voiceReminder.getAvailableVoices();
    const match = window.voiceReminder.findBestVoiceForLanguage(lang);

    if (countEl) countEl.textContent = `${allVoices.length} device voice(s) detected`;

    if (match.voice) {
      badge.className = 'status-badge badge-active';
      badge.textContent = `Ready: ${match.voice.name} (${match.voice.lang})`;
      if (fallbackAlert) fallbackAlert.style.display = 'none';
    } else {
      badge.className = 'status-badge badge-warning';
      badge.textContent = `No native TTS voice for "${lang}"`;
      if (fallbackAlert) fallbackAlert.style.display = 'block';
    }
  }

  testVoiceReminder() {
    const feedback = document.getElementById('voice-test-feedback');
    const lang = window.i18n.getLanguage();
    const res = window.voiceReminder.testVoice(lang);
    if (feedback) {
      feedback.textContent = res.spoken
        ? `🔊 Speaking (${res.voice}): "${res.text}"`
        : `ℹ️ ${res.fallbackNotice || res.text}`;
    }
  }

  // --- LIVE ALARM CLOCK ENGINE ---
  startScheduler() {
    if (this.schedulerTimer) clearInterval(this.schedulerTimer);
    this.schedulerTimer = setInterval(this.tickScheduler, 8000);
    this.tickScheduler();
  }

  tickScheduler() {
    const now = new Date();
    const nowTotalMins = now.getHours() * 60 + now.getMinutes();
    const currentH = String(now.getHours()).padStart(2, '0');
    const currentM = String(now.getMinutes()).padStart(2, '0');
    const currentTimeStr = `${currentH}:${currentM}`;
    const todayStr = window.smartUtils.getLocalDateStr(now);

    // 1. Check snoozed doses (uses timestamp if present so midnight wrap is safe)
    const dueSnoozeIdx = this.snoozedDoses.findIndex(s =>
      s.snoozeAtTs ? s.snoozeAtTs <= Date.now() : s.snoozeUntil <= currentTimeStr
    );
    if (dueSnoozeIdx >= 0) {
      const snoozedItem = this.snoozedDoses.splice(dueSnoozeIdx, 1)[0];
      const schedule = window.storageManager.getScheduleById(snoozedItem.scheduleId);
      if (schedule) {
        this.triggerAlarm(schedule, snoozedItem.scheduledTime, true);
        return;
      }
    }

    // 2. Check scheduled doses with a 30-minute mobile background catch-up window
    const schedules = window.storageManager.getSchedules();
    const history = window.storageManager.getHistory();

    for (const schedule of schedules) {
      if (!this._isScheduleActiveOnDate(schedule, now)) continue;

      for (const timeStr of (schedule.times || [])) {
        const [sh, sm] = timeStr.split(':').map(Number);
        const schedTotalMins = sh * 60 + sm;
        const diffMins = nowTotalMins - schedTotalMins;

        // Fire at exact minute OR catch up if mobile browser throttled JS timer up to 30 mins
        if (diffMins >= 0 && diffMins <= 30) {
          const uniqueKey = `${schedule.id}_${todayStr}_${timeStr}`;
          const alreadyHandled = history.some(h =>
            h.scheduleId === schedule.id &&
            h.scheduledTime === timeStr &&
            window.storageManager._localDateFromISO(h.timestamp) === todayStr &&
            (h.action === 'taken' || h.action === 'missed')
          );

          if (!alreadyHandled && !window.storageManager.isAlarmFired(uniqueKey)) {
            window.storageManager.markAlarmFired(uniqueKey);
            this.triggerAlarm(schedule, timeStr, false);
            return;
          }
        }
      }
    }

    if (this.currentView === 'dashboard') {
      this.renderDashboard();
    } else if (this.currentView === 'home') {
      this.renderHomeView();
    }
  }

  triggerAlarm(schedule, timeStr) {
    const resident = window.storageManager.getResidentById(schedule.residentId) || { name: schedule.residentName || 'Resident', room: 'General' };
    this.activeAlarm = { schedule, timeStr, resident };

    window.alarmAudio.startAlarmLoop();

    const notificationTitle = `🚨 ${window.i18n.t('alarmRingingTitle')}: ${resident.name}`;
    const notificationBody = `${schedule.medicineName} (${schedule.dosage}) - ${this.getInstructionLabel(schedule.instructions, schedule.customInstructions)}`;

    window.notifications.sendMedicineNotification({
      title: notificationTitle,
      body: notificationBody,
      tag: `alarm-${schedule.id}-${timeStr}`,
      data: { scheduleId: schedule.id, timeStr }
    });

    const modal = document.getElementById('alarm-modal');
    if (modal) {
      document.getElementById('alarm-resident-name').textContent = resident.name;
      document.getElementById('alarm-resident-room').textContent = resident.room || 'Bed';
      document.getElementById('alarm-medicine-name').textContent = schedule.medicineName;
      document.getElementById('alarm-dosage').textContent = schedule.dosage;
      document.getElementById('alarm-instructions').textContent = this.getInstructionLabel(schedule.instructions, schedule.customInstructions);
      document.getElementById('alarm-scheduled-time').textContent = timeStr;
      modal.classList.add('modal-active');
    }

    // Speak voice reminder in selected language
    this.replayAlarmVoice();
  }

  replayAlarmVoice() {
    if (!this.activeAlarm || !window.voiceReminder) return;
    const { schedule, resident } = this.activeAlarm;
    const spokenBox = document.getElementById('alarm-voice-spoken-text');
    const fallbackEl = document.getElementById('alarm-voice-fallback-notice');

    const res = window.voiceReminder.speakReminder({
      personName: resident.name,
      medicineName: schedule.medicineName,
      dosage: schedule.dosage,
      langCode: window.i18n.getLanguage()
    });

    if (spokenBox) spokenBox.textContent = res.text || '';
    if (fallbackEl) {
      if (!res.spoken && res.fallbackNotice) {
        fallbackEl.style.display = 'block';
        fallbackEl.textContent = res.fallbackNotice;
      } else {
        fallbackEl.style.display = 'none';
      }
    }
  }

  alarmActionTaken() {
    if (!this.activeAlarm) return;
    const { schedule, timeStr, resident } = this.activeAlarm;
    window.alarmAudio.stopAlarmLoop();
    if (window.voiceReminder) window.voiceReminder.stopSpeaking();

    window.storageManager.recordDoseAction({
      scheduleId: schedule.id,
      residentId: resident.id || schedule.residentId,
      medicineName: schedule.medicineName,
      scheduledTime: timeStr,
      action: 'taken',
      note: 'Marked taken on alarm modal'
    });

    this.closeAlarmModal();
    this.renderDashboard();
    window.smartUtils.showToast(`Marked ${schedule.medicineName} as Taken.`, 'success');
  }

  alarmActionRemind5Mins() {
    this._snoozeActiveAlarm(5);
  }

  alarmActionSnooze() {
    const mins = parseInt(localStorage.getItem('smartmed_snooze_mins') || '10', 10);
    this._snoozeActiveAlarm(mins);
  }

  _snoozeActiveAlarm(snoozeMins) {
    if (!this.activeAlarm) return;
    const { schedule, timeStr, resident } = this.activeAlarm;
    window.alarmAudio.stopAlarmLoop();
    if (window.voiceReminder) window.voiceReminder.stopSpeaking();

    const now = new Date();
    const snoozeAtTs = now.getTime() + snoozeMins * 60000;
    now.setMinutes(now.getMinutes() + snoozeMins);
    const snoozeUntil = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const doseKey = `${schedule.id}_${window.smartUtils.getLocalDateStr()}_${timeStr}`;

    this.snoozedDoses.push({ doseKey, scheduleId: schedule.id, scheduledTime: timeStr, snoozeUntil, snoozeAtTs });

    window.storageManager.recordDoseAction({
      scheduleId: schedule.id,
      residentId: resident.id || schedule.residentId,
      medicineName: schedule.medicineName,
      scheduledTime: timeStr,
      action: 'snoozed',
      note: `Snoozed for ${snoozeMins} mins until ${snoozeUntil}`
    });

    this.closeAlarmModal();
    this.renderDashboard();
    window.smartUtils.showToast(`Snoozed until ${snoozeUntil}.`, 'info');
  }

  alarmActionDismiss() {
    if (!this.activeAlarm) return;
    const { schedule, timeStr, resident } = this.activeAlarm;
    window.alarmAudio.stopAlarmLoop();
    if (window.voiceReminder) window.voiceReminder.stopSpeaking();

    window.storageManager.recordDoseAction({
      scheduleId: schedule.id,
      residentId: resident.id || schedule.residentId,
      medicineName: schedule.medicineName,
      scheduledTime: timeStr,
      action: 'dismissed',
      note: 'Dismissed by caregiver'
    });

    this.closeAlarmModal();
    this.renderDashboard();
  }

  closeAlarmModal() {
    const modal = document.getElementById('alarm-modal');
    if (modal) modal.classList.remove('modal-active');
    this.activeAlarm = null;
  }

  // --- DIRECT DASHBOARD ACTIONS ---
  markDoseTaken(scheduleId, timeStr) {
    const schedule = window.storageManager.getScheduleById(scheduleId);
    if (!schedule) return;

    window.storageManager.recordDoseAction({
      scheduleId: schedule.id,
      residentId: schedule.residentId,
      medicineName: schedule.medicineName,
      scheduledTime: timeStr,
      action: 'taken',
      note: 'Administered from dashboard'
    });
    this.renderDashboard();
    window.smartUtils.showToast(`${schedule.medicineName} marked Taken.`, 'success');
  }

  markDoseMissed(scheduleId, timeStr) {
    const schedule = window.storageManager.getScheduleById(scheduleId);
    if (!schedule) return;

    window.storageManager.recordDoseAction({
      scheduleId: schedule.id,
      residentId: schedule.residentId,
      medicineName: schedule.medicineName,
      scheduledTime: timeStr,
      action: 'missed',
      note: 'Marked missed from dashboard'
    });
    this.renderDashboard();
    window.smartUtils.showToast(`${schedule.medicineName} marked Missed.`, 'warning');
  }

  snoozeDose(scheduleId, timeStr) {
    const schedule = window.storageManager.getScheduleById(scheduleId);
    if (!schedule) return;

    const snoozeMins = parseInt(localStorage.getItem('smartmed_snooze_mins') || '10', 10);
    const now = new Date();
    const snoozeAtTs = now.getTime() + snoozeMins * 60000;
    now.setMinutes(now.getMinutes() + snoozeMins);
    const snoozeUntil = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const doseKey = `${schedule.id}_${window.smartUtils.getLocalDateStr()}_${timeStr}`;

    this.snoozedDoses.push({ doseKey, scheduleId: schedule.id, scheduledTime: timeStr, snoozeUntil, snoozeAtTs });
    this.renderDashboard();
    window.smartUtils.showToast(`Snoozed until ${snoozeUntil}.`, 'info');
  }

  // --- RESIDENTS CRUD ---
  openResidentModal(residentId = null) {
    const modal = document.getElementById('resident-modal');
    const form = document.getElementById('resident-form');
    if (!modal || !form) return;

    form.reset();
    if (residentId) {
      const res = window.storageManager.getResidentById(residentId);
      if (res) {
        document.getElementById('resident-modal-title').textContent = window.i18n.t('editResident');
        document.getElementById('input-resident-id').value = res.id;
        document.getElementById('input-resident-name').value = res.name || '';
        document.getElementById('input-resident-room').value = res.room || '';
        document.getElementById('input-resident-age').value = res.age || '';
        document.getElementById('input-resident-gender').value = res.gender || 'male';
        document.getElementById('input-resident-emergency').value = res.emergency || '';
        document.getElementById('input-resident-notes').value = res.notes || '';
      }
    } else {
      document.getElementById('resident-modal-title').textContent = window.i18n.t('addResident');
      document.getElementById('input-resident-id').value = '';
    }
    modal.classList.add('modal-active');
  }

  saveResidentForm(e) {
    e.preventDefault();
    const id = document.getElementById('input-resident-id').value;
    const name = window.smartUtils.sanitizeText(document.getElementById('input-resident-name').value, 80);
    const room = window.smartUtils.sanitizeText(document.getElementById('input-resident-room').value, 40);
    const ageVal = document.getElementById('input-resident-age').value;
    const gender = document.getElementById('input-resident-gender').value;
    const emergency = window.smartUtils.sanitizeText(document.getElementById('input-resident-emergency').value, 80);
    const notes = window.smartUtils.sanitizeText(document.getElementById('input-resident-notes').value, 300);

    if (!name) {
      window.smartUtils.showToast('Please enter a valid resident name.', 'error');
      return;
    }

    window.storageManager.saveResident({
      id: id || undefined,
      name,
      room,
      age: ageVal ? Math.max(1, Math.min(130, parseInt(ageVal, 10))) : null,
      gender,
      emergency,
      notes
    });

    this.closeModal('resident-modal');
    this.updateResidentFilters();
    this.renderCurrentView();
    window.smartUtils.showToast(`Saved resident "${name}".`, 'success');
  }

  confirmDeleteResident(residentId) {
    const res = window.storageManager.getResidentById(residentId);
    if (!res) return;
    if (confirm(`${window.i18n.t('confirmDelete')} (${res.name})`)) {
      window.storageManager.deleteResident(residentId);
      this.updateResidentFilters();
      this.renderCurrentView();
      window.smartUtils.showToast(`Deleted ${res.name}.`, 'info');
    }
  }

  // --- SCHEDULES CRUD ---
  openScheduleModal(scheduleId = null, preselectedResidentId = null, presetData = null) {
    const modal = document.getElementById('schedule-modal');
    const form = document.getElementById('schedule-form');
    if (!modal || !form) return;

    form.reset();
    const resSelect = document.getElementById('input-sched-resident');
    const residents = window.storageManager.getResidents();
    if (residents.length === 0) {
      window.smartUtils.showToast('Please add a resident first before creating a medicine schedule.', 'warning');
      this.openResidentModal();
      return;
    }

    resSelect.innerHTML = residents.map(r => `
      <option value="${window.smartUtils.escapeHTML(r.id)}">${window.smartUtils.escapeHTML(r.name)} (${window.smartUtils.escapeHTML(r.room || 'Bed')})</option>
    `).join('');

    const timesContainer = document.getElementById('sched-times-list');
    timesContainer.innerHTML = '';

    const stockInput = document.getElementById('input-sched-stock');
    const expInput = document.getElementById('input-sched-expiry');

    if (scheduleId) {
      const sch = window.storageManager.getScheduleById(scheduleId);
      if (sch) {
        document.getElementById('schedule-modal-title').textContent = window.i18n.t('editSchedule');
        document.getElementById('input-sched-id').value = sch.id;
        resSelect.value = sch.residentId;
        document.getElementById('input-sched-medicine').value = sch.medicineName;
        document.getElementById('input-sched-dosage').value = sch.dosage;
        document.getElementById('input-sched-instructions').value = sch.instructions || 'instAfterFood';
        document.getElementById('input-sched-custom-inst').value = sch.customInstructions || '';
        document.getElementById('input-sched-start-date').value = sch.startDate || '';
        document.getElementById('input-sched-end-date').value = sch.endDate || '';
        if (stockInput) stockInput.value = typeof sch.stockCount === 'number' ? sch.stockCount : '';
        if (expInput) expInput.value = sch.expiryDate || '';

        (sch.times || ['08:00']).forEach(t => this.addTimeInputRow(t));
        const days = sch.days || ['all'];
        document.querySelectorAll('input[name="sched_days"]').forEach(cb => {
          cb.checked = days.includes(cb.value);
        });
      }
    } else {
      document.getElementById('schedule-modal-title').textContent = window.i18n.t('addSchedule');
      document.getElementById('input-sched-id').value = '';
      if (preselectedResidentId) resSelect.value = preselectedResidentId;
      document.getElementById('input-sched-start-date').value = window.smartUtils.getLocalDateStr();
      if (presetData && Array.isArray(presetData.times)) {
        presetData.times.forEach(t => this.addTimeInputRow(t));
        if (presetData.instructions) {
          document.getElementById('input-sched-instructions').value = presetData.instructions;
        }
      } else {
        this.addTimeInputRow('08:00');
      }
      document.querySelectorAll('input[name="sched_days"]').forEach(cb => {
        cb.checked = cb.value === 'all';
      });
    }

    modal.classList.add('modal-active');
  }

  addTimeInputRow(defaultVal = '08:00') {
    const container = document.getElementById('sched-times-list');
    if (!container) return;
    const row = document.createElement('div');
    row.className = 'time-input-row';
    row.innerHTML = `
      <input type="time" class="form-control time-input-field" value="${window.smartUtils.escapeHTML(defaultVal)}" required />
      <button type="button" class="btn btn-danger-outline btn-sm" onclick="this.parentElement.remove()">✕</button>
    `;
    container.appendChild(row);
  }

  saveScheduleForm(e) {
    e.preventDefault();
    const id = document.getElementById('input-sched-id').value;
    const residentId = document.getElementById('input-sched-resident').value;
    const resident = window.storageManager.getResidentById(residentId);
    const medicineName = window.smartUtils.sanitizeText(document.getElementById('input-sched-medicine').value, 100);
    const dosage = window.smartUtils.sanitizeText(document.getElementById('input-sched-dosage').value, 60);
    const instructions = document.getElementById('input-sched-instructions').value;
    const customInstructions = window.smartUtils.sanitizeText(document.getElementById('input-sched-custom-inst').value, 180);
    const startDate = document.getElementById('input-sched-start-date').value;
    const endDate = document.getElementById('input-sched-end-date').value;
    const stockVal = document.getElementById('input-sched-stock')?.value;
    const expiryDate = document.getElementById('input-sched-expiry')?.value || '';

    if (!medicineName || !dosage) {
      window.smartUtils.showToast('Medicine name and dosage are required.', 'error');
      return;
    }

    const times = [];
    document.querySelectorAll('.time-input-field').forEach(input => {
      if (input.value && !times.includes(input.value)) times.push(input.value);
    });
    if (times.length === 0) {
      window.smartUtils.showToast('Please add at least one reminder time.', 'error');
      return;
    }

    const checkedDays = [];
    document.querySelectorAll('input[name="sched_days"]:checked').forEach(cb => checkedDays.push(cb.value));

    const payload = {
      id: id || undefined,
      residentId,
      residentName: resident ? resident.name : '',
      medicineName,
      dosage,
      instructions,
      customInstructions,
      startDate,
      endDate,
      times: times.sort(),
      days: checkedDays.length > 0 ? checkedDays : ['all'],
      expiryDate
    };

    if (stockVal !== undefined && stockVal !== '') {
      payload.stockCount = Math.max(0, parseInt(stockVal, 10));
      payload.lowStockThreshold = 7;
    }

    window.storageManager.saveSchedule(payload);
    this.closeModal('schedule-modal');
    this.renderCurrentView();
    window.smartUtils.showToast(`Saved schedule for ${medicineName}.`, 'success');
  }

  confirmDeleteSchedule(scheduleId) {
    const sch = window.storageManager.getScheduleById(scheduleId);
    if (!sch) return;
    if (confirm(`${window.i18n.t('confirmDelete')} (${sch.medicineName})`)) {
      window.storageManager.deleteSchedule(scheduleId);
      this.renderCurrentView();
      window.smartUtils.showToast(`Deleted schedule ${sch.medicineName}.`, 'info');
    }
  }

  // --- MODALS ---
  openModal(modalId) {
    const modal = document.getElementById(modalId);
    if (!modal) return;
    if (modalId === 'firebase-modal') {
      const facInput = document.getElementById('fb-facility-id');
      const jsonInput = document.getElementById('fb-json-config');
      if (facInput && window.firebaseService) facInput.value = window.firebaseService.getFacilityId();
      if (jsonInput && window.firebaseService) {
        const cfg = window.firebaseService.getConfig();
        jsonInput.value = cfg ? JSON.stringify(cfg, null, 2) : '';
      }
    } else if (modalId === 'announcements-modal') {
      const body = document.getElementById('announcements-modal-list');
      if (body) {
        const esc = window.smartUtils.escapeHTML;
        body.innerHTML = this.announcements.length === 0
          ? '<p class="muted-text">No active system announcements.</p>'
          : this.announcements.map(a => `
              <div class="ai-insight-item type-${esc(a.severity || 'info')}">
                <strong>${esc(a.title)}</strong>
                <p>${esc(a.message)}</p>
                <small>${new Date(a.createdAt).toLocaleString()}</small>
              </div>
            `).join('');
      }
    }
    modal.classList.add('modal-active');
  }

  closeModal(modalId) {
    const modal = document.getElementById(modalId);
    if (modal) modal.classList.remove('modal-active');
  }

  // --- FILTERS & SEARCH ---
  updateResidentFilters() {
    const select = document.getElementById('filter-resident-select');
    if (!select) return;
    const residents = window.storageManager.getResidents();
    const currentVal = this.activeResidentFilter;
    select.innerHTML = `
      <option value="all">${window.smartUtils.escapeHTML(window.i18n.t('filterAll', 'All Residents'))}</option>
      ${residents.map(r => `<option value="${window.smartUtils.escapeHTML(r.id)}">${window.smartUtils.escapeHTML(r.name)}</option>`).join('')}
    `;
    select.value = residents.some(r => r.id === currentVal) ? currentVal : 'all';
    this.activeResidentFilter = select.value;
  }

  setStatusFilter(status) {
    this.activeStatusFilter = status;
    document.querySelectorAll('.status-filter-chip').forEach(btn => {
      btn.classList.toggle('active', btn.getAttribute('data-status') === status);
    });
    this.renderDashboard();
  }

  // --- THEME, ACCESSIBILITY & DEMO DATA ---
  setTheme(theme, persist = true) {
    const next = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', next);
    if (persist) localStorage.setItem('smartmed_theme', next);
    const toggleBtn = document.getElementById('btn-theme-toggle');
    if (toggleBtn) {
      toggleBtn.textContent = next === 'dark' ? '☀️' : '🌙';
      toggleBtn.title = next === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode';
    }
  }

  toggleTheme() {
    const current = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
    this.setTheme(current === 'dark' ? 'light' : 'dark');
  }

  setFontSize(size) {
    document.body.classList.remove('font-size-large', 'font-size-xlarge');
    if (size === 'large') document.body.classList.add('font-size-large');
    else if (size === 'xlarge') document.body.classList.add('font-size-xlarge');
    localStorage.setItem('smartmed_fontsize', size);
  }

  setElderlyMode(enabled, persist = true, speak = false) {
    const on = !!enabled;
    document.body.classList.toggle('elderly-mode', on);
    document.body.classList.toggle('senior-high-contrast', on);
    localStorage.setItem('smartmed_senior_mode', on ? 'true' : 'false');

    const btn = document.getElementById('btn-senior-mode-app');
    if (btn) {
      btn.setAttribute('aria-pressed', String(on));
      btn.classList.toggle('btn-success', on);
      btn.classList.toggle('btn-outline', !on);
      btn.innerHTML = on ? '👴 <span>Senior Mode: ON</span>' : '👴 <span>Senior Mode</span>';
    }

    if (persist) {
      window.storageManager.saveCareSettings({ elderlyMode: on });
    }
    if (speak && on && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
        const utt = new SpeechSynthesisUtterance('Senior Mode is now on. Buttons and medicine names are larger and voice assistance is ready.');
        utt.rate = 0.88;
        window.speechSynthesis.speak(utt);
      } catch (e) {}
    }
  }

  toggleSeniorMode() {
    const currentlyOn = document.body.classList.contains('elderly-mode');
    this.setElderlyMode(!currentlyOn, true, true);
    window.smartUtils.showToast(!currentlyOn ? 'Senior Mode enabled: larger text, high contrast & simple navigation.' : 'Standard view restored.', 'info');
  }

  loadDemoData() {
    window.storageManager.loadSampleDemoData();
    this.updateResidentFilters();
    this.renderCurrentView();
    window.smartUtils.showToast(window.i18n.t('demoDataSuccess', 'Sample residents and schedules loaded!'), 'success');
  }

  // --- AUTH MODAL HANDLERS ---
  openAuthModal(tab = 'login') {
    this.switchAuthTab(tab);
    this.openModal('auth-modal');
  }

  switchAuthTab(tab) {
    document.querySelectorAll('.auth-tab-btn').forEach(b => b.classList.toggle('active', b.dataset.authTab === tab));
    document.querySelectorAll('.auth-pane').forEach(p => {
      p.style.display = p.id === `auth-pane-${tab}` ? 'block' : 'none';
    });
    const errEl = document.getElementById('auth-modal-error');
    if (errEl) errEl.style.display = 'none';
  }

  _showAuthError(msg) {
    const errEl = document.getElementById('auth-modal-error');
    if (errEl) {
      errEl.textContent = msg;
      errEl.style.display = 'block';
    }
  }

  // --- EVENT BINDINGS ---
  bindEvents() {
    document.querySelectorAll('.nav-link[data-view]').forEach(link => {
      link.addEventListener('click', (e) => {
        e.preventDefault();
        this.switchView(link.getAttribute('data-view'));
      });
    });

    document.querySelectorAll('.language-select').forEach(sel => {
      sel.addEventListener('change', (e) => {
        window.i18n.setLanguage(e.target.value);
        this.updateResidentFilters();
        this.updateVoiceStatusBadge();
        this.renderCurrentView();
      });
    });

    window.addEventListener('smartmed:voicesLoaded', () => this.updateVoiceStatusBadge());

    const filterSelect = document.getElementById('filter-resident-select');
    if (filterSelect) filterSelect.addEventListener('change', (e) => {
      this.activeResidentFilter = e.target.value;
      this.renderDashboard();
    });

    const searchInput = document.getElementById('search-medicine-input');
    if (searchInput) searchInput.addEventListener('input', (e) => {
      this.searchTerm = e.target.value;
      this.renderDashboard();
    });

    document.querySelectorAll('.status-filter-chip').forEach(btn => {
      btn.addEventListener('click', () => this.setStatusFilter(btn.getAttribute('data-status')));
    });

    const resForm = document.getElementById('resident-form');
    if (resForm) resForm.addEventListener('submit', (e) => this.saveResidentForm(e));

    const schedForm = document.getElementById('schedule-form');
    if (schedForm) schedForm.addEventListener('submit', (e) => this.saveScheduleForm(e));

    const devForm = document.getElementById('add-device-form');
    if (devForm) devForm.addEventListener('submit', (e) => this.addCompanionDevice(e));

    // Voice & Audio settings bindings
    const userNameInput = document.getElementById('setting-user-name');
    if (userNameInput) userNameInput.addEventListener('input', (e) => window.voiceReminder.setUserName(e.target.value));

    const voiceChk = document.getElementById('setting-voice-enabled');
    if (voiceChk) voiceChk.addEventListener('change', (e) => window.voiceReminder.setVoiceEnabled(e.target.checked));

    const voiceVol = document.getElementById('setting-voice-volume');
    if (voiceVol) voiceVol.addEventListener('input', (e) => window.voiceReminder.setVoiceVolume(e.target.value));

    const voiceRate = document.getElementById('setting-voice-rate');
    if (voiceRate) voiceRate.addEventListener('change', (e) => window.voiceReminder.setVoiceRate(e.target.value));

    const testAudioBtn = document.getElementById('btn-test-sound');
    if (testAudioBtn) testAudioBtn.addEventListener('click', () => window.alarmAudio.playToneBurst());

    const soundSelect = document.getElementById('setting-sound-type');
    if (soundSelect) soundSelect.addEventListener('change', (e) => {
      window.alarmAudio.setSound(e.target.value);
      window.alarmAudio.playToneBurst();
    });

    const volSlider = document.getElementById('setting-volume');
    if (volSlider) volSlider.addEventListener('input', (e) => window.alarmAudio.setVolume(parseFloat(e.target.value)));

    const snoozeSelect = document.getElementById('setting-snooze-duration');
    if (snoozeSelect) snoozeSelect.addEventListener('change', (e) => localStorage.setItem('smartmed_snooze_mins', e.target.value));

    const fontSelect = document.getElementById('setting-font-size');
    if (fontSelect) fontSelect.addEventListener('change', (e) => this.setFontSize(e.target.value));

    const themeSelect = document.getElementById('setting-theme-mode');
    if (themeSelect) themeSelect.addEventListener('change', (e) => this.setTheme(e.target.value));

    // Auth forms
    const loginForm = document.getElementById('auth-login-form');
    if (loginForm) {
      loginForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          await window.authManager.login({
            email: document.getElementById('login-email').value,
            password: document.getElementById('login-password').value,
            remember: document.getElementById('login-remember').checked
          });
          this.closeModal('auth-modal');
          window.smartUtils.showToast('Signed in successfully!', 'success');
        } catch (err) {
          this._showAuthError(err.message);
        }
      });
    }

    const regForm = document.getElementById('auth-register-form');
    if (regForm) {
      regForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          await window.authManager.register({
            name: document.getElementById('reg-name').value,
            email: document.getElementById('reg-email').value,
            password: document.getElementById('reg-password').value,
            remember: document.getElementById('reg-remember').checked
          });
          this.closeModal('auth-modal');
          window.smartUtils.showToast('Account created! Your private dashboard is ready.', 'success');
        } catch (err) {
          this._showAuthError(err.message);
        }
      });
    }

    const resetForm = document.getElementById('auth-reset-form');
    if (resetForm) {
      resetForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          await window.authManager.sendPasswordReset(document.getElementById('reset-email').value);
          window.smartUtils.showToast('Password reset email sent! Check your inbox.', 'success');
          this.switchAuthTab('login');
        } catch (err) {
          this._showAuthError(err.message);
        }
      });
    }

    // Profile & Account Settings forms
    const profileForm = document.getElementById('profile-update-form');
    if (profileForm) {
      profileForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          const name = document.getElementById('profile-display-name').value;
          await window.authManager.updateProfile({ displayName: name });
          window.smartUtils.showToast('Profile updated.', 'success');
          this.renderSettingsView();
        } catch (err) {
          window.smartUtils.showToast(err.message, 'error');
        }
      });
    }

    const pwForm = document.getElementById('profile-password-form');
    if (pwForm) {
      pwForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          await window.authManager.changePassword({
            currentPassword: document.getElementById('pw-current').value,
            newPassword: document.getElementById('pw-new').value
          });
          pwForm.reset();
          window.smartUtils.showToast('Password changed securely.', 'success');
        } catch (err) {
          window.smartUtils.showToast(err.message, 'error');
        }
      });
    }

    const issueForm = document.getElementById('report-issue-form');
    if (issueForm) {
      issueForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const subject = window.smartUtils.sanitizeText(document.getElementById('issue-subject').value, 100);
        const category = document.getElementById('issue-category').value;
        const description = window.smartUtils.sanitizeText(document.getElementById('issue-description').value, 500);
        const res = await window.firebaseService.submitIssue({ subject, category, description });
        if (res.ok) {
          issueForm.reset();
          window.smartUtils.showToast('Issue reported to SmartMed administrators.', 'success');
        } else {
          window.smartUtils.showToast('Submitting issues to Admin requires Firebase Cloud Auth sign-in.', 'warning');
        }
      });
    }

    // Backup restore file input
    const restoreInput = document.getElementById('backup-restore-input');
    if (restoreInput) {
      restoreInput.addEventListener('change', (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
          try {
            const counts = window.storageManager.importBackupJSON(reader.result);
            this.updateResidentFilters();
            this.renderCurrentView();
            window.smartUtils.showToast(`Restored ${counts.residents} residents and ${counts.schedules} schedules.`, 'success');
          } catch (err) {
            window.smartUtils.showToast(err.message, 'error');
          }
        };
        reader.readAsText(file);
      });
    }

    // Mobile-resilient audio unlock + foreground wake-up catch-up
    const unlockAudio = () => {
      window.alarmAudio.unlockMobileAudio(false);
      this.updateMobileAlarmPill();
    };
    document.addEventListener('pointerdown', unlockAudio, { passive: true });
    document.addEventListener('touchstart', unlockAudio, { passive: true });

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        window.alarmAudio.initAudioContext();
        if (window.alarmAudio.wakeLockPreferred && !window.alarmAudio.isWakeLockActive()) {
          window.alarmAudio.requestWakeLock();
        }
        this.tickScheduler();
        this.updateMobileAlarmPill();
      }
    });
    window.addEventListener('focus', () => this.tickScheduler());
    window.addEventListener('smartmed:mobileAudioArmed', () => this.updateMobileAlarmPill());
    window.addEventListener('smartmed:wakeLockChanged', () => this.updateMobileAlarmPill());

    // Handle action buttons tapped directly on mobile lock-screen notifications
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', (event) => {
        const msg = event.data;
        if (!msg || msg.type !== 'NOTIFICATION_ACTION') return;
        if (msg.action === 'taken' && msg.scheduleId && msg.timeStr) {
          this.markDoseTaken(msg.scheduleId, msg.timeStr);
        } else if (msg.action === 'snooze' && msg.scheduleId && msg.timeStr) {
          this.snoozeDose(msg.scheduleId, msg.timeStr);
        }
      });
    }

    // Subtle GPU 3D tilt on pointer-capable devices
    if (window.matchMedia && !window.matchMedia('(prefers-reduced-motion: reduce)').matches && window.matchMedia('(hover: hover)').matches) {
      document.addEventListener('mousemove', (e) => {
        const card = e.target.closest('.tilt-3d');
        document.querySelectorAll('.tilt-3d[data-tilted="1"]').forEach(el => {
          if (el !== card) {
            el.style.transform = '';
            el.removeAttribute('data-tilted');
          }
        });
        if (!card) return;
        const rect = card.getBoundingClientRect();
        const x = (e.clientX - rect.left) / rect.width - 0.5;
        const y = (e.clientY - rect.top) / rect.height - 0.5;
        card.setAttribute('data-tilted', '1');
        card.style.transform = `perspective(900px) rotateX(${(-y * 6).toFixed(2)}deg) rotateY(${(x * 6).toFixed(2)}deg) translateY(-3px)`;
      }, { passive: true });
    }
  }
}

document.addEventListener('DOMContentLoaded', () => {
  window.app = new SmartMedApp();
  window.app.init();
});
