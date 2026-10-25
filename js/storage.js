/**
 * SmartMed Care - Local Storage & Data Management Layer
 * Handles resident records, medicine schedules, adherence logs, and sample demo datasets.
 */

class StorageManager {
  constructor() {
    this.residentsKey = 'smartmed_residents';
    this.schedulesKey = 'smartmed_schedules';
    this.historyKey = 'smartmed_history';
    this.firedAlarmsKey = 'smartmed_fired_alarms';

    this.initDefaults();
  }

  initDefaults() {
    if (!localStorage.getItem(this.residentsKey)) {
      localStorage.setItem(this.residentsKey, JSON.stringify([]));
    }
    if (!localStorage.getItem(this.schedulesKey)) {
      localStorage.setItem(this.schedulesKey, JSON.stringify([]));
    }
    if (!localStorage.getItem(this.historyKey)) {
      localStorage.setItem(this.historyKey, JSON.stringify([]));
    }
  }

  // --- RESIDENTS CRUD ---
  getResidents() {
    try {
      return JSON.parse(localStorage.getItem(this.residentsKey) || '[]');
    } catch (e) {
      return [];
    }
  }

  getResidentById(id) {
    return this.getResidents().find(r => r.id === id) || null;
  }

  saveResident(resident) {
    const residents = this.getResidents();
    const existingIdx = residents.findIndex(r => r.id === resident.id);
    if (existingIdx >= 0) {
      residents[existingIdx] = { ...residents[existingIdx], ...resident, updatedAt: new Date().toISOString() };
    } else {
      residents.push({
        ...resident,
        id: resident.id || 'res_' + Date.now(),
        createdAt: new Date().toISOString()
      });
    }
    localStorage.setItem(this.residentsKey, JSON.stringify(residents));

    if (window.firebaseService) {
      window.firebaseService.syncDocument('residents', resident.id, resident);
    }
    return resident;
  }

  deleteResident(residentId) {
    let residents = this.getResidents().filter(r => r.id !== residentId);
    localStorage.setItem(this.residentsKey, JSON.stringify(residents));

    // Also delete associated schedules
    let schedules = this.getSchedules().filter(s => s.residentId !== residentId);
    localStorage.setItem(this.schedulesKey, JSON.stringify(schedules));
  }

  // --- SCHEDULES CRUD ---
  getSchedules() {
    try {
      return JSON.parse(localStorage.getItem(this.schedulesKey) || '[]');
    } catch (e) {
      return [];
    }
  }

  getScheduleById(id) {
    return this.getSchedules().find(s => s.id === id) || null;
  }

  saveSchedule(schedule) {
    const schedules = this.getSchedules();
    const existingIdx = schedules.findIndex(s => s.id === schedule.id);
    const scheduleId = schedule.id || 'sch_' + Date.now();
    const cleanSchedule = {
      ...schedule,
      id: scheduleId,
      updatedAt: new Date().toISOString()
    };

    if (existingIdx >= 0) {
      schedules[existingIdx] = cleanSchedule;
    } else {
      cleanSchedule.createdAt = new Date().toISOString();
      schedules.push(cleanSchedule);
    }
    localStorage.setItem(this.schedulesKey, JSON.stringify(schedules));

    if (window.firebaseService) {
      window.firebaseService.syncDocument('schedules', scheduleId, cleanSchedule);
    }
    return cleanSchedule;
  }

  deleteSchedule(scheduleId) {
    let schedules = this.getSchedules().filter(s => s.id !== scheduleId);
    localStorage.setItem(this.schedulesKey, JSON.stringify(schedules));
  }

  // --- ADHERENCE HISTORY & LOGS ---
  getHistory() {
    try {
      return JSON.parse(localStorage.getItem(this.historyKey) || '[]');
    } catch (e) {
      return [];
    }
  }

  recordDoseAction({ scheduleId, residentId, medicineName, scheduledTime, action, note = '', timestamp = new Date().toISOString() }) {
    const history = this.getHistory();
    const logItem = {
      id: 'log_' + Date.now(),
      scheduleId,
      residentId,
      medicineName,
      scheduledTime,
      action, // 'taken', 'snoozed', 'missed', 'dismissed'
      note,
      timestamp
    };
    history.unshift(logItem); // newest first
    localStorage.setItem(this.historyKey, JSON.stringify(history.slice(0, 500))); // keep latest 500 records

    if (window.firebaseService) {
      window.firebaseService.syncDocument('history', logItem.id, logItem);
    }
    return logItem;
  }

  // --- FIRED ALARMS TRACKING (PREVENT DUPLICATES) ---
  isAlarmFired(uniqueKey) {
    try {
      const fired = JSON.parse(localStorage.getItem(this.firedAlarmsKey) || '{}');
      return !!fired[uniqueKey];
    } catch (e) {
      return false;
    }
  }

  markAlarmFired(uniqueKey) {
    try {
      const fired = JSON.parse(localStorage.getItem(this.firedAlarmsKey) || '{}');
      fired[uniqueKey] = { timestamp: Date.now() };

      // Prune entries older than 3 days to keep storage clean
      const cutoff = Date.now() - 3 * 24 * 60 * 60 * 1000;
      Object.keys(fired).forEach(k => {
        if (fired[k].timestamp < cutoff) delete fired[k];
      });

      localStorage.setItem(this.firedAlarmsKey, JSON.stringify(fired));
    } catch (e) {
      console.warn('Error saving fired alarms:', e);
    }
  }

  // Calculate compliance / adherence rate
  getAdherenceStats() {
    const history = this.getHistory();
    const today = new Date().toISOString().slice(0, 10);
    const todayLogs = history.filter(h => h.timestamp.startsWith(today));

    const taken = todayLogs.filter(h => h.action === 'taken').length;
    const missed = todayLogs.filter(h => h.action === 'missed').length;
    const total = taken + missed;
    const rate = total > 0 ? Math.round((taken / total) * 100) : 100;

    return { taken, missed, total, rate };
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

    const todayStr = new Date().toISOString().slice(0, 10);
    const futureDate = new Date();
    futureDate.setDate(futureDate.getDate() + 90);
    const futureStr = futureDate.toISOString().slice(0, 10);

    // Current time helper to make sure there's at least one dose due very soon or recently for testing
    const now = new Date();
    const pad = (n) => (n < 10 ? '0' + n : n);
    const currentH = now.getHours();
    const currentM = now.getMinutes();

    // Upcoming time 5 mins from now
    const upcomingM = (currentM + 5) % 60;
    const upcomingH = currentM + 5 >= 60 ? (currentH + 1) % 24 : currentH;
    const testUpcomingTime = `${pad(upcomingH)}:${pad(upcomingM)}`;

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
        days: ['all']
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
        days: ['all']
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
        days: ['all']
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
        days: ['all']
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
        days: ['all']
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
        days: ['all']
      }
    ];

    // Seed history with some realistic past doses for today
    const sampleHistory = [
      {
        id: 'log_seed_1',
        scheduleId: 'sch_amlodipine',
        residentId: 'res_patil',
        medicineName: 'Amlodipine Besylate',
        scheduledTime: '09:00',
        action: 'taken',
        note: 'Administered by Caregiver Geetha',
        timestamp: todayStr + 'T09:02:15.000Z'
      },
      {
        id: 'log_seed_2',
        scheduleId: 'sch_levodopa',
        residentId: 'res_shenoy',
        medicineName: 'Syndopa Plus (Levodopa & Carbidopa)',
        scheduledTime: '08:00',
        action: 'taken',
        note: 'Assisted by Caregiver Ramesh',
        timestamp: todayStr + 'T08:04:10.000Z'
      }
    ];

    localStorage.setItem(this.residentsKey, JSON.stringify(sampleResidents));
    localStorage.setItem(this.schedulesKey, JSON.stringify(sampleSchedules));
    localStorage.setItem(this.historyKey, JSON.stringify(sampleHistory));

    return { residents: sampleResidents, schedules: sampleSchedules };
  }
}

window.storageManager = new StorageManager();
