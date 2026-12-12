/**
 * SmartMed Care - Lightweight Client-Side AI Assistant (Lazy-Loaded)
 * Provides schedule assistance, reminder explanations, missed-dose tracking,
 * daily routine planning, smart notification suggestions, and user-data conflict checks.
 * Safety rule: Never prescribes medicines or recommends changing dosages.
 */

class SmartMedAIAssistant {
  suggestScheduleTimes(instructionKey, dosesPerDay = 1) {
    const count = Math.max(1, Math.min(4, parseInt(dosesPerDay, 10) || 1));
    const presets = {
      instEmptyStomach: ['06:30', '18:30', '12:30', '22:00'],
      instBeforeFood: ['07:30', '12:30', '19:30', '22:00'],
      instAfterFood: ['08:30', '13:30', '20:30', '22:30'],
      instWithFood: ['08:00', '13:00', '20:00', '22:00'],
      instWarmWater: ['08:00', '14:00', '20:00', '22:00'],
      instBedtime: ['21:30', '08:00', '14:00', '18:00'],
      instCustom: ['08:30', '14:30', '20:30', '23:00']
    };
    const list = presets[instructionKey] || presets.instAfterFood;
    return list.slice(0, count).sort();
  }

  explainSchedule(schedule, residentName = 'Resident') {
    const med = schedule.medicineName || 'Medicine';
    const dosage = schedule.dosage || 'scheduled dose';
    const times = (schedule.times || []).join(', ') || 'scheduled times';
    const instMap = {
      instBeforeFood: 'before meals (typically 20–30 minutes prior to eating)',
      instAfterFood: 'after meals to help comfort and absorption as entered',
      instWithFood: 'during or right with a meal',
      instWarmWater: 'with a glass of warm water',
      instBedtime: 'at bedtime before sleep',
      instEmptyStomach: 'on an empty stomach, separated from food',
      instCustom: schedule.customInstructions || 'as noted by the caregiver'
    };
    const instText = instMap[schedule.instructions] || instMap.instCustom;
    return `${residentName}'s reminder for ${med} (${dosage}) is set for ${times}, scheduled ${instText}. ` +
      `If a dose is missed, log it as Missed and follow the resident's doctor/pharmacist instructions—never double a dose without medical advice.`;
  }

  detectScheduleConflicts(schedules, residents) {
    const warnings = [];
    const byResident = new Map();
    const todayStr = window.smartUtils ? window.smartUtils.getLocalDateStr() : new Date().toISOString().slice(0, 10);

    schedules.forEach(s => {
      if (!byResident.has(s.residentId)) byResident.set(s.residentId, []);
      byResident.get(s.residentId).push(s);
    });

    byResident.forEach((resSchedules, resId) => {
      const res = residents.find(r => r.id === resId);
      const resName = res ? res.name : (resSchedules[0]?.residentName || 'Resident');

      // 1. Duplicate medicine check & close-spacing check
      const byMed = new Map();
      resSchedules.forEach(s => {
        const norm = (s.medicineName || '').trim().toLowerCase();
        if (!norm) return;
        if (!byMed.has(norm)) byMed.set(norm, []);
        byMed.get(norm).push(s);

        // Spacing check within single schedule
        const mins = (s.times || []).map(t => {
          const [h, m] = t.split(':').map(Number);
          return h * 60 + m;
        }).sort((a, b) => a - b);

        for (let i = 1; i < mins.length; i++) {
          if (mins[i] - mins[i - 1] < 180) {
            warnings.push({
              severity: 'high',
              residentName: resName,
              title: `Close Dosing Interval: ${s.medicineName}`,
              detail: `Scheduled times ${s.times[i - 1]} and ${s.times[i]} are less than 3 hours apart. Confirm this spacing with the prescriber.`
            });
          }
        }

        // Expiry & Stock check
        if (s.expiryDate && s.expiryDate < todayStr) {
          warnings.push({
            severity: 'high',
            residentName: resName,
            title: `Expired Medicine: ${s.medicineName}`,
            detail: `Entered expiry date (${s.expiryDate}) has passed. Do not administer without replacing stock.`
          });
        }
        if (typeof s.stockCount === 'number' && s.stockCount <= (s.lowStockThreshold || 5)) {
          warnings.push({
            severity: 'medium',
            residentName: resName,
            title: `Low Stock Alert: ${s.medicineName}`,
            detail: `Only ${s.stockCount} unit(s) remaining. Plan refill soon.`
          });
        }
      });

      byMed.forEach((list) => {
        if (list.length > 1) {
          warnings.push({
            severity: 'high',
            residentName: resName,
            title: `Duplicate Schedule: ${list[0].medicineName}`,
            detail: `${list.length} active schedules exist for ${list[0].medicineName} on ${resName}. Verify to avoid accidental double dosing.`
          });
        }
      });

      // 2. Conflicting meal instruction at exact same time
      const timeSlots = new Map();
      resSchedules.forEach(s => {
        (s.times || []).forEach(t => {
          if (!timeSlots.has(t)) timeSlots.set(t, []);
          timeSlots.get(t).push(s);
        });
      });

      timeSlots.forEach((slotSchedules, timeStr) => {
        const hasEmpty = slotSchedules.some(s => s.instructions === 'instEmptyStomach');
        const hasFood = slotSchedules.some(s => s.instructions === 'instAfterFood' || s.instructions === 'instWithFood');
        if (hasEmpty && hasFood) {
          warnings.push({
            severity: 'medium',
            residentName: resName,
            title: `Meal Timing Conflict at ${timeStr}`,
            detail: `Both "On Empty Stomach" and "With/After Meals" medicines are set for ${timeStr}. Consider separating by 30–60 minutes.`
          });
        }
      });
    });

    return warnings;
  }

  analyzeMissedAndNotifications(schedules, history, residents) {
    const missedLogs = history.filter(h => h.action === 'missed');
    const snoozedLogs = history.filter(h => h.action === 'snoozed');
    const suggestions = [];

    // Pattern 1: Repeated missed times
    const missedByTime = {};
    missedLogs.forEach(m => {
      const k = `${m.residentId}__${m.medicineName}__${m.scheduledTime}`;
      missedByTime[k] = (missedByTime[k] || 0) + 1;
    });
    Object.entries(missedByTime).forEach(([key, count]) => {
      const [resId, med, time] = key.split('__');
      const res = residents.find(r => r.id === resId);
      suggestions.push({
        type: 'missed',
        title: `${res ? res.name : 'Resident'} — ${med} (${time})`,
        detail: `Marked missed ${count} time(s). Consider enabling loud spoken reminders, smartwatch forwarding, or adjusting reminder visibility.`
      });
    });

    // Pattern 2: Frequent snoozing
    if (snoozedLogs.length >= 2) {
      suggestions.push({
        type: 'notification',
        title: 'Frequent Snooze Pattern Detected',
        detail: `${snoozedLogs.length} doses were snoozed recently. Shifting reminder times 10–15 minutes closer to mealtime may reduce snoozes.`
      });
    }

    // Pattern 3: Check notification permissions
    if (window.notifications && window.notifications.getPermissionStatus() !== 'granted') {
      suggestions.push({
        type: 'notification',
        title: 'Enable System Push Alerts',
        detail: 'Browser notifications are not enabled yet. Grant permission so reminders reach your phone lock screen and paired smartwatch.'
      });
    }

    if (suggestions.length === 0) {
      suggestions.push({
        type: 'ok',
        title: 'Routine Looks Consistent',
        detail: 'No recurring missed-dose clusters detected. Keep voice & smartwatch alerts active for reliable adherence.'
      });
    }

    return suggestions;
  }

  buildDailyRoutine(schedules, residents) {
    const periods = {
      morning: { label: '🌅 Morning Routine (05:00 – 11:59)', items: [] },
      afternoon: { label: '☀️ Afternoon Routine (12:00 – 16:59)', items: [] },
      evening: { label: '🌇 Evening Routine (17:00 – 20:59)', items: [] },
      night: { label: '🌙 Night Routine (21:00 – 04:59)', items: [] }
    };

    schedules.forEach(sch => {
      const res = residents.find(r => r.id === sch.residentId);
      const resName = res ? res.name : (sch.residentName || 'Resident');
      (sch.times || []).forEach(t => {
        const hour = parseInt(t.split(':')[0], 10);
        const item = { time: t, resident: resName, med: sch.medicineName, dosage: sch.dosage, inst: sch.instructions };
        if (hour >= 5 && hour < 12) periods.morning.items.push(item);
        else if (hour >= 12 && hour < 17) periods.afternoon.items.push(item);
        else if (hour >= 17 && hour < 21) periods.evening.items.push(item);
        else periods.night.items.push(item);
      });
    });

    Object.values(periods).forEach(p => p.items.sort((a, b) => a.time.localeCompare(b.time)));
    return periods;
  }

  renderView(containerId) {
    const container = document.getElementById(containerId);
    if (!container) return;

    const esc = window.smartUtils.escapeHTML;
    const schedules = window.storageManager.getSchedules();
    const residents = window.storageManager.getResidents();
    const history = window.storageManager.getHistory();

    const conflicts = this.detectScheduleConflicts(schedules, residents);
    const smartSuggestions = this.analyzeMissedAndNotifications(schedules, history, residents);
    const routine = this.buildDailyRoutine(schedules, residents);

    container.innerHTML = `
      <div class="ai-disclaimer-banner">
        <span>🛡️</span>
        <div>
          <strong>Clinical Safety Boundary:</strong> SmartMed AI assists with schedule timing, conflict checks, and routine organization using your entered data only. It <strong>never</strong> prescribes medicines or recommends changing dosages. Always consult a licensed doctor or pharmacist.
        </div>
      </div>

      <div class="ai-grid">
        <!-- Schedule Assistant Card -->
        <div class="guide-card glass-card">
          <h3>🤖 AI Schedule Helper</h3>
          <p class="muted-text">Pick meal timing and daily frequency to generate balanced reminder slots.</p>
          <div class="form-row-2" style="margin-top: 12px;">
            <div class="form-group">
              <label for="ai-helper-inst">Meal / Intake Timing</label>
              <select id="ai-helper-inst" class="form-control">
                <option value="instAfterFood">After Meals</option>
                <option value="instBeforeFood">Before Meals</option>
                <option value="instWithFood">With Meals</option>
                <option value="instEmptyStomach">On Empty Stomach</option>
                <option value="instWarmWater">With Warm Water</option>
                <option value="instBedtime">At Bedtime</option>
              </select>
            </div>
            <div class="form-group">
              <label for="ai-helper-freq">Times Per Day</label>
              <select id="ai-helper-freq" class="form-control">
                <option value="1">1 time daily</option>
                <option value="2" selected>2 times daily</option>
                <option value="3">3 times daily</option>
                <option value="4">4 times daily</option>
              </select>
            </div>
          </div>
          <button type="button" class="btn btn-primary btn-sm" id="ai-generate-times-btn">✨ Suggest Optimal Times</button>
          <div id="ai-suggested-times-output" class="ai-output-box" style="margin-top: 12px;"></div>
        </div>

        <!-- Conflict Warnings Card -->
        <div class="guide-card glass-card">
          <h3>⚠️ Schedule Conflict & Safety Scan (${conflicts.length})</h3>
          ${conflicts.length === 0
            ? `<div class="ai-ok-box">✅ No duplicate schedules, meal-timing conflicts, or expired stock detected in current entries.</div>`
            : conflicts.map(w => `
                <div class="ai-warning-item severity-${esc(w.severity)}">
                  <div class="ai-warn-head"><strong>${esc(w.title)}</strong> <span class="resident-pill">${esc(w.residentName)}</span></div>
                  <p>${esc(w.detail)}</p>
                </div>
              `).join('')
          }
        </div>
      </div>

      <div class="ai-grid" style="margin-top: 18px;">
        <!-- Smart Notification & Missed-Dose Insights -->
        <div class="guide-card glass-card">
          <h3>🔔 Smart Notification & Missed-Dose Insights</h3>
          ${smartSuggestions.map(s => `
            <div class="ai-insight-item type-${esc(s.type)}">
              <strong>${esc(s.title)}</strong>
              <p>${esc(s.detail)}</p>
            </div>
          `).join('')}
        </div>

        <!-- Reminder Explainer -->
        <div class="guide-card glass-card">
          <h3>📖 Medicine Reminder Explanation</h3>
          ${schedules.length === 0
            ? `<p class="muted-text">Add a medicine schedule to view plain-language caregiver explanations.</p>`
            : `
              <div class="form-group">
                <label for="ai-explain-select">Select a Medicine Schedule</label>
                <select id="ai-explain-select" class="form-control">
                  ${schedules.map(s => `<option value="${esc(s.id)}">${esc(s.residentName || 'Resident')} — ${esc(s.medicineName)} (${esc(s.dosage)})</option>`).join('')}
                </select>
              </div>
              <div id="ai-explain-output" class="ai-output-box"></div>
            `
          }
        </div>
      </div>

      <!-- Daily Health Routine Assistant -->
      <div class="guide-card glass-card" style="margin-top: 18px;">
        <h3>🗓️ Daily Health & Caregiver Routine Plan</h3>
        <div class="routine-grid">
          ${Object.values(routine).map(period => `
            <div class="routine-col">
              <h4>${period.label}</h4>
              ${period.items.length === 0
                ? `<p class="muted-text">No medicines in this window.</p>`
                : period.items.map(it => `
                    <div class="routine-item">
                      <span class="time-pill">⏰ ${esc(it.time)}</span>
                      <div><strong>${esc(it.med)}</strong> (${esc(it.dosage)})</div>
                      <small>${esc(it.resident)}</small>
                    </div>
                  `).join('')
              }
            </div>
          `).join('')}
        </div>
      </div>
    `;

    // Bind interactive controls
    const genBtn = document.getElementById('ai-generate-times-btn');
    const outBox = document.getElementById('ai-suggested-times-output');
    const runSuggest = () => {
      const inst = document.getElementById('ai-helper-inst').value;
      const freq = document.getElementById('ai-helper-freq').value;
      const times = this.suggestScheduleTimes(inst, freq);
      outBox.innerHTML = `
        <div><strong>Suggested Slots:</strong> ${times.map(t => `<span class="time-pill">⏰ ${esc(t)}</span>`).join(' ')}</div>
        <button type="button" class="btn btn-outline btn-sm" style="margin-top: 8px;" id="ai-apply-times-btn">Use These Times in New Schedule</button>
      `;
      document.getElementById('ai-apply-times-btn').onclick = () => {
        window.app.openScheduleModal(null, null, { times, instructions: inst });
      };
    };
    if (genBtn) {
      genBtn.onclick = runSuggest;
      runSuggest();
    }

    const explainSel = document.getElementById('ai-explain-select');
    const explainOut = document.getElementById('ai-explain-output');
    if (explainSel && explainOut) {
      const renderExplain = () => {
        const sch = schedules.find(s => s.id === explainSel.value);
        if (sch) {
          const res = residents.find(r => r.id === sch.residentId);
          explainOut.textContent = this.explainSchedule(sch, res ? res.name : sch.residentName);
        }
      };
      explainSel.onchange = renderExplain;
      renderExplain();
    }
  }
}

window.aiAssistant = new SmartMedAIAssistant();
