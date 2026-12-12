/**
 * SmartMed Care - Server-Protected Admin Console Controller
 * Enforces Firebase Auth + Firestore server-side admin verification (/admins/{uid} or custom claim).
 */

class AdminConsoleApp {
  constructor() {
    this.activeTab = 'users';
    this.data = {
      users: [],
      issues: [],
      announcements: [],
      analytics: [],
      logs: [],
      enabledLanguages: ['en', 'kn', 'hi', 'ml', 'ta', 'te', 'ur', 'ar', 'bn', 'mr', 'gu', 'pa', 'or', 'as', 'fr', 'es', 'de']
    };
    this.allLanguages = [
      { code: 'en', name: 'English' },
      { code: 'kn', name: 'Kannada (ಕನ್ನಡ)' },
      { code: 'hi', name: 'Hindi (हिन्दी)' },
      { code: 'ml', name: 'Malayalam (മലയാളം)' },
      { code: 'ta', name: 'Tamil (தமிழ்)' },
      { code: 'te', name: 'Telugu (తెలుగు)' },
      { code: 'ur', name: 'Urdu (اردو - RTL)' },
      { code: 'ar', name: 'Arabic (العربية - RTL)' },
      { code: 'bn', name: 'Bengali (বাংলা)' },
      { code: 'mr', name: 'Marathi (मराठी)' },
      { code: 'gu', name: 'Gujarati (ગુજરાતી)' },
      { code: 'pa', name: 'Punjabi (ਪੰਜਾਬੀ)' },
      { code: 'or', name: 'Odia (ଓଡ଼ିଆ)' },
      { code: 'as', name: 'Assamese (অসমীয়া)' },
      { code: 'fr', name: 'French' },
      { code: 'es', name: 'Spanish' },
      { code: 'de', name: 'German' }
    ];
  }

  async init() {
    const savedTheme = localStorage.getItem('smartmed_theme') || 'light';
    document.documentElement.setAttribute('data-theme', savedTheme);
    this.bindStaticEvents();

    const fb = window.firebaseService;
    if (!fb || !fb.isConfigured()) {
      document.getElementById('admin-setup-notice').style.display = 'block';
      return;
    }

    const ok = await fb.initialize();
    if (!ok || !fb.auth) {
      document.getElementById('admin-setup-notice').style.display = 'block';
      return;
    }

    const { onAuthStateChanged, signOut } = fb.mods.auth;
    onAuthStateChanged(fb.auth, async (user) => {
      if (!user) {
        this.showLoginGate();
        return;
      }

      const isAdmin = await fb.verifyServerAdmin(user);
      if (!isAdmin) {
        await signOut(fb.auth);
        this.showLoginGate('Access denied: Your account does not have server-side administrator privileges.');
        return;
      }

      this.showDashboard(user);
      await this.loadAdminData();
    });
  }

  showLoginGate(errorMsg = '') {
    document.getElementById('admin-login-section').style.display = 'flex';
    document.getElementById('admin-dashboard-section').style.display = 'none';
    document.getElementById('admin-logout-btn').style.display = 'none';
    const errEl = document.getElementById('admin-auth-error');
    if (errorMsg) {
      errEl.textContent = errorMsg;
      errEl.style.display = 'block';
    } else {
      errEl.style.display = 'none';
    }
  }

  showDashboard(user) {
    document.getElementById('admin-login-section').style.display = 'none';
    document.getElementById('admin-dashboard-section').style.display = 'block';
    document.getElementById('admin-logout-btn').style.display = 'inline-flex';
    document.getElementById('admin-identity-badge').textContent = `Verified Admin: ${user.email || user.uid}`;
  }

  async loadAdminData() {
    const fb = window.firebaseService;
    const content = document.getElementById('admin-tab-content');
    if (content) content.innerHTML = `<div class="skeleton-card">Loading server-protected admin data...</div>`;

    try {
      const [users, issues, announcements, analytics, logs, langCfg] = await Promise.all([
        fb.adminFetchCollection('users', 'createdAt', 200).catch(() => []),
        fb.adminFetchCollection('issues', 'createdAt', 100).catch(() => []),
        fb.adminFetchCollection('announcements', 'createdAt', 50).catch(() => []),
        fb.adminFetchCollection('analytics', 'timestamp', 300).catch(() => []),
        fb.adminFetchCollection('activityLogs', 'timestamp', 100).catch(() => []),
        fb.fetchSystemLanguages()
      ]);

      this.data.users = users;
      this.data.issues = issues;
      this.data.announcements = announcements;
      this.data.analytics = analytics;
      this.data.logs = logs;
      if (langCfg && Array.isArray(langCfg.enabled)) {
        this.data.enabledLanguages = langCfg.enabled;
      }

      this.updateKPIs();
      this.renderActiveTab();
    } catch (err) {
      window.smartUtils.showToast(`Admin load error: ${err.message}`, 'error');
    }
  }

  updateKPIs() {
    const totalUsers = this.data.users.length;
    const activeUsers = this.data.users.filter(u => u.active !== false).length;
    const totalReminders = this.data.users.reduce((sum, u) => sum + (Number(u.remindersCount) || 0), 0);
    const openIssues = this.data.issues.filter(i => i.status !== 'resolved').length;

    document.getElementById('adm-kpi-users').textContent = String(totalUsers);
    document.getElementById('adm-kpi-active').textContent = String(activeUsers);
    document.getElementById('adm-kpi-reminders').textContent = String(totalReminders);
    document.getElementById('adm-kpi-issues').textContent = String(openIssues);
  }

  renderActiveTab() {
    const container = document.getElementById('admin-tab-content');
    if (!container) return;
    const esc = window.smartUtils.escapeHTML;

    if (this.activeTab === 'users') {
      container.innerHTML = `
        <div class="guide-card glass-card">
          <div class="card-flex-head">
            <h3>User Management (${this.data.users.length})</h3>
            <input type="text" id="adm-user-search" class="form-control" style="max-width: 260px;" placeholder="Filter by email or name..." />
          </div>
          <div class="table-responsive" style="margin-top: 12px;">
            <table class="history-table">
              <thead>
                <tr><th>Name</th><th>Email</th><th>Language</th><th>Reminders</th><th>Status</th><th>Action</th></tr>
              </thead>
              <tbody id="adm-users-tbody"></tbody>
            </table>
          </div>
        </div>
      `;
      const renderRows = (q = '') => {
        const tbody = document.getElementById('adm-users-tbody');
        const list = this.data.users.filter(u =>
          !q || (u.email || '').toLowerCase().includes(q) || (u.displayName || '').toLowerCase().includes(q)
        );
        tbody.innerHTML = list.map(u => {
          const isActive = u.active !== false;
          return `
            <tr>
              <td><strong>${esc(u.displayName || 'Caregiver')}</strong></td>
              <td>${esc(u.email || u.uid)}</td>
              <td>${esc(u.language || 'en')}</td>
              <td>${Number(u.remindersCount) || 0}</td>
              <td><span class="status-badge ${isActive ? 'badge-active' : 'badge-danger'}">${isActive ? 'Active' : 'Deactivated'}</span></td>
              <td>
                <button type="button" class="btn btn-sm ${isActive ? 'btn-danger-outline' : 'btn-success'}" data-toggle-user="${esc(u.uid || u.id)}" data-next-active="${!isActive}">
                  ${isActive ? 'Deactivate' : 'Activate'}
                </button>
              </td>
            </tr>
          `;
        }).join('') || `<tr><td colspan="6">No registered users found.</td></tr>`;

        tbody.querySelectorAll('[data-toggle-user]').forEach(btn => {
          btn.onclick = async () => {
            const uid = btn.getAttribute('data-toggle-user');
            const nextActive = btn.getAttribute('data-next-active') === 'true';
            await window.firebaseService.adminSetUserActive(uid, nextActive);
            window.smartUtils.showToast(`User account ${nextActive ? 'activated' : 'deactivated'}.`, 'success');
            await this.loadAdminData();
          };
        });
      };
      renderRows();
      document.getElementById('adm-user-search').oninput = (e) => renderRows(e.target.value.toLowerCase());
      return;
    }

    if (this.activeTab === 'issues') {
      container.innerHTML = `
        <div class="guide-card glass-card">
          <h3>Reported Issues (${this.data.issues.length})</h3>
          ${this.data.issues.length === 0
            ? `<p class="muted-text">No issues reported yet.</p>`
            : this.data.issues.map(iss => `
                <div class="module-row">
                  <div>
                    <strong>${esc(iss.subject)}</strong> <span class="status-badge badge-neutral">${esc(iss.category || 'general')}</span>
                    <span class="status-badge ${iss.status === 'resolved' ? 'badge-active' : 'badge-warning'}">${esc(iss.status || 'open')}</span>
                    <p style="margin: 4px 0;">${esc(iss.description)}</p>
                    <small class="muted-text">From: ${esc(iss.userEmail || iss.userId)} • ${new Date(iss.createdAt).toLocaleString()}</small>
                  </div>
                  <div style="display:flex; gap:6px;">
                    ${iss.status !== 'resolved' ? `<button class="btn btn-success btn-sm" data-resolve-issue="${esc(iss.id)}">Mark Resolved</button>` : ''}
                  </div>
                </div>
              `).join('')
          }
        </div>
      `;
      container.querySelectorAll('[data-resolve-issue]').forEach(btn => {
        btn.onclick = async () => {
          await window.firebaseService.adminUpdateIssue(btn.getAttribute('data-resolve-issue'), { status: 'resolved' });
          window.smartUtils.showToast('Issue marked resolved.', 'success');
          await this.loadAdminData();
        };
      });
      return;
    }

    if (this.activeTab === 'notifications') {
      container.innerHTML = `
        <div class="guide-card glass-card">
          <h3>Broadcast System Notification</h3>
          <form id="adm-announce-form" style="margin-bottom: 16px;">
            <div class="form-row-2">
              <div class="form-group">
                <label for="adm-ann-title">Title</label>
                <input id="adm-ann-title" class="form-control" required placeholder="e.g., Scheduled Maintenance or Care Tip" />
              </div>
              <div class="form-group">
                <label for="adm-ann-sev">Severity</label>
                <select id="adm-ann-sev" class="form-control">
                  <option value="info">Info</option>
                  <option value="warning">Warning</option>
                  <option value="ok">Success / Update</option>
                </select>
              </div>
            </div>
            <div class="form-group">
              <label for="adm-ann-msg">Message</label>
              <textarea id="adm-ann-msg" class="form-control" rows="2" required></textarea>
            </div>
            <button type="submit" class="btn btn-primary btn-sm">📢 Publish Announcement</button>
          </form>

          <h4>Published Announcements (${this.data.announcements.length})</h4>
          ${this.data.announcements.map(a => `
            <div class="module-row">
              <div>
                <strong>${esc(a.title)}</strong>
                <span class="status-badge ${a.active !== false ? 'badge-active' : 'badge-neutral'}">${a.active !== false ? 'Active' : 'Archived'}</span>
                <p>${esc(a.message)}</p>
              </div>
              <button class="btn btn-outline btn-sm" data-toggle-ann="${esc(a.id)}" data-next="${a.active === false}">
                ${a.active !== false ? 'Archive' : 'Re-activate'}
              </button>
            </div>
          `).join('') || '<p class="muted-text">No announcements published yet.</p>'}
        </div>
      `;
      document.getElementById('adm-announce-form').onsubmit = async (e) => {
        e.preventDefault();
        await window.firebaseService.adminPublishAnnouncement({
          title: window.smartUtils.sanitizeText(document.getElementById('adm-ann-title').value, 100),
          message: window.smartUtils.sanitizeText(document.getElementById('adm-ann-msg').value, 300),
          severity: document.getElementById('adm-ann-sev').value
        });
        window.smartUtils.showToast('Announcement published to users.', 'success');
        await this.loadAdminData();
      };
      container.querySelectorAll('[data-toggle-ann]').forEach(btn => {
        btn.onclick = async () => {
          await window.firebaseService.adminToggleAnnouncement(btn.getAttribute('data-toggle-ann'), btn.getAttribute('data-next') === 'true');
          await this.loadAdminData();
        };
      });
      return;
    }

    if (this.activeTab === 'analytics') {
      const langCounts = {};
      this.data.users.forEach(u => {
        const l = u.language || 'en';
        langCounts[l] = (langCounts[l] || 0) + 1;
      });
      const eventCounts = {};
      this.data.analytics.forEach(ev => {
        const d = ev.date || (ev.timestamp || '').slice(0, 10);
        if (d) eventCounts[d] = (eventCounts[d] || 0) + 1;
      });

      container.innerHTML = `
        <div class="ai-grid">
          <div class="guide-card glass-card">
            <h3>Language Distribution (Registered Users)</h3>
            ${Object.entries(langCounts).map(([code, cnt]) => `
              <div class="module-row"><span>${esc(code.toUpperCase())}</span><strong>${cnt} user(s)</strong></div>
            `).join('') || '<p class="muted-text">No user analytics yet.</p>'}
          </div>
          <div class="guide-card glass-card">
            <h3>Daily Activity Events (${this.data.analytics.length})</h3>
            ${Object.entries(eventCounts).slice(-7).map(([date, cnt]) => `
              <div class="module-row"><span>${esc(date)}</span><strong>${cnt} event(s)</strong></div>
            `).join('') || '<p class="muted-text">No daily event telemetry recorded yet.</p>'}
          </div>
        </div>
      `;
      return;
    }

    if (this.activeTab === 'languages') {
      container.innerHTML = `
        <div class="guide-card glass-card">
          <h3>Supported Languages Configuration</h3>
          <p class="muted-text" style="margin-bottom: 12px;">Select which languages appear in the user-facing language selector.</p>
          <div class="days-checkboxes" id="adm-lang-list">
            ${this.allLanguages.map(l => `
              <label class="day-chip-label">
                <input type="checkbox" value="${esc(l.code)}" ${this.data.enabledLanguages.includes(l.code) ? 'checked' : ''} />
                <span>${esc(l.name)}</span>
              </label>
            `).join('')}
          </div>
          <button type="button" class="btn btn-primary btn-sm" id="adm-save-langs-btn" style="margin-top: 14px;">Save Language Configuration</button>
        </div>
      `;
      document.getElementById('adm-save-langs-btn').onclick = async () => {
        const checked = Array.from(document.querySelectorAll('#adm-lang-list input:checked')).map(c => c.value);
        if (checked.length === 0) {
          window.smartUtils.showToast('Keep at least one language enabled.', 'warning');
          return;
        }
        await window.firebaseService.adminSaveLanguages(checked);
        window.smartUtils.showToast('Supported languages updated.', 'success');
      };
      return;
    }

    if (this.activeTab === 'health') {
      const health = window.firebaseService.getHealthStatus();
      container.innerHTML = `
        <div class="guide-card glass-card">
          <h3>System Health & Diagnostics</h3>
          <div class="module-row"><span>Firebase Firestore</span><span class="status-badge ${health.initialized ? 'badge-active' : 'badge-danger'}">${health.initialized ? 'Connected' : 'Offline'}</span></div>
          <div class="module-row"><span>Last Cloud Latency</span><strong>${health.lastLatencyMs !== null ? health.lastLatencyMs + ' ms' : 'N/A'}</strong></div>
          <div class="module-row"><span>Service Worker API</span><strong>${'serviceWorker' in navigator ? 'Supported' : 'Unsupported'}</strong></div>
          <h4 style="margin-top: 16px;">Recent Activity Logs (${this.data.logs.length})</h4>
          <div class="table-responsive" style="margin-top: 8px;">
            <table class="history-table">
              <thead><tr><th>Time</th><th>User</th><th>Action</th><th>Details</th></tr></thead>
              <tbody>
                ${this.data.logs.slice(0, 40).map(l => `
                  <tr>
                    <td>${esc(new Date(l.timestamp).toLocaleString())}</td>
                    <td>${esc(l.userId)}</td>
                    <td><code>${esc(l.action)}</code></td>
                    <td>${esc(l.details || '')}</td>
                  </tr>
                `).join('') || '<tr><td colspan="4">No activity logs recorded yet.</td></tr>'}
              </tbody>
            </table>
          </div>
        </div>
      `;
    }
  }

  bindStaticEvents() {
    document.getElementById('admin-theme-toggle').onclick = () => {
      const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', next);
      localStorage.setItem('smartmed_theme', next);
    };

    document.getElementById('admin-logout-btn').onclick = async () => {
      if (window.firebaseService && window.firebaseService.auth) {
        await window.firebaseService.mods.auth.signOut(window.firebaseService.auth);
      }
      this.showLoginGate();
    };

    document.getElementById('admin-refresh-btn').onclick = () => this.loadAdminData();

    document.querySelectorAll('.admin-tab').forEach(btn => {
      btn.onclick = () => {
        document.querySelectorAll('.admin-tab').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        this.activeTab = btn.getAttribute('data-adm-tab');
        this.renderActiveTab();
      };
    });

    document.getElementById('admin-login-form').onsubmit = async (e) => {
      e.preventDefault();
      const fb = window.firebaseService;
      if (!fb.isInitialized) {
        this.showLoginGate('Configure Firebase first.');
        return;
      }
      try {
        const { signInWithEmailAndPassword } = fb.mods.auth;
        await signInWithEmailAndPassword(
          fb.auth,
          document.getElementById('admin-email').value.trim(),
          document.getElementById('admin-password').value
        );
      } catch (err) {
        this.showLoginGate(err.message);
      }
    };

    document.getElementById('admin-google-btn').onclick = async () => {
      const fb = window.firebaseService;
      if (!fb.isInitialized) {
        this.showLoginGate('Configure Firebase first.');
        return;
      }
      try {
        const { GoogleAuthProvider, signInWithPopup } = fb.mods.auth;
        await signInWithPopup(fb.auth, new GoogleAuthProvider());
      } catch (err) {
        this.showLoginGate(err.message);
      }
    };

    const modal = document.getElementById('admin-fb-modal');
    document.getElementById('btn-admin-open-fb').onclick = () => modal.classList.add('modal-active');
    document.getElementById('btn-close-admin-fb').onclick = () => modal.classList.remove('modal-active');
    document.getElementById('btn-save-admin-fb').onclick = () => {
      try {
        const cfg = JSON.parse(document.getElementById('adm-fb-json').value.trim());
        window.firebaseService.saveConfig(cfg, null);
        location.reload();
      } catch (err) {
        window.smartUtils.showToast('Invalid Firebase JSON config.', 'error');
      }
    };
  }
}

document.addEventListener('DOMContentLoaded', () => {
  window.adminApp = new AdminConsoleApp();
  window.adminApp.init();
});
