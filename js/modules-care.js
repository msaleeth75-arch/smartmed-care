/**
 * SmartMed Care - Modular Care Platform (Lazy-Loaded)
 * Houses extensible modules:
 * 1. Family Monitoring & Caregiver Access Permissions
 * 2. Elderly Care Simplified Dashboard Mode
 * 3. Emergency Contact Quick Alert
 * 4. Medicine Stock & Expiry Tracking
 * 5. Doctor Appointment Reminders
 * 6. Voice-Controlled Medicine Assistant (SpeechRecognition)
 */

class CareModulesManager {
  constructor() {
    this.recognition = null;
    this.isListening = false;
  }

  renderView(containerId) {
    const container = document.getElementById(containerId);
    if (!container) return;

    const esc = window.smartUtils.escapeHTML;
    const care = window.storageManager.getCareSettings();
    const residents = window.storageManager.getResidents();
    const schedules = window.storageManager.getSchedules();
    const appointments = window.storageManager.getAppointments();
    const todayStr = window.smartUtils.getLocalDateStr();
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;

    // Low stock & expiring schedules
    const stockItems = schedules.filter(s => typeof s.stockCount === 'number' || s.expiryDate);

    container.innerHTML = `
      <div class="modules-header-banner glass-card">
        <div>
          <h3>🧩 Modular Care & Future-Ready Extensions</h3>
          <p class="muted-text">Activate individual care modules as needed without slowing down your core medicine dashboard.</p>
        </div>
        <label class="toggle-control elderly-toggle-pill">
          <input type="checkbox" id="toggle-elderly-mode" ${care.elderlyMode ? 'checked' : ''} />
          <span>👴 Elderly Simplified Mode</span>
        </label>
      </div>

      <div class="ai-grid" style="margin-top: 18px;">
        <!-- 1. Stock & Expiry Tracker -->
        <div class="guide-card glass-card">
          <h3>📦 Medicine Stock & Expiry Reminders</h3>
          ${stockItems.length === 0
            ? `<p class="muted-text">Edit any medicine schedule to add remaining pill count and expiry date for automatic low-stock alerts.</p>`
            : stockItems.map(s => {
                const isLow = typeof s.stockCount === 'number' && s.stockCount <= (s.lowStockThreshold || 7);
                const isExpired = s.expiryDate && s.expiryDate < todayStr;
                return `
                  <div class="module-row">
                    <div>
                      <strong>${esc(s.medicineName)}</strong> <small>(${esc(s.residentName || 'Resident')})</small>
                      <div class="muted-text">
                        Stock: <strong class="${isLow ? 'text-danger' : ''}">${s.stockCount ?? '—'}</strong>
                        ${s.expiryDate ? `• Exp: <strong class="${isExpired ? 'text-danger' : ''}">${esc(s.expiryDate)}</strong>` : ''}
                      </div>
                    </div>
                    <button type="button" class="btn btn-outline btn-sm" data-refill-id="${esc(s.id)}">+15 Refill</button>
                  </div>
                `;
              }).join('')
          }
        </div>

        <!-- 2. Doctor Appointment Reminders -->
        <div class="guide-card glass-card">
          <div class="card-flex-head">
            <h3>🩺 Doctor Appointments</h3>
            <button type="button" class="btn btn-primary btn-sm" id="btn-toggle-appt-form">+ Add Visit</button>
          </div>
          <form id="appt-inline-form" style="display: none; margin-bottom: 14px;" class="inline-subform">
            <select id="appt-resident" class="form-control" required>
              ${residents.map(r => `<option value="${esc(r.id)}">${esc(r.name)}</option>`).join('')}
            </select>
            <input type="text" id="appt-doctor" class="form-control" placeholder="Doctor Name & Specialty" required />
            <input type="text" id="appt-clinic" class="form-control" placeholder="Hospital / Clinic" />
            <input type="datetime-local" id="appt-datetime" class="form-control" required />
            <input type="text" id="appt-notes" class="form-control" placeholder="Preparation notes (e.g. fasting blood test)" />
            <button type="submit" class="btn btn-success btn-sm">Save Appointment</button>
          </form>
          ${appointments.length === 0
            ? `<p class="muted-text">No upcoming doctor visits scheduled.</p>`
            : appointments.map(a => `
                <div class="module-row">
                  <div>
                    <strong>${esc(a.doctorName)}</strong> — ${esc(a.residentName || 'Resident')}
                    <div class="muted-text">📅 ${esc(a.dateTime.replace('T', ' '))} ${a.clinic ? '• ' + esc(a.clinic) : ''}</div>
                    ${a.notes ? `<small>${esc(a.notes)}</small>` : ''}
                  </div>
                  <button type="button" class="btn btn-danger-outline btn-sm" data-del-appt="${esc(a.id)}">✕</button>
                </div>
              `).join('')
          }
        </div>
      </div>

      <div class="ai-grid" style="margin-top: 18px;">
        <!-- 3. Family Monitoring & Caregiver Access -->
        <div class="guide-card glass-card">
          <h3>👨‍👩‍👧 Family Monitoring & Caregiver Access</h3>
          <p class="muted-text">Grant explicit permission to family members or backup caregivers.</p>
          <form id="caregiver-add-form" class="inline-row-form" style="margin: 12px 0;">
            <input type="text" id="cg-name" class="form-control" placeholder="Caregiver / Family Name" required />
            <input type="text" id="cg-contact" class="form-control" placeholder="Phone or Email" required />
            <select id="cg-perm" class="form-control">
              <option value="view_only">Monitor Only (Read)</option>
              <option value="can_administer">Caregiver (Mark Taken)</option>
            </select>
            <button type="submit" class="btn btn-primary btn-sm">Grant Access</button>
          </form>
          ${(care.caregivers || []).length === 0
            ? `<p class="muted-text">No external caregivers authorized yet.</p>`
            : (care.caregivers || []).map(c => `
                <div class="module-row">
                  <div>
                    <strong>${esc(c.name)}</strong> (${esc(c.contact)})
                    <span class="status-badge badge-active">${c.permission === 'can_administer' ? 'Caregiver Access' : 'Family Monitor'}</span>
                  </div>
                  <button type="button" class="btn btn-danger-outline btn-sm" data-revoke-cg="${esc(c.id)}">Revoke</button>
                </div>
              `).join('')
          }
        </div>

        <!-- 4. Emergency Contacts & Voice-Controlled Assistant -->
        <div class="guide-card glass-card">
          <h3>🆘 Emergency Escalation & 🎙️ Voice Control</h3>
          <div style="margin-bottom: 14px;">
            <strong style="display:block; margin-bottom:6px;">Quick Emergency Contacts</strong>
            ${residents.filter(r => r.emergency).map(r => {
              const digits = (r.emergency.match(/[\d+]{7,}/) || [''])[0];
              return `
                <div class="module-row">
                  <span><strong>${esc(r.name)}:</strong> ${esc(r.emergency)}</span>
                  ${digits ? `<a class="btn btn-danger-outline btn-sm" href="tel:${esc(digits)}">📞 Call</a>` : ''}
                </div>
              `;
            }).join('') || '<p class="muted-text">Add emergency contact numbers to residents to enable 1-tap calling.</p>'}
          </div>

          <hr style="border: 0; border-top: 1px solid var(--border-color); margin: 12px 0;" />

          <div>
            <strong>🎙️ Voice-Controlled Medicine Assistant</strong>
            <p class="muted-text" style="margin: 4px 0 8px;">
              ${SpeechRec
                ? 'Supported in this browser. Say: "Open dashboard", "Next medicine", "Open schedules", or "Open reports".'
                : 'SpeechRecognition is not supported by this browser (supported in Chrome/Edge desktop & Android).'}
            </p>
            <div style="display: flex; gap: 10px; align-items: center; flex-wrap: wrap;">
              <button type="button" class="btn btn-primary btn-sm" id="btn-voice-cmd" ${SpeechRec ? '' : 'disabled'}>
                ${this.isListening ? '⏹️ Stop Listening' : '🎙️ Start Voice Command'}
              </button>
              <span id="voice-cmd-status" class="muted-text"></span>
            </div>
          </div>
        </div>
      </div>
    `;

    // Bind events
    document.getElementById('toggle-elderly-mode').onchange = (e) => {
      window.app.setElderlyMode(e.target.checked);
    };

    container.querySelectorAll('[data-refill-id]').forEach(btn => {
      btn.onclick = () => {
        const sch = window.storageManager.getScheduleById(btn.getAttribute('data-refill-id'));
        if (sch) {
          window.storageManager.saveSchedule({ ...sch, stockCount: (sch.stockCount || 0) + 15 });
          window.smartUtils.showToast(`Added +15 units to ${sch.medicineName}`, 'success');
          this.renderView(containerId);
        }
      };
    });

    const toggleApptBtn = document.getElementById('btn-toggle-appt-form');
    const apptForm = document.getElementById('appt-inline-form');
    toggleApptBtn.onclick = () => {
      if (residents.length === 0) {
        window.smartUtils.showToast('Please add a resident first.', 'warning');
        return;
      }
      apptForm.style.display = apptForm.style.display === 'none' ? 'grid' : 'none';
    };
    apptForm.onsubmit = (e) => {
      e.preventDefault();
      const resId = document.getElementById('appt-resident').value;
      const res = window.storageManager.getResidentById(resId);
      window.storageManager.saveAppointment({
        residentId: resId,
        residentName: res ? res.name : '',
        doctorName: window.smartUtils.sanitizeText(document.getElementById('appt-doctor').value, 80),
        clinic: window.smartUtils.sanitizeText(document.getElementById('appt-clinic').value, 80),
        dateTime: document.getElementById('appt-datetime').value,
        notes: window.smartUtils.sanitizeText(document.getElementById('appt-notes').value, 160)
      });
      window.smartUtils.showToast('Doctor appointment saved.', 'success');
      this.renderView(containerId);
    };

    container.querySelectorAll('[data-del-appt]').forEach(btn => {
      btn.onclick = () => {
        window.storageManager.deleteAppointment(btn.getAttribute('data-del-appt'));
        this.renderView(containerId);
      };
    });

    document.getElementById('caregiver-add-form').onsubmit = (e) => {
      e.preventDefault();
      const name = window.smartUtils.sanitizeText(document.getElementById('cg-name').value, 60);
      const contact = window.smartUtils.sanitizeText(document.getElementById('cg-contact').value, 80);
      const permission = document.getElementById('cg-perm').value;
      const updated = [...(care.caregivers || []), { id: 'cg_' + Date.now(), name, contact, permission, grantedAt: new Date().toISOString() }];
      window.storageManager.saveCareSettings({ caregivers: updated });
      window.smartUtils.showToast(`Authorized ${name}.`, 'success');
      this.renderView(containerId);
    };

    container.querySelectorAll('[data-revoke-cg]').forEach(btn => {
      btn.onclick = () => {
        const id = btn.getAttribute('data-revoke-cg');
        const updated = (care.caregivers || []).filter(c => c.id !== id);
        window.storageManager.saveCareSettings({ caregivers: updated });
        this.renderView(containerId);
      };
    });

    const voiceBtn = document.getElementById('btn-voice-cmd');
    if (voiceBtn && SpeechRec) {
      voiceBtn.onclick = () => this.toggleVoiceCommand(SpeechRec);
    }
  }

  toggleVoiceCommand(SpeechRec) {
    const statusEl = document.getElementById('voice-cmd-status');
    if (this.isListening && this.recognition) {
      this.recognition.stop();
      this.isListening = false;
      return;
    }

    const rec = new SpeechRec();
    rec.lang = window.i18n ? window.i18n.getLanguage() : 'en-US';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    this.recognition = rec;
    this.isListening = true;
    if (statusEl) statusEl.textContent = 'Listening...';

    rec.onresult = (event) => {
      const transcript = (event.results[0][0].transcript || '').toLowerCase();
      if (statusEl) statusEl.textContent = `Heard: "${transcript}"`;

      if (transcript.includes('dashboard') || transcript.includes('home') || transcript.includes('today')) {
        window.app.switchView('dashboard');
      } else if (transcript.includes('schedule')) {
        window.app.switchView('schedules');
      } else if (transcript.includes('resident')) {
        window.app.switchView('residents');
      } else if (transcript.includes('report') || transcript.includes('history')) {
        window.app.switchView('history');
      } else if (transcript.includes('next')) {
        window.app.switchView('dashboard');
        window.smartUtils.showToast('Showing upcoming medicine countdown on dashboard.', 'info');
      } else {
        window.smartUtils.showToast(`Voice heard: "${transcript}". Try "Open dashboard" or "Open schedules".`, 'info');
      }
    };

    rec.onerror = (e) => {
      if (statusEl) statusEl.textContent = `Voice error: ${e.error}`;
      this.isListening = false;
    };

    rec.onend = () => {
      this.isListening = false;
      const btn = document.getElementById('btn-voice-cmd');
      if (btn) btn.textContent = '🎙️ Start Voice Command';
    };

    rec.start();
    const btn = document.getElementById('btn-voice-cmd');
    if (btn) btn.textContent = '⏹️ Stop Listening';
  }
}

window.careModules = new CareModulesManager();
