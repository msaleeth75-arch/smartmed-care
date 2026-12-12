/**
 * SmartMed Care - Weekly & Monthly Reports + Pure SVG Charts (Lazy-Loaded)
 * Zero external charting libraries. Includes CSV, JSON backup, and Print/PDF report export.
 */

class SmartMedReports {
  _getDailySeries(history, daysCount) {
    const series = [];
    const now = new Date();
    for (let i = daysCount - 1; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(d.getDate() - i);
      const dateStr = window.smartUtils.getLocalDateStr(d);
      const dayLogs = history.filter(h => {
        const ld = window.storageManager._localDateFromISO(h.timestamp);
        return ld === dateStr;
      });
      const taken = dayLogs.filter(l => l.action === 'taken').length;
      const missed = dayLogs.filter(l => l.action === 'missed').length;
      const total = taken + missed;
      const rate = total > 0 ? Math.round((taken / total) * 100) : null;
      series.push({
        date: dateStr,
        label: `${d.getDate()}/${d.getMonth() + 1}`,
        taken,
        missed,
        rate
      });
    }
    return series;
  }

  _buildWeeklyBarSVG(series) {
    const w = 520;
    const h = 160;
    const padX = 24;
    const barW = 42;
    const gap = (w - padX * 2 - barW * series.length) / Math.max(1, series.length - 1);

    const bars = series.map((d, idx) => {
      const x = padX + idx * (barW + gap);
      const pct = d.rate === null ? 0 : d.rate;
      const barH = Math.max(4, Math.round((pct / 100) * 105));
      const y = 122 - barH;
      const fill = d.rate === null ? 'var(--slate-300)' : (pct >= 80 ? 'var(--success)' : pct >= 50 ? 'var(--warning)' : 'var(--danger)');
      return `
        <g>
          <rect x="${x}" y="${y}" width="${barW}" height="${barH}" rx="8" fill="${fill}" opacity="0.9">
            <title>${d.date}: ${d.rate === null ? 'No logs' : d.rate + '%'} (${d.taken} taken, ${d.missed} missed)</title>
          </rect>
          <text x="${x + barW / 2}" y="${y - 6}" text-anchor="middle" font-size="11" font-weight="700" fill="currentColor">
            ${d.rate === null ? '—' : d.rate + '%'}
          </text>
          <text x="${x + barW / 2}" y="144" text-anchor="middle" font-size="11" fill="var(--slate-600)">
            ${d.label}
          </text>
        </g>
      `;
    }).join('');

    return `<svg viewBox="0 0 ${w} ${h}" class="report-svg-chart" role="img" aria-label="7-day adherence chart">${bars}</svg>`;
  }

  renderReportsInto(statsContainerId) {
    const el = document.getElementById(statsContainerId);
    if (!el) return;

    const esc = window.smartUtils.escapeHTML;
    const history = window.storageManager.getHistory();
    const residents = window.storageManager.getResidents();
    const todayStats = window.storageManager.getAdherenceStats(1);
    const weekStats = window.storageManager.getAdherenceStats(7);
    const monthStats = window.storageManager.getAdherenceStats(30);
    const weekSeries = this._getDailySeries(history, 7);
    const monthSeries = this._getDailySeries(history, 30);

    el.innerHTML = `
      <div class="reports-toolbar">
        <div class="kpi-grid" style="flex: 1;">
          <div class="stats-card glass-card">
            <div class="stat-number">${todayStats.rate}%</div>
            <div class="stat-label">Today Adherence (${todayStats.taken}/${todayStats.total || 0})</div>
          </div>
          <div class="stats-card glass-card">
            <div class="stat-number stat-green">${weekStats.rate}%</div>
            <div class="stat-label">7-Day Weekly (${weekStats.taken} taken, ${weekStats.missed} missed)</div>
          </div>
          <div class="stats-card glass-card">
            <div class="stat-number" style="color: var(--primary);">${monthStats.rate}%</div>
            <div class="stat-label">30-Day Monthly (${monthStats.taken} taken, ${monthStats.missed} missed)</div>
          </div>
        </div>
      </div>

      <div class="ai-grid" style="margin-bottom: 18px;">
        <div class="guide-card glass-card" style="margin-top: 0;">
          <div class="card-flex-head">
            <h3>📊 Weekly Adherence (Last 7 Days)</h3>
          </div>
          ${this._buildWeeklyBarSVG(weekSeries)}
        </div>

        <div class="guide-card glass-card" style="margin-top: 0;">
          <h3>📅 Monthly Adherence Heatmap (30 Days)</h3>
          <div class="month-heatmap">
            ${monthSeries.map(d => {
              const cls = d.rate === null ? 'hm-empty' : (d.rate >= 85 ? 'hm-high' : d.rate >= 50 ? 'hm-mid' : 'hm-low');
              return `<div class="hm-cell ${cls}" title="${esc(d.date)}: ${d.rate === null ? 'No logged doses' : d.rate + '%'}">${d.date.slice(8)}</div>`;
            }).join('')}
          </div>
          <div class="heatmap-legend">
            <span><i class="hm-dot hm-high"></i> ≥85%</span>
            <span><i class="hm-dot hm-mid"></i> 50–84%</span>
            <span><i class="hm-dot hm-low"></i> &lt;50%</span>
            <span><i class="hm-dot hm-empty"></i> No logs</span>
          </div>
        </div>
      </div>

      <div class="guide-card glass-card" style="margin-top: 0; margin-bottom: 18px;">
        <div class="card-flex-head">
          <h3>📁 Export & Printable PDF Reports</h3>
          <div class="export-btn-group">
            <button type="button" class="btn btn-outline btn-sm" id="btn-export-csv">⬇️ Export CSV</button>
            <button type="button" class="btn btn-outline btn-sm" id="btn-export-json">💾 Backup JSON</button>
            <button type="button" class="btn btn-primary btn-sm" id="btn-print-pdf">🖨️ Print / Save PDF</button>
          </div>
        </div>
        <div class="resident-report-pills">
          ${residents.map(r => {
            const rLogs = history.filter(h => h.residentId === r.id);
            const rTaken = rLogs.filter(h => h.action === 'taken').length;
            const rMissed = rLogs.filter(h => h.action === 'missed').length;
            const rTotal = rTaken + rMissed;
            const rRate = rTotal > 0 ? Math.round((rTaken / rTotal) * 100) : 100;
            return `<span class="chip-item"><strong>${esc(r.name)}:</strong> ${rRate}% (${rTaken} taken, ${rMissed} missed)</span>`;
          }).join('') || '<span class="muted-text">Add residents to see per-resident adherence.</span>'}
        </div>
      </div>
    `;

    document.getElementById('btn-export-csv').onclick = () => {
      const csv = window.storageManager.exportHistoryCSV();
      this._downloadFile(csv, `smartmed-adherence-${window.smartUtils.getLocalDateStr()}.csv`, 'text/csv');
      window.smartUtils.showToast('Adherence CSV downloaded.', 'success');
    };

    document.getElementById('btn-export-json').onclick = () => {
      const json = window.storageManager.exportBackupJSON();
      this._downloadFile(json, `smartmed-backup-${window.smartUtils.getLocalDateStr()}.json`, 'application/json');
      window.smartUtils.showToast('Full database backup JSON downloaded.', 'success');
    };

    document.getElementById('btn-print-pdf').onclick = () => {
      window.print();
    };
  }

  _downloadFile(content, filename, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }
}

window.smartReports = new SmartMedReports();
