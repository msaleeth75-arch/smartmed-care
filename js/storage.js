/**
 * SmartMed Care - Cached, Multi-User Local Storage & Cloud Sync Layer
 * Preserves legacy localStorage keys while isolating private per-user dashboards.
 */

class StorageManager {
  constructor() {
    this.namespace = 'legacy';
    this._cache = {};
    this._cloudSyncedForUid = null;
    this._updateKeys();
    this.initDefaults();
  }

  _updateKeys() {
    const prefix = (!this.namespace || this.namespace === 'legacy' || this.namespace === 'guest_local')
      ? 'smartmed'
      : `smartmed_u_${this.namespace}`;

    this.residentsKey = `${prefix}_residents`;
    this.schedulesKey = `${prefix}_schedules`;
    this.historyKey = `${prefix}_history`;
    this.firedAlarmsKey = `${prefix}_fired_alarms`;
    this.appointmentsKey = `${prefix}_appointments`;
    this.careSettingsKey = `${prefix}_care_settings`;
  }

  setNamespace(uid) {
    const nextNs = (!uid || uid === 'guest_local') ? 'legacy' : uid;
    if (this.namespace !== nextNs) {
      this.namespace = nextNs;
      this._cache = {};
      this._updateKeys();
      this.initDefaults();
    }
  }

  invalidateCache(key = null) {
    if (key) {
      delete this._cache[key];
    } else {
      this._cache = {};
    }
  }

  initDefaults() {
    const defaults = [
      [this.residentsKey, []],
      [this.schedulesKey, []],
      [this.historyKey, []],
      [this.appointmentsKey, []]
    ];
    defaults.forEach(([k, val]) => {
      if (!localStorage.getItem(k)) {
        localStorage.setItem(k, JSON.stringify(val));
      }
    });
    if (!localStorage.getItem(this.careSettingsKey)) {
      localStorage.setItem(this.careSettingsKey, JSON.stringify({
        elderlyMode: false,
        caregivers: [],
        emergencyAutoNotify: false
      }));
    }
  }

  _readJSON(key, fallback) {
    if (Object.prototype.hasOwnProperty.call(this._cache, key)) {
      return this._cache[key];
    }
    try {
      const raw = localStorage.getItem(key);
      const parsed = raw ? JSON.parse(raw) : fallback;
      this._cache[key] = parsed;
      return parsed;
    } catch (e) {
      return fallback;
    }
  }

  _writeJSON(key, value) {
    this._cache[key] = value;
    localStorage.setItem(key, JSON.stringify(value));
  }

  // Pull user's private cloud collections once per authenticated session
  async syncFromCloud(force = false) {
    const fb = window.firebaseService;
    const user = window.authManager ? window.authManager.getUser() : null;
    if (!fb || !fb.isInitialized || !user || user.mode !== 'firebase') {
      return false;
    }
    if (!force && this._cloudSyncedForUid === user.uid) {
      return false;
    }

    try {
      const [cloudRes, cloudSch, cloudHist, cloudAppts] = await Promise.all([
        fb.fetchCollection('residents', user.uid),
        fb.fetchCollection('schedules', user.uid),
        fb.fetchCollection('history', user.uid),
        fb.fetchCollection('appointments', user.uid)
      ]);

      if (Array.isArray(cloudRes) && cloudRes.length > 0) {
        this._writeJSON(this.residentsKey, this._mergeById(this.getResidents(), cloudRes));
      }
      if (Array.isArray(cloudSch) && cloudSch.length > 0) {
        this._writeJSON(this.schedulesKey, this._mergeById(this.getSchedules(), cloudSch));
      }
      if (Array.isArray(cloudHist) && cloudHist.length > 0) {
        const mergedHist = this._mergeById(this.getHistory(), cloudHist)
          .sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''))
          .slice(0, 500);
        this._writeJSON(this.historyKey, mergedHist);
      }
      if (Array.isArray(cloudAppts) && cloudAppts.length > 0) {
        this._writeJSON(this.appointmentsKey, this._mergeById(this.getAppointments(), cloudAppts));
      }

      this._cloudSyncedForUid = user.uid;
      fb.updateUserStats({ remindersCount: this.getSchedules().length });
      return true;
    } catch (e) {
      console.warn('Cloud pull error:', e);
      return false;
    }
  }

  _mergeById(localArr, cloudArr) {
    const map = new Map();
    localArr.forEach(item => { if (item && item.id) map.set(item.id, item); });
    cloudArr.forEach(item => {
      if (!item || !item.id) return;
      const existing = map.get(item.id);
      if (!existing || (item.updatedAt || '') >= (existing.updatedAt || '')) {
        map.set(item.id, item);
      }
    });
    return Array.from(map.values());
  }

  hasLegacyData() {
    if (this.namespace === 'legacy') return false;
    try {
      const r = JSON.parse(localStorage.getItem('smartmed_residents') || '[]');
      const s = JSON.parse(localStorage.getItem('smartmed_schedules') || '[]');
      return r.length > 0 || s.length > 0;
    } catch (e) {
      return false;
    }
  }

  importLegacyDataToCurrentUser() {
    if (this.namespace === 'legacy') return false;
    try {
      const r = JSON.parse(localStorage.getItem('smartmed_residents') || '[]');
      const s = JSON.parse(localStorage.getItem('smartmed_schedules') || '[]');
      const h = JSON.parse(localStorage.getItem('smartmed_history') || '[]');
      if (r.length) this._writeJSON(this.residentsKey, this._mergeById(this.getResidents(), r));
      if (s.length) this._writeJSON(this.schedulesKey, this._mergeById(this.getSchedules(), s));
      if (h.length) this._writeJSON(this.historyKey, this._mergeById(this.getHistory(), h).slice(0, 500));
      return true;
    } catch (e) {
      return false;
    }
  }

  // --- RESIDENTS CRUD ---
  getResidents() {
    return this._readJSON(this.residentsKey, []);
  }

  getResidentById(id) {
    return this.getResidents().find(r => r.id === id) || null;
  }

  saveResident(resident) {
    const residents = [...this.getResidents()];
    const residentId = resident.id || 'res_' + Date.now();
    const now = new Date().toISOString();
    const existingIdx = residents.findIndex(r => r.id === residentId);

    const cleanResident = {
      ...resident,
      id: residentId,
      updatedAt: now
    };

    if (existingIdx >= 0) {
      residents[existingIdx] = { ...residents[existingIdx], ...cleanResident };
    } else {
      cleanResident.createdAt = now;
      residents.push(cleanResident);
    }

    this._writeJSON(this.residentsKey, residents);

    if (window.firebaseService) {
      window.firebaseService.syncDocument('residents', residentId, cleanResident);
    }
    return cleanResident;
  }

  deleteResident(residentId) {
    const residents = this.getResidents().filter(r => r.id !== residentId);
    this._writeJSON(this.residentsKey, residents);

    const schedules = this.getSchedules();
    const removedSchedules = schedules.filter(s => s.residentId === residentId);
    this._writeJSON(this.schedulesKey, schedules.filter(s => s.residentId !== residentId));

    if (window.firebaseService) {
      window.firebaseService.deleteDocument('residents', residentId);
      removedSchedules.forEach(s => window.firebaseService.deleteDocument('schedules', s.id));
    }
  }

  // --- SCHEDULES CRUD ---
  getSchedules() {
    return this._readJSON(this.schedulesKey, []);
  }

  getScheduleById(id) {
    return this.getSchedules().find(s => s.id === id) || null;
  }

  saveSchedule(schedule) {
    const schedules = [...this.getSchedules()];
    const scheduleId = schedule.id || 'sch_' + Date.now();
    const now = new Date().toISOString();
    const existingIdx = schedules.findIndex(s => s.id === scheduleId);

    const cleanSchedule = {
      ...schedule,
      id: scheduleId,
      updatedAt: now
    };

    if (existingIdx >= 0) {
      schedules[existingIdx] = { ...schedules[existingIdx], ...cleanSchedule };
    } else {
      cleanSchedule.createdAt = now;
      schedules.push(cleanSchedule);
    }
    this._writeJSON(this.schedulesKey, schedules);

    if (window.firebaseService) {
      window.firebaseService.syncDocument('schedules', scheduleId, cleanSchedule);
      window.firebaseService.updateUserStats({ remindersCount: schedules.length });
    }
    return cleanSchedule;
  }

  deleteSchedule(scheduleId) {
    const schedules = this.getSchedules().filter(s => s.id !== scheduleId);
    this._writeJSON(this.schedulesKey, schedules);

    if (window.firebaseService) {
      window.firebaseService.deleteDocument('schedules', scheduleId);
      window.firebaseService.updateUserStats({ remindersCount: schedules.length });
    }
  }

  // --- ADHERENCE HISTORY & STOCK TRACKING ---
  getHistory() {
    return this._readJSON(this.historyKey, []);
  }

  recordDoseAction({ scheduleId, residentId, medicineName, scheduledTime, action, note = '', timestamp = new Date().toISOString() }) {
    const history = [...this.getHistory()];
    const logItem = {
      id: 'log_' + Date.now() + '_' + Math.random().toString(36).slice(2, 5),
      scheduleId,
      residentId,
      medicineName,
      scheduledTime,
      action, // 'taken', 'snoozed', 'missed', 'dismissed'
      note,
      timestamp
    };
    history.unshift(logItem);
    this._writeJSON(this.historyKey, history.slice(0, 500));

    // Auto-decrement medicine stock count when dose is marked taken (if stock tracking enabled)
    if (action === 'taken' && scheduleId) {
      const sch = this.getScheduleById(scheduleId);
      if (sch && typeof sch.stockCount === 'number' && sch.stockCount > 0) {
        this.saveSchedule({ ...sch, stockCount: sch.stockCount - 1 });
      }
    }

    if (window.firebaseService) {
      window.firebaseService.syncDocument('history', logItem.id, logItem);
    }
    return logItem;
  }

  // --- APPOINTMENTS & MODULAR CARE SETTINGS ---
  getAppointments() {
    return this._readJSON(this.appointmentsKey, []);
  }

  saveAppointment(appt) {
    const list = [...this.getAppointments()];
    const id = appt.id || 'appt_' + Date.now();
    const clean = { ...appt, id, updatedAt: new Date().toISOString() };
    const idx = list.findIndex(a => a.id === id);
    if (idx >= 0) list[idx] = clean;
    else {
      clean.createdAt = clean.updatedAt;
      list.push(clean);
    }
    list.sort((a, b) => (a.dateTime || '').localeCompare(b.dateTime || ''));
    this._writeJSON(this.appointmentsKey, list);
    if (window.firebaseService) {
      window.firebaseService.syncDocument('appointments', id, clean);
    }
    return clean;
  }

  deleteAppointment(id) {
    const list = this.getAppointments().filter(a => a.id !== id);
    this._writeJSON(this.appointmentsKey, list);
    if (window.firebaseService) {
      window.firebaseService.deleteDocument('appointments', id);
    }
  }

  getCareSettings() {
    return this._readJSON(this.careSettingsKey, {
      elderlyMode: false,
      caregivers: [],
      emergencyAutoNotify: false
    });
  }

  saveCareSettings(updates) {
    const merged = { ...this.getCareSettings(), ...updates, updatedAt: new Date().toISOString() };
    this._writeJSON(this.careSettingsKey, merged);
    if (window.firebaseService) {
      window.firebaseService.syncDocument('careSettings', 'preferences', merged);
    }
    return merged;
  }

  // --- FIRED ALARMS TRACKING (PREVENT DUPLICATES) ---
  isAlarmFired(uniqueKey) {
    const fired = this._readJSON(this.firedAlarmsKey, {});
    return !!fired[uniqueKey];
  }

  markAlarmFired(uniqueKey) {
    try {
      const fired = { ...this._readJSON(this.firedAlarmsKey, {}) };
      fired[uniqueKey] = { timestamp: Date.now() };
      const cutoff = Date.now() - 3 * 24 * 60 * 60 * 1000;
      Object.keys(fired).forEach(k => {
        if (fired[k].timestamp < cutoff) delete fired[k];
      });
      this._writeJSON(this.firedAlarmsKey, fired);
    } catch (e) {
      console.warn('Error saving fired alarms:', e);
    }
  }

  // --- ADHERENCE STATS (TODAY, 7-DAY, 30-DAY) ---
  _localDateFromISO(isoStr) {
    if (!isoStr) return '';
    try {
      const d = new Date(isoStr);
      if (isNaN(d.getTime())) return isoStr.slice(0, 10);
      return window.smartUtils ? window.smartUtils.getLocalDateStr(d) : isoStr.slice(0, 10);
    } catch (e) {
      return isoStr.slice(0, 10);
    }
  }

  getAdherenceStats(days = 1) {
    const history = this.getHistory();
    const now = new Date();
    const todayStr = window.smartUtils ? window.smartUtils.getLocalDateStr(now) : now.toISOString().slice(0, 10);

    let filtered;
    if (days === 1) {
      filtered = history.filter(h => this._localDateFromISO(h.timestamp) === todayStr);
    } else {
      const cutoffDate = new Date(now);
      cutoffDate.setDate(cutoffDate.getDate() - (days - 1));
      const cutoffStr = window.smartUtils ? window.smartUtils.getLocalDateStr(cutoffDate) : cutoffDate.toISOString().slice(0, 10);
      filtered = history.filter(h => this._localDateFromISO(h.timestamp) >= cutoffStr);
    }

    const taken = filtered.filter(h => h.action === 'taken').length;
    const missed = filtered.filter(h => h.action === 'missed').length;
    const snoozed = filtered.filter(h => h.action === 'snoozed').length;
    const total = taken + missed;
    const rate = total > 0 ? Math.round((taken / total) * 100) : 100;

    return { taken, missed, snoozed, total, rate };
  }

  // --- DATABASE BACKUP & EXPORT ---
  exportBackupJSON() {
    const user = window.authManager ? window.authManager.getUser() : null;
    const payload = {
      app: 'SmartMed Care',
      schemaVersion: 2,
      exportedAt: new Date().toISOString(),
      account: user ? { uid: user.uid, displayName: user.displayName, email: user.email } : null,
      residents: this.getResidents(),
      schedules: this.getSchedules(),
      history: this.getHistory(),
      appointments: this.getAppointments(),
      careSettings: this.getCareSettings()
    };
    return JSON.stringify(payload, null, 2);
  }

  importBackupJSON(jsonString) {
    const parsed = JSON.parse(jsonString);
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.residents) || !Array.isArray(parsed.schedules)) {
      throw new Error('Invalid SmartMed Care backup format.');
    }
    this._writeJSON(this.residentsKey, parsed.residents);
    this._writeJSON(this.schedulesKey, parsed.schedules);
    if (Array.isArray(parsed.history)) {
      this._writeJSON(this.historyKey, parsed.history.slice(0, 500));
    }
    if (Array.isArray(parsed.appointments)) {
      this._writeJSON(this.appointmentsKey, parsed.appointments);
    }
    if (parsed.careSettings && typeof parsed.careSettings === 'object') {
      this._writeJSON(this.careSettingsKey, parsed.careSettings);
    }
    return {
      residents: parsed.residents.length,
      schedules: parsed.schedules.length,
      history: Array.isArray(parsed.history) ? parsed.history.length : 0
    };
  }

  exportHistoryCSV() {
    const history = this.getHistory();
    const residents = this.getResidents();
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = [['Timestamp', 'Resident', 'Medicine', 'Scheduled Time', 'Action', 'Notes'].map(esc).join(',')];
    history.forEach(item => {
      const res = residents.find(r => r.id === item.residentId);
      rows.push([
        item.timestamp,
        res ? res.name : 'Resident',
        item.medicineName,
        item.scheduledTime,
        item.action,
        item.note || ''
      ].map(esc).join(','));
    });
    return rows.join('\n');
  }

  // --- SAMPLE DEMO DATA FOR OLD-AGE HOMES ---
  loadSampleDemoData() {
    const sampleResidents = [
      {
        id: 'res_patil',
        name: 'Ramesh Patil',
        room: 'Room 104-A',
        age: 76,
        gender: 'male',
        emergency: '+91 98450 12345 (Son - Vijay)',
        notes: 'Type-2 Diabetes, Mild Hypertension. Needs reminders in Kannada.'
      },
      {
        id: 'res_dsouza',
        name: "Mary D'Souza",
        room: 'Room 102-B',
        age: 81,
        gender: 'female',
        emergency: '+91 94481 98765 (Daughter - Clara)',
        notes: 'Osteoarthritis, Glaucoma - Eye drops require caregiver assistance.'
      },
      {
        id: 'res_fatima',
        name: 'Fatima Bi',
        room: 'Room 108-A',
        age: 79,
        gender: 'female',
        emergency: '+91 97412 34567 (Grandson - Imran)',
        notes: 'Post Cardiac Bypass care, Blood thinner regimen. Strictly after meals.'
      },
      {
        id: 'res_shenoy',
        name: 'Ananth Shenoy',
        room: 'Room 105-C',
        age: 73,
        gender: 'male',
        emergency: '+91 98801 11223 (Sister - Geetha)',
        notes: 'Parkinsonian tremor, Vitamin B12 deficiency. Needs warm water.'
      }
    ];

    const now = new Date();
    const todayStr = window.smartUtils ? window.smartUtils.getLocalDateStr(now) : now.toISOString().slice(0, 10);
    const futureDate = new Date(now);
    futureDate.setDate(futureDate.getDate() + 90);
    const futureStr = window.smartUtils ? window.smartUtils.getLocalDateStr(futureDate) : futureDate.toISOString().slice(0, 10);

    const pad = (n) => (n < 10 ? '0' + n : n);
    const upcomingM = (now.getMinutes() + 5) % 60;
    const upcomingH = now.getMinutes() + 5 >= 60 ? (now.getHours() + 1) % 24 : now.getHours();
    const testUpcomingTime = `${pad(upcomingH)}:${pad(upcomingM)}`;

    const expSoon = new Date(now);
    expSoon.setDate(expSoon.getDate() + 18);
    const expSoonStr = window.smartUtils ? window.smartUtils.getLocalDateStr(expSoon) : expSoon.toISOString().slice(0, 10);

    const sampleSchedules = [
      {
        id: 'sch_metformin',
        residentId: 'res_patil',
        residentName: 'Ramesh Patil',
        medicineName: 'Metformin Hydrochloride',
        dosage: '500 mg (1 tablet)',
        instructions: 'instAfterFood',
        customInstructions: '',
        startDate: todayStr,
        endDate: futureStr,
        times: ['08:30', '20:30', testUpcomingTime],
        days: ['all'],
        stockCount: 24,
        lowStockThreshold: 10,
        expiryDate: futureStr
      },
      {
        id: 'sch_amlodipine',
        residentId: 'res_patil',
        residentName: 'Ramesh Patil',
        medicineName: 'Amlodipine Besylate',
        dosage: '5 mg (1 tablet)',
        instructions: 'instWarmWater',
        customInstructions: '',
        startDate: todayStr,
        endDate: futureStr,
        times: ['09:00'],
        days: ['all'],
        stockCount: 6,
        lowStockThreshold: 8,
        expiryDate: expSoonStr
      },
      {
        id: 'sch_eyedrops',
        residentId: 'res_dsouza',
        residentName: "Mary D'Souza",
        medicineName: 'Timolol Eye Drops 0.5%',
        dosage: '2 drops in left eye',
        instructions: 'instBedtime',
        customInstructions: 'Wipe eyelid gently before administering',
        startDate: todayStr,
        endDate: futureStr,
        times: ['21:00'],
        days: ['all'],
        stockCount: 15,
        lowStockThreshold: 5,
        expiryDate: futureStr
      },
      {
        id: 'sch_calcium',
        residentId: 'res_dsouza',
        residentName: "Mary D'Souza",
        medicineName: 'Shelcal 500 (Calcium + Vit D3)',
        dosage: '1 tablet',
        instructions: 'instAfterFood',
        customInstructions: '',
        startDate: todayStr,
        endDate: futureStr,
        times: ['13:30'],
        days: ['all'],
        stockCount: 30,
        lowStockThreshold: 7,
        expiryDate: futureStr
      },
      {
        id: 'sch_ecosprin',
        residentId: 'res_fatima',
        residentName: 'Fatima Bi',
        medicineName: 'Ecosprin AV 75',
        dosage: '75 mg (1 capsule)',
        instructions: 'instAfterFood',
        customInstructions: 'Do not take on empty stomach',
        startDate: todayStr,
        endDate: futureStr,
        times: ['20:00'],
        days: ['all'],
        stockCount: 18,
        lowStockThreshold: 7,
        expiryDate: futureStr
      },
      {
        id: 'sch_levodopa',
        residentId: 'res_shenoy',
        residentName: 'Ananth Shenoy',
        medicineName: 'Syndopa Plus (Levodopa & Carbidopa)',
        dosage: '100mg / 25mg (Half tablet)',
        instructions: 'instBeforeFood',
        customInstructions: 'Take 30 minutes before meal with plenty of water',
        startDate: todayStr,
        endDate: futureStr,
        times: ['08:00', '14:00', '20:00'],
        days: ['all'],
        stockCount: 42,
        lowStockThreshold: 10,
        expiryDate: futureStr
      }
    ];

    const yest = new Date(now);
    yest.setDate(yest.getDate() - 1);
    const yestStr = window.smartUtils ? window.smartUtils.getLocalDateStr(yest) : yest.toISOString().slice(0, 10);

    const sampleHistory = [
      {
        id: 'log_seed_1',
        scheduleId: 'sch_amlodipine',
        residentId: 'res_patil',
        medicineName: 'Amlodipine Besylate',
        scheduledTime: '09:00',
        action: 'taken',
        note: 'Administered by Caregiver Geetha',
        timestamp: `${todayStr}T09:02:15`
      },
      {
        id: 'log_seed_2',
        scheduleId: 'sch_levodopa',
        residentId: 'res_shenoy',
        medicineName: 'Syndopa Plus (Levodopa & Carbidopa)',
        scheduledTime: '08:00',
        action: 'taken',
        note: 'Assisted by Caregiver Ramesh',
        timestamp: `${todayStr}T08:04:10`
      },
      {
        id: 'log_seed_3',
        scheduleId: 'sch_ecosprin',
        residentId: 'res_fatima',
        medicineName: 'Ecosprin AV 75',
        scheduledTime: '20:00',
        action: 'missed',
        note: 'Resident resting - follow up needed',
        timestamp: `${yestStr}T20:45:00`
      },
      {
        id: 'log_seed_4',
        scheduleId: 'sch_metformin',
        residentId: 'res_patil',
        medicineName: 'Metformin Hydrochloride',
        scheduledTime: '08:30',
        action: 'taken',
        note: 'After breakfast',
        timestamp: `${yestStr}T08:35:00`
      }
    ];

    const nextWeek = new Date(now);
    nextWeek.setDate(nextWeek.getDate() + 4);
    const nextWeekStr = window.smartUtils ? window.smartUtils.getLocalDateStr(nextWeek) : nextWeek.toISOString().slice(0, 10);

    const sampleAppointments = [
      {
        id: 'appt_seed_1',
        residentId: 'res_fatima',
        residentName: 'Fatima Bi',
        doctorName: 'Dr. Kavitha Rao (Cardiologist)',
        clinic: 'KMC Specialty Clinic',
        dateTime: `${nextWeekStr}T10:30`,
        notes: 'Routine post-bypass ECG & blood thinner review'
      }
    ];

    this._writeJSON(this.residentsKey, sampleResidents);
    this._writeJSON(this.schedulesKey, sampleSchedules);
    this._writeJSON(this.historyKey, sampleHistory);
    this._writeJSON(this.appointmentsKey, sampleAppointments);

    return { residents: sampleResidents, schedules: sampleSchedules };
  }
}

window.storageManager = new StorageManager();
