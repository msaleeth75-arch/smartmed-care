/**
 * SmartMed Care - Main Application Controller
 * Handles live alarm scheduler, UI views, modal controllers, CRUD operations, and event bindings.
 */

class SmartMedApp {
  constructor() {
    this.activeAlarm = null;
    this.snoozedDoses = []; // In-memory snoozed doses for current session
    this.schedulerTimer = null;
    this.currentView = 'dashboard';
    this.activeResidentFilter = 'all';
    this.searchTerm = '';

    // Bind methods
    this.tickScheduler = this.tickScheduler.bind(this);
  }

  init() {
    console.log('Initializing SmartMed Care application...');

    // 1. Initialize i18n and apply language
    window.i18n.applyTranslations();

    // 2. Load stored font size / accessibility
    const storedFontSize = localStorage.getItem('smartmed_fontsize') || 'normal';
    this.setFontSize(storedFontSize);

    // 3. Populate resident filter dropdown
    this.updateResidentFilters();

    // 4. Render initial view
    this.renderCurrentView();

    // 5. Start live alarm scheduler
    this.startScheduler();

    // 6. Bind UI event listeners
    this.bindEvents();

    // 7. Update notification permission banner
    window.notifications.updatePermissionUI();

    // 8. Try initializing Firebase if configured
    if (window.firebaseService && window.firebaseService.isConfigured()) {
      window.firebaseService.initialize();
    }
  }

  // --- NAVIGATION CONTROLLER ---
  switchView(viewName) {
    this.currentView = viewName;

    // Update active state in nav buttons
    document.querySelectorAll('.nav-link').forEach(link => {
      if (link.getAttribute('data-view') === viewName) {
        link.classList.add('active');
      } else {
        link.classList.remove('active');
      }
    });

    // Update view containers
    document.querySelectorAll('.view-section').forEach(sec => {
      if (sec.id === `view-${viewName}`) {
        sec.classList.add('active-view');
      } else {
        sec.classList.remove('active-view');
      }
    });

    this.renderCurrentView();
  }

  renderCurrentView() {
    switch (this.currentView) {
      case 'dashboard':
        this.renderDashboard();
        break;
      case 'residents':
        this.renderResidentsList();
        break;
      case 'schedules':
        this.renderSchedulesList();
        break;
      case 'history':
        this.renderHistoryList();
        break;
      case 'devices':
        this.renderDevicesView();
        break;
      case 'settings':
        this.renderSettingsView();
        break;
    }
  }

  // --- DASHBOARD (TODAY'S MEDICINES) ---
  renderDashboard() {
    const container = document.getElementById('today-doses-container');
    if (!container) return;

    const schedules = window.storageManager.getSchedules();
    const residents = window.storageManager.getResidents();
    const history = window.storageManager.getHistory();

    // Compute today's date and day of week
    const now = new Date();
    const todayStr = now.toISOString().slice(0, 10);
    const dayOfWeek = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][now.getDay()];
    const isWeekend = dayOfWeek === 'sat' || dayOfWeek === 'sun';

    // Calculate doses due today
    let todayDoses = [];

    schedules.forEach(schedule => {
      // Check date range
      if (schedule.startDate && schedule.startDate > todayStr) return;
      if (schedule.endDate && schedule.endDate < todayStr) return;

      // Check day of week recurrence
      let activeToday = false;
      if (!schedule.days || schedule.days.includes('all')) {
        activeToday = true;
      } else if (schedule.days.includes('weekdays') && !isWeekend) {
        activeToday = true;
      } else if (schedule.days.includes('weekends') && isWeekend) {
        activeToday = true;
      } else if (schedule.days.includes(dayOfWeek)) {
        activeToday = true;
      }

      if (!activeToday) return;

      // Filter by resident if chosen
      if (this.activeResidentFilter !== 'all' && schedule.residentId !== this.activeResidentFilter) {
        return;
      }

      // Check search term
      const searchMatch = !this.searchTerm ||
        schedule.medicineName.toLowerCase().includes(this.searchTerm.toLowerCase()) ||
        (schedule.residentName && schedule.residentName.toLowerCase().includes(this.searchTerm.toLowerCase()));

      if (!searchMatch) return;

      // Add each time slot
      (schedule.times || []).forEach(timeStr => {
        const doseKey = `${schedule.id}_${todayStr}_${timeStr}`;
        const takenLog = history.find(h => h.scheduleId === schedule.id && h.scheduledTime === timeStr && h.timestamp.startsWith(todayStr) && h.action === 'taken');
        const snoozed = this.snoozedDoses.find(s => s.doseKey === doseKey);

        let status = 'upcoming';
        const currentTimeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

        if (takenLog) {
          status = 'taken';
        } else if (snoozed) {
          status = 'snoozed';
        } else if (timeStr < currentTimeStr) {
          // If 15 mins or more past scheduled time
          status = 'overdue';
        } else if (timeStr === currentTimeStr) {
          status = 'due';
        }

        todayDoses.push({
          doseKey,
          schedule,
          timeStr,
          status,
          takenLog,
          snoozeUntil: snoozed ? snoozed.snoozeUntil : null
        });
      });
    });

    // Sort by scheduled time
    todayDoses.sort((a, b) => a.timeStr.localeCompare(b.timeStr));

    // Update KPI badges
    const totalDoses = todayDoses.length;
    const takenDoses = todayDoses.filter(d => d.status === 'taken').length;
    const overdueDoses = todayDoses.filter(d => d.status === 'overdue').length;
    const upcomingDoses = todayDoses.filter(d => d.status === 'upcoming' || d.status === 'due' || d.status === 'snoozed').length;

    const elTotal = document.getElementById('stat-total-today');
    const elTaken = document.getElementById('stat-taken-today');
    const elOverdue = document.getElementById('stat-overdue-today');
    const elUpcoming = document.getElementById('stat-upcoming-today');
    const overdueBanner = document.getElementById('overdue-alert-banner');

    if (elTotal) elTotal.textContent = totalDoses;
    if (elTaken) elTaken.textContent = takenDoses;
    if (elOverdue) elOverdue.textContent = overdueDoses;
    if (elUpcoming) elUpcoming.textContent = upcomingDoses;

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

    if (todayDoses.length === 0) {
      container.innerHTML = `
        <div class="empty-state-card">
          <div class="empty-icon">💊</div>
          <h3>${window.i18n.t('noDataToday', 'No medicines scheduled for today.')}</h3>
          <p>${window.i18n.t('noResidents', "Click 'Add Resident' or 'Load Sample Demo Data' to get started.")}</p>
          <button class="btn btn-primary" onclick="window.app.loadDemoData()">
            ${window.i18n.t('demoData', 'Load Sample Demo Data')}
          </button>
        </div>
      `;
      return;
    }

    // Render dose cards
    container.innerHTML = todayDoses.map(dose => {
      const resident = residents.find(r => r.id === dose.schedule.residentId) || { name: dose.schedule.residentName || 'Resident', room: 'General' };
      const timePeriod = this.getTimePeriod(dose.timeStr);
      const isTaken = dose.status === 'taken';

      return `
        <div class="dose-card ${dose.status} ${isTaken ? 'is-taken' : ''}">
          <div class="dose-time-badge">
            <span class="dose-clock">⏰ ${dose.timeStr}</span>
            <span class="dose-period">${timePeriod}</span>
            <span class="status-pill status-${dose.status}">
              ${this.getStatusLabel(dose.status)}
            </span>
          </div>

          <div class="dose-info">
            <div class="dose-resident">
              <span class="resident-avatar">👤</span>
              <span class="resident-title"><strong>${resident.name}</strong> (${resident.room || 'Room'})</span>
            </div>
            <h3 class="dose-med-title">${dose.schedule.medicineName}</h3>
            <div class="dose-dosage">💊 <strong>${dose.schedule.dosage}</strong></div>
            <div class="dose-instruction">
              ℹ️ ${this.getInstructionLabel(dose.schedule.instructions, dose.schedule.customInstructions)}
            </div>
            ${dose.snoozeUntil ? `<div class="dose-snooze-notice">⏳ ${window.i18n.t('statusSnoozed')}: ${dose.snoozeUntil}</div>` : ''}
            ${dose.takenLog ? `<div class="dose-taken-timestamp">✓ ${window.i18n.t('statusTaken')} at ${new Date(dose.takenLog.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</div>` : ''}
          </div>

          <div class="dose-actions">
            ${!isTaken ? `
              <button class="btn btn-success btn-lg btn-take" onclick="window.app.markDoseTaken('${dose.schedule.id}', '${dose.timeStr}')">
                ✓ ${window.i18n.t('taken')}
              </button>
              <button class="btn btn-warning btn-snooze" onclick="window.app.snoozeDose('${dose.schedule.id}', '${dose.timeStr}')">
                ⏳ ${window.i18n.t('snooze')}
              </button>
            ` : `
              <span class="taken-check">✓ ${window.i18n.t('statusTaken')}</span>
            `}
          </div>
        </div>
      `;
    }).join('');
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

    const residents = window.storageManager.getResidents();
    const schedules = window.storageManager.getSchedules();

    if (residents.length === 0) {
      container.innerHTML = `
        <div class="empty-state-card">
          <div class="empty-icon">👥</div>
          <h3>${window.i18n.t('noResidents', 'No residents added yet.')}</h3>
          <p>${window.i18n.t('noResidents', "Click 'Add Resident' to register elderly residents in the home.")}</p>
          <button class="btn btn-primary" onclick="window.app.openResidentModal()">
            + ${window.i18n.t('addResident')}
          </button>
        </div>
      `;
      return;
    }

    container.innerHTML = residents.map(res => {
      const resSchedules = schedules.filter(s => s.residentId === res.id);
      return `
        <div class="resident-card">
          <div class="resident-card-header">
            <div class="resident-meta">
              <span class="resident-badge-room">${res.room || 'Bed'}</span>
              <h3 class="resident-name">${res.name}</h3>
              <span class="resident-sub">${res.age ? res.age + ' yrs' : ''} ${res.gender ? '• ' + window.i18n.t(res.gender, res.gender) : ''}</span>
            </div>
            <div class="card-menu-actions">
              <button class="btn btn-outline btn-sm" onclick="window.app.openResidentModal('${res.id}')">✏️ ${window.i18n.t('edit')}</button>
              <button class="btn btn-danger-outline btn-sm" onclick="window.app.confirmDeleteResident('${res.id}')">🗑️ ${window.i18n.t('delete')}</button>
            </div>
          </div>

          <div class="resident-card-body">
            ${res.emergency ? `<div class="res-row"><strong>📞 ${window.i18n.t('emergencyContact')}:</strong> ${res.emergency}</div>` : ''}
            ${res.notes ? `<div class="res-row"><strong>📝 ${window.i18n.t('notes')}:</strong> ${res.notes}</div>` : ''}
            <div class="res-medicines-tag">
              <strong>💊 ${window.i18n.t('activeSchedules')}: ${resSchedules.length}</strong>
              <div class="med-chips">
                ${resSchedules.map(s => `<span class="chip-item">${s.medicineName} (${s.dosage})</span>`).join('')}
              </div>
            </div>
          </div>

          <div class="resident-card-footer">
            <button class="btn btn-primary btn-sm" onclick="window.app.openScheduleModal(null, '${res.id}')">
              + ${window.i18n.t('addSchedule')}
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

    const schedules = window.storageManager.getSchedules();
    const residents = window.storageManager.getResidents();

    if (schedules.length === 0) {
      container.innerHTML = `
        <div class="empty-state-card">
          <div class="empty-icon">📋</div>
          <h3>${window.i18n.t('noSchedules', 'No medicine schedules found.')}</h3>
          <button class="btn btn-primary" onclick="window.app.openScheduleModal()">
            + ${window.i18n.t('addSchedule')}
          </button>
        </div>
      `;
      return;
    }

    container.innerHTML = schedules.map(sch => {
      const resident = residents.find(r => r.id === sch.residentId) || { name: sch.residentName || 'Resident' };
      const timesFormatted = (sch.times || []).map(t => `<span class="time-pill">⏰ ${t}</span>`).join(' ');

      return `
        <div class="schedule-card">
          <div class="schedule-header">
            <div>
              <span class="resident-pill">👤 ${resident.name}</span>
              <h3 class="schedule-med-title">${sch.medicineName}</h3>
              <div class="schedule-dosage">💊 ${sch.dosage}</div>
            </div>
            <div class="card-menu-actions">
              <button class="btn btn-outline btn-sm" onclick="window.app.openScheduleModal('${sch.id}')">✏️ ${window.i18n.t('edit')}</button>
              <button class="btn btn-danger-outline btn-sm" onclick="window.app.confirmDeleteSchedule('${sch.id}')">🗑️ ${window.i18n.t('delete')}</button>
            </div>
          </div>

          <div class="schedule-body">
            <div class="sched-row">
              <strong>${window.i18n.t('reminderTimes')}:</strong>
              <div class="times-group">${timesFormatted}</div>
            </div>
            <div class="sched-row">
              <strong>${window.i18n.t('instructions')}:</strong>
              <span>${this.getInstructionLabel(sch.instructions, sch.customInstructions)}</span>
            </div>
            <div class="sched-row">
              <strong>${window.i18n.t('startDate')} / ${window.i18n.t('endDate')}:</strong>
              <span>${sch.startDate || 'Any'} &rarr; ${sch.endDate || 'Ongoing'}</span>
            </div>
          </div>
        </div>
      `;
    }).join('');
  }

  // --- HISTORY & ADHERENCE LOG VIEW ---
  renderHistoryList() {
    const container = document.getElementById('history-list-container');
    const statsContainer = document.getElementById('adherence-stats-container');
    if (!container) return;

    const history = window.storageManager.getHistory();
    const stats = window.storageManager.getAdherenceStats();
    const residents = window.storageManager.getResidents();

    if (statsContainer) {
      statsContainer.innerHTML = `
        <div class="stats-card">
          <div class="stat-number">${stats.rate}%</div>
          <div class="stat-label">${window.i18n.t('adherenceRate')} (Today)</div>
        </div>
        <div class="stats-card">
          <div class="stat-number stat-green">${stats.taken}</div>
          <div class="stat-label">${window.i18n.t('takenCount')}</div>
        </div>
        <div class="stats-card">
          <div class="stat-number stat-red">${stats.missed}</div>
          <div class="stat-label">${window.i18n.t('missedCount')}</div>
        </div>
      `;
    }

    if (history.length === 0) {
      container.innerHTML = `
        <div class="empty-state-card">
          <p>No dose history recorded yet. Alarms marked as taken, snoozed, or missed will appear here.</p>
        </div>
      `;
      return;
    }

    container.innerHTML = `
      <div class="table-responsive">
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
                  <td>${dateStr}</td>
                  <td><strong>${res.name}</strong></td>
                  <td>${item.medicineName}</td>
                  <td>⏰ ${item.scheduledTime}</td>
                  <td><span class="status-pill status-${item.action}">${this.getStatusLabel(item.action)}</span></td>
                  <td>${item.note || '-'}</td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  // --- DEVICES & SMARTWATCH VIEW ---
  renderDevicesView() {
    const listContainer = document.getElementById('connected-devices-list');
    if (!listContainer) return;

    const devices = window.notifications.getConnectedDevices();
    listContainer.innerHTML = devices.map(dev => `
      <div class="device-card">
        <div class="device-icon">
          ${dev.type === 'smartwatch' ? '⌚' : '📱'}
        </div>
        <div class="device-details">
          <h4>${dev.name}</h4>
          <span class="device-sub">${dev.platform} • Added on ${dev.addedAt}</span>
          <span class="status-badge badge-active">Connected (Push Forwarding Ready)</span>
        </div>
        <div class="device-action">
          <button class="btn btn-outline btn-sm" onclick="window.notifications.sendTestNotification()">
            🔔 Test Alert
          </button>
          ${devices.length > 1 ? `
            <button class="btn btn-danger-outline btn-sm" onclick="window.app.disconnectDevice('${dev.id}')">
              ${window.i18n.t('disconnect')}
            </button>
          ` : ''}
        </div>
      </div>
    `).join('');
  }

  disconnectDevice(id) {
    if (confirm(window.i18n.t('confirmDelete', 'Are you sure you want to disconnect this device?'))) {
      window.notifications.removeDevice(id);
      this.renderDevicesView();
    }
  }

  // --- SETTINGS VIEW ---
  renderSettingsView() {
    // Sync values with current state
    const soundSelect = document.getElementById('setting-sound-type');
    const volumeSlider = document.getElementById('setting-volume');
    const snoozeSelect = document.getElementById('setting-snooze-duration');
    const fontSelect = document.getElementById('setting-font-size');

    if (soundSelect) soundSelect.value = window.alarmAudio.currentSound;
    if (volumeSlider) volumeSlider.value = window.alarmAudio.volume;
    if (snoozeSelect) snoozeSelect.value = localStorage.getItem('smartmed_snooze_mins') || '10';
    if (fontSelect) fontSelect.value = localStorage.getItem('smartmed_fontsize') || 'normal';

    const fbBadge = document.getElementById('firebase-status-badge');
    if (fbBadge) {
      if (window.firebaseService && window.firebaseService.isConfigured()) {
        fbBadge.className = 'status-badge badge-active';
        fbBadge.textContent = window.i18n.t('firebaseStatusConnected');
      } else {
        fbBadge.className = 'status-badge badge-neutral';
        fbBadge.textContent = window.i18n.t('firebaseStatusLocal');
      }
    }
  }

  // --- LIVE ALARM CLOCK ENGINE (TICK SCHEDULER) ---
  startScheduler() {
    if (this.schedulerTimer) clearInterval(this.schedulerTimer);
    // Check every 8 seconds for alarms
    this.schedulerTimer = setInterval(this.tickScheduler, 8000);
    // Trigger initial check
    this.tickScheduler();
  }

  tickScheduler() {
    const now = new Date();
    const currentH = String(now.getHours()).padStart(2, '0');
    const currentM = String(now.getMinutes()).padStart(2, '0');
    const currentTimeStr = `${currentH}:${currentM}`;
    const todayStr = now.toISOString().slice(0, 10);
    const dayOfWeek = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][now.getDay()];
    const isWeekend = dayOfWeek === 'sat' || dayOfWeek === 'sun';

    // 1. Check in-memory snoozed doses first
    const dueSnoozeIdx = this.snoozedDoses.findIndex(s => s.snoozeUntil <= currentTimeStr);
    if (dueSnoozeIdx >= 0) {
      const snoozedItem = this.snoozedDoses.splice(dueSnoozeIdx, 1)[0];
      const schedule = window.storageManager.getScheduleById(snoozedItem.scheduleId);
      if (schedule) {
        this.triggerAlarm(schedule, snoozedItem.scheduledTime, true);
        return;
      }
    }

    // 2. Check scheduled doses
    const schedules = window.storageManager.getSchedules();
    const history = window.storageManager.getHistory();

    for (const schedule of schedules) {
      // Date validity check
      if (schedule.startDate && schedule.startDate > todayStr) continue;
      if (schedule.endDate && schedule.endDate < todayStr) continue;

      // Day recurrence check
      let activeToday = false;
      if (!schedule.days || schedule.days.includes('all')) {
        activeToday = true;
      } else if (schedule.days.includes('weekdays') && !isWeekend) {
        activeToday = true;
      } else if (schedule.days.includes('weekends') && isWeekend) {
        activeToday = true;
      } else if (schedule.days.includes(dayOfWeek)) {
        activeToday = true;
      }

      if (!activeToday) continue;

      // Check scheduled times
      for (const timeStr of (schedule.times || [])) {
        // Only trigger if matching exact current minute
        if (timeStr === currentTimeStr) {
          const uniqueKey = `${schedule.id}_${todayStr}_${timeStr}`;

          // Check if already taken today
          const alreadyTaken = history.some(h =>
            h.scheduleId === schedule.id &&
            h.scheduledTime === timeStr &&
            h.timestamp.startsWith(todayStr) &&
            h.action === 'taken'
          );

          // Prevent duplicate alarm firing
          if (!alreadyTaken && !window.storageManager.isAlarmFired(uniqueKey)) {
            window.storageManager.markAlarmFired(uniqueKey);
            this.triggerAlarm(schedule, timeStr, false);
            return; // Trigger one alarm at a time
          }
        }
      }
    }

    // Refresh today's dashboard counters if visible
    if (this.currentView === 'dashboard') {
      this.renderDashboard();
    }
  }

  // --- TRIGGER ALARM MODAL, SOUND & NOTIFICATION ---
  triggerAlarm(schedule, timeStr, isSnoozedResume = false) {
    const resident = window.storageManager.getResidentById(schedule.residentId) || { name: schedule.residentName || 'Resident', room: 'General' };
    this.activeAlarm = { schedule, timeStr, resident };

    // 1. Play synthesized audio alarm loop
    window.alarmAudio.startAlarmLoop();

    // 2. Send browser notification (which forwards to Smartwatch)
    const notificationTitle = `🚨 ${window.i18n.t('alarmRingingTitle')}: ${resident.name}`;
    const notificationBody = `${schedule.medicineName} (${schedule.dosage}) - ${this.getInstructionLabel(schedule.instructions, schedule.customInstructions)}`;

    window.notifications.sendMedicineNotification({
      title: notificationTitle,
      body: notificationBody,
      tag: `alarm-${schedule.id}-${timeStr}`,
      data: { scheduleId: schedule.id, timeStr }
    });

    // 3. Render and show fullscreen alarm modal
    const modal = document.getElementById('alarm-modal');
    if (!modal) return;

    document.getElementById('alarm-resident-name').textContent = resident.name;
    document.getElementById('alarm-resident-room').textContent = resident.room || 'Bed';
    document.getElementById('alarm-medicine-name').textContent = schedule.medicineName;
    document.getElementById('alarm-dosage').textContent = schedule.dosage;
    document.getElementById('alarm-instructions').textContent = this.getInstructionLabel(schedule.instructions, schedule.customInstructions);
    document.getElementById('alarm-scheduled-time').textContent = timeStr;

    modal.classList.add('modal-active');
  }

  // --- ALARM MODAL ACTIONS ---
  alarmActionTaken() {
    if (!this.activeAlarm) return;
    const { schedule, timeStr, resident } = this.activeAlarm;

    window.alarmAudio.stopAlarmLoop();

    window.storageManager.recordDoseAction({
      scheduleId: schedule.id,
      residentId: resident.id || schedule.residentId,
      medicineName: schedule.medicineName,
      scheduledTime: timeStr,
      action: 'taken',
      note: 'Marked taken by caregiver on alarm modal'
    });

    this.closeAlarmModal();
    this.renderDashboard();
  }

  alarmActionSnooze() {
    if (!this.activeAlarm) return;
    const { schedule, timeStr, resident } = this.activeAlarm;

    window.alarmAudio.stopAlarmLoop();

    const snoozeMins = parseInt(localStorage.getItem('smartmed_snooze_mins') || '10', 10);
    const now = new Date();
    now.setMinutes(now.getMinutes() + snoozeMins);
    const snoozeUntil = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

    const doseKey = `${schedule.id}_${new Date().toISOString().slice(0, 10)}_${timeStr}`;

    this.snoozedDoses.push({
      doseKey,
      scheduleId: schedule.id,
      scheduledTime: timeStr,
      snoozeUntil
    });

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
  }

  alarmActionDismiss() {
    if (!this.activeAlarm) return;
    const { schedule, timeStr, resident } = this.activeAlarm;

    window.alarmAudio.stopAlarmLoop();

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

  // --- DIRECT DASHBOARD DOSE ACTIONS ---
  markDoseTaken(scheduleId, timeStr) {
    const schedule = window.storageManager.getScheduleById(scheduleId);
    if (!schedule) return;

    window.storageManager.recordDoseAction({
      scheduleId: schedule.id,
      residentId: schedule.residentId,
      medicineName: schedule.medicineName,
      scheduledTime: timeStr,
      action: 'taken',
      note: 'Administered directly from dashboard'
    });

    this.renderDashboard();
  }

  snoozeDose(scheduleId, timeStr) {
    const schedule = window.storageManager.getScheduleById(scheduleId);
    if (!schedule) return;

    const snoozeMins = parseInt(localStorage.getItem('smartmed_snooze_mins') || '10', 10);
    const now = new Date();
    now.setMinutes(now.getMinutes() + snoozeMins);
    const snoozeUntil = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const doseKey = `${schedule.id}_${new Date().toISOString().slice(0, 10)}_${timeStr}`;

    this.snoozedDoses.push({
      doseKey,
      scheduleId: schedule.id,
      scheduledTime: timeStr,
      snoozeUntil
    });

    this.renderDashboard();
  }

  // --- RESIDENTS CRUD MODALS ---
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
    const name = document.getElementById('input-resident-name').value.trim();
    const room = document.getElementById('input-resident-room').value.trim();
    const age = document.getElementById('input-resident-age').value;
    const gender = document.getElementById('input-resident-gender').value;
    const emergency = document.getElementById('input-resident-emergency').value.trim();
    const notes = document.getElementById('input-resident-notes').value.trim();

    if (!name) {
      alert('Please enter resident name');
      return;
    }

    window.storageManager.saveResident({
      id: id || undefined,
      name,
      room,
      age: age ? parseInt(age, 10) : null,
      gender,
      emergency,
      notes
    });

    this.closeModal('resident-modal');
    this.updateResidentFilters();
    this.renderCurrentView();
  }

  confirmDeleteResident(residentId) {
    const res = window.storageManager.getResidentById(residentId);
    if (!res) return;
    if (confirm(`${window.i18n.t('confirmDelete')} (${res.name})`)) {
      window.storageManager.deleteResident(residentId);
      this.updateResidentFilters();
      this.renderCurrentView();
    }
  }

  // --- SCHEDULES CRUD MODALS ---
  openScheduleModal(scheduleId = null, preselectedResidentId = null) {
    const modal = document.getElementById('schedule-modal');
    const form = document.getElementById('schedule-form');
    if (!modal || !form) return;

    form.reset();

    // Populate resident select dropdown
    const resSelect = document.getElementById('input-sched-resident');
    const residents = window.storageManager.getResidents();
    resSelect.innerHTML = residents.map(r => `
      <option value="${r.id}">${r.name} (${r.room || 'Bed'})</option>
    `).join('');

    const timesContainer = document.getElementById('sched-times-list');
    timesContainer.innerHTML = '';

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

        // Add times
        (sch.times || ['08:00']).forEach(t => this.addTimeInputRow(t));

        // Days of week checkboxes
        const days = sch.days || ['all'];
        document.querySelectorAll('input[name="sched_days"]').forEach(cb => {
          cb.checked = days.includes(cb.value);
        });
      }
    } else {
      document.getElementById('schedule-modal-title').textContent = window.i18n.t('addSchedule');
      document.getElementById('input-sched-id').value = '';
      if (preselectedResidentId) {
        resSelect.value = preselectedResidentId;
      }
      // Default dates
      document.getElementById('input-sched-start-date').value = new Date().toISOString().slice(0, 10);
      // Default 1 time row
      this.addTimeInputRow('08:00');
      // Default all days checked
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
      <input type="time" class="form-control time-input-field" value="${defaultVal}" required />
      <button type="button" class="btn btn-danger-outline btn-sm" onclick="this.parentElement.remove()">✕</button>
    `;
    container.appendChild(row);
  }

  saveScheduleForm(e) {
    e.preventDefault();
    const id = document.getElementById('input-sched-id').value;
    const residentId = document.getElementById('input-sched-resident').value;
    const resident = window.storageManager.getResidentById(residentId);
    const medicineName = document.getElementById('input-sched-medicine').value.trim();
    const dosage = document.getElementById('input-sched-dosage').value.trim();
    const instructions = document.getElementById('input-sched-instructions').value;
    const customInstructions = document.getElementById('input-sched-custom-inst').value.trim();
    const startDate = document.getElementById('input-sched-start-date').value;
    const endDate = document.getElementById('input-sched-end-date').value;

    // Collect times
    const timeInputs = document.querySelectorAll('.time-input-field');
    const times = [];
    timeInputs.forEach(input => {
      if (input.value && !times.includes(input.value)) {
        times.push(input.value);
      }
    });

    if (times.length === 0) {
      alert('Please add at least one reminder time');
      return;
    }

    // Collect days
    const checkedDays = [];
    document.querySelectorAll('input[name="sched_days"]:checked').forEach(cb => {
      checkedDays.push(cb.value);
    });

    window.storageManager.saveSchedule({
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
      days: checkedDays.length > 0 ? checkedDays : ['all']
    });

    this.closeModal('schedule-modal');
    this.renderCurrentView();
  }

  confirmDeleteSchedule(scheduleId) {
    const sch = window.storageManager.getScheduleById(scheduleId);
    if (!sch) return;
    if (confirm(`${window.i18n.t('confirmDelete')} (${sch.medicineName})`)) {
      window.storageManager.deleteSchedule(scheduleId);
      this.renderCurrentView();
    }
  }

  openModal(modalId) {
    const modal = document.getElementById(modalId);
    if (modal) {
      if (modalId === 'firebase-modal') {
        const facInput = document.getElementById('fb-facility-id');
        const jsonInput = document.getElementById('fb-json-config');
        if (facInput && window.firebaseService) {
          facInput.value = window.firebaseService.getFacilityId();
        }
        if (jsonInput && window.firebaseService) {
          const cfg = window.firebaseService.getConfig();
          jsonInput.value = cfg ? JSON.stringify(cfg, null, 2) : '';
        }
      }
      modal.classList.add('modal-active');
    }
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
      <option value="all">${window.i18n.t('filterAll', 'All Residents')}</option>
      ${residents.map(r => `<option value="${r.id}">${r.name}</option>`).join('')}
    `;

    select.value = currentVal;
  }

  onFilterResidentChange(val) {
    this.activeResidentFilter = val;
    this.renderDashboard();
  }

  onSearchChange(val) {
    this.searchTerm = val;
    this.renderDashboard();
  }

  // --- ACCESSIBILITY & SETTINGS ---
  setFontSize(size) {
    document.body.classList.remove('font-size-large', 'font-size-xlarge');
    if (size === 'large') {
      document.body.classList.add('font-size-large');
    } else if (size === 'xlarge') {
      document.body.classList.add('font-size-xlarge');
    }
    localStorage.setItem('smartmed_fontsize', size);
  }

  // --- DEMO DATA LOADER ---
  loadDemoData() {
    const data = window.storageManager.loadSampleDemoData();
    alert(window.i18n.t('demoDataSuccess', 'Sample residents and schedules loaded successfully!'));
    this.updateResidentFilters();
    this.renderCurrentView();
  }

  // --- EVENT BINDINGS ---
  bindEvents() {
    // Navigation items
    document.querySelectorAll('.nav-link').forEach(link => {
      link.addEventListener('click', (e) => {
        e.preventDefault();
        const view = link.getAttribute('data-view');
        this.switchView(view);
      });
    });

    // Language selector in header and settings
    document.querySelectorAll('.language-select').forEach(sel => {
      sel.addEventListener('change', (e) => {
        window.i18n.setLanguage(e.target.value);
        this.updateResidentFilters();
        this.renderCurrentView();
      });
    });

    // Resident filter change
    const filterSelect = document.getElementById('filter-resident-select');
    if (filterSelect) {
      filterSelect.addEventListener('change', (e) => this.onFilterResidentChange(e.target.value));
    }

    // Search input
    const searchInput = document.getElementById('search-medicine-input');
    if (searchInput) {
      searchInput.addEventListener('input', (e) => this.onSearchChange(e.target.value));
    }

    // Forms
    const resForm = document.getElementById('resident-form');
    if (resForm) resForm.addEventListener('submit', (e) => this.saveResidentForm(e));

    const schedForm = document.getElementById('schedule-form');
    if (schedForm) schedForm.addEventListener('submit', (e) => this.saveScheduleForm(e));

    // Audio test button
    const testAudioBtn = document.getElementById('btn-test-sound');
    if (testAudioBtn) {
      testAudioBtn.addEventListener('click', () => {
        window.alarmAudio.playToneBurst();
      });
    }

    // Sound select
    const soundSelect = document.getElementById('setting-sound-type');
    if (soundSelect) {
      soundSelect.addEventListener('change', (e) => {
        window.alarmAudio.setSound(e.target.value);
        window.alarmAudio.playToneBurst();
      });
    }

    // Volume slider
    const volSlider = document.getElementById('setting-volume');
    if (volSlider) {
      volSlider.addEventListener('input', (e) => {
        window.alarmAudio.setVolume(parseFloat(e.target.value));
      });
    }

    // Snooze select
    const snoozeSelect = document.getElementById('setting-snooze-duration');
    if (snoozeSelect) {
      snoozeSelect.addEventListener('change', (e) => {
        localStorage.setItem('smartmed_snooze_mins', e.target.value);
      });
    }

    // Font size select
    const fontSelect = document.getElementById('setting-font-size');
    if (fontSelect) {
      fontSelect.addEventListener('change', (e) => {
        this.setFontSize(e.target.value);
      });
    }

    // Unlock Audio Context on first user interaction anywhere
    const unlockAudio = () => {
      window.alarmAudio.initAudioContext();
      document.removeEventListener('click', unlockAudio);
      document.removeEventListener('touchstart', unlockAudio);
    };
    document.addEventListener('click', unlockAudio);
    document.addEventListener('touchstart', unlockAudio);
  }
}

// Instantiate and start app on DOM ready
document.addEventListener('DOMContentLoaded', () => {
  window.app = new SmartMedApp();
  window.app.init();
});
