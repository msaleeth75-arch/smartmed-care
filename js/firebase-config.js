/**
 * SmartMed Care - Firebase Auth, Cloud Firestore Sync & Multi-Tenant Data Isolation
 * Supports both per-user private dashboards (/users/{uid}/...) and multi-caregiver facility sync (/facilities/{facilityId}/...).
 * Falls back cleanly to local/offline mode when Firebase credentials are not configured.
 */

class FirebaseService {
  constructor() {
    this.configKey = 'smartmed_firebase_config';
    this.facilityKey = 'smartmed_facility_id';
    this.syncModeKey = 'smartmed_sync_mode'; // 'user' | 'facility'
    this.isInitialized = false;
    this.initPromise = null;
    this.app = null;
    this.db = null;
    this.auth = null;
    this.mods = {};
    this.lastLatencyMs = null;
    this.lastSyncAt = null;
    this.lastError = null;
    this._pendingSyncs = new Map();

    const defaultFac = (window.SMARTMED_RUNTIME_CONFIG && window.SMARTMED_RUNTIME_CONFIG.defaultFacilityId) || 'facility_mangalore_01';
    this.facilityId = localStorage.getItem(this.facilityKey) || defaultFac;
    this.syncMode = localStorage.getItem(this.syncModeKey) || 'user';
  }

  getConfig() {
    try {
      const cfg = localStorage.getItem(this.configKey);
      if (cfg) return JSON.parse(cfg);
    } catch (e) {
      console.warn('Invalid stored Firebase config:', e);
    }
    if (window.SMARTMED_RUNTIME_CONFIG && window.SMARTMED_RUNTIME_CONFIG.firebase) {
      return window.SMARTMED_RUNTIME_CONFIG.firebase;
    }
    return null;
  }

  saveConfig(configObj, facilityId, syncMode = null) {
    if (configObj) {
      localStorage.setItem(this.configKey, JSON.stringify(configObj));
    } else {
      localStorage.removeItem(this.configKey);
    }
    if (facilityId) {
      this.facilityId = facilityId.trim();
      localStorage.setItem(this.facilityKey, this.facilityId);
    }
    if (syncMode) {
      this.syncMode = syncMode;
      localStorage.setItem(this.syncModeKey, syncMode);
    }
    // Reset initialization state so next initialize() picks up updated config
    this.isInitialized = false;
    this.initPromise = null;
  }

  getFacilityId() {
    return this.facilityId;
  }

  isConfigured() {
    const cfg = this.getConfig();
    return !!(cfg && cfg.apiKey && cfg.projectId);
  }

  async _loadModules() {
    if (this.mods.app && this.mods.firestore && this.mods.auth) {
      return this.mods;
    }
    const base = 'https://www.gstatic.com/firebasejs/10.12.0';
    const [appMod, fsMod, authMod] = await Promise.all([
      import(`${base}/firebase-app.js`),
      import(`${base}/firebase-firestore.js`),
      import(`${base}/firebase-auth.js`)
    ]);
    this.mods = { app: appMod, firestore: fsMod, auth: authMod };
    return this.mods;
  }

  async initialize() {
    if (!this.isConfigured()) {
      this.isInitialized = false;
      return false;
    }
    if (this.isInitialized && this.db && this.auth) {
      return true;
    }
    if (this.initPromise) {
      return this.initPromise;
    }

    this.initPromise = (async () => {
      const start = performance.now();
      try {
        const { app, firestore, auth } = await this._loadModules();
        const config = this.getConfig();
        const existingApps = app.getApps ? app.getApps() : [];
        this.app = existingApps.length > 0 ? existingApps[0] : app.initializeApp(config);
        this.db = firestore.getFirestore(this.app);
        this.auth = auth.getAuth(this.app);
        this.isInitialized = true;
        this.lastLatencyMs = Math.round(performance.now() - start);
        this.lastError = null;
        return true;
      } catch (err) {
        console.warn('Firebase initialization failed; operating in offline mode.', err);
        this.isInitialized = false;
        this.lastError = err.message || 'Initialization failed';
        this.initPromise = null;
        return false;
      }
    })();

    return this.initPromise;
  }

  _getCurrentUid() {
    return this.auth && this.auth.currentUser ? this.auth.currentUser.uid : null;
  }

  _resolveCollectionPath(collectionName, uidOverride = null) {
    const uid = uidOverride || this._getCurrentUid();
    if (this.syncMode === 'facility' && this.facilityId && !uid) {
      return ['facilities', this.facilityId, collectionName];
    }
    if (uid) {
      return ['users', uid, collectionName];
    }
    return null;
  }

  // Deduplicated document sync (coalesces rapid updates to the same doc within 250ms)
  async syncDocument(collectionName, docId, data, uidOverride = null) {
    if (!this.isInitialized || !this.db || !docId) return false;
    const pathParts = this._resolveCollectionPath(collectionName, uidOverride);
    if (!pathParts) return false;

    const dedupeKey = `${pathParts.join('/')}/${docId}`;
    if (this._pendingSyncs.has(dedupeKey)) {
      clearTimeout(this._pendingSyncs.get(dedupeKey).timer);
    }

    return new Promise((resolve) => {
      const timer = setTimeout(async () => {
        this._pendingSyncs.delete(dedupeKey);
        const start = performance.now();
        try {
          const { doc, setDoc } = this.mods.firestore;
          const docRef = doc(this.db, ...pathParts, docId);
          await setDoc(docRef, { ...data, updatedAt: new Date().toISOString() }, { merge: true });
          this.lastLatencyMs = Math.round(performance.now() - start);
          this.lastSyncAt = new Date().toISOString();
          resolve(true);
        } catch (e) {
          this.lastError = e.message;
          console.error(`Firebase sync error for ${dedupeKey}:`, e);
          resolve(false);
        }
      }, 200);
      this._pendingSyncs.set(dedupeKey, { timer });
    });
  }

  async deleteDocument(collectionName, docId, uidOverride = null) {
    if (!this.isInitialized || !this.db || !docId) return false;
    const pathParts = this._resolveCollectionPath(collectionName, uidOverride);
    if (!pathParts) return false;
    try {
      const { doc, deleteDoc } = this.mods.firestore;
      await deleteDoc(doc(this.db, ...pathParts, docId));
      this.lastSyncAt = new Date().toISOString();
      return true;
    } catch (e) {
      console.error(`Firebase delete error for ${collectionName}/${docId}:`, e);
      return false;
    }
  }

  async fetchCollection(collectionName, uidOverride = null) {
    if (!this.isInitialized || !this.db) return null;
    const pathParts = this._resolveCollectionPath(collectionName, uidOverride);
    if (!pathParts) return null;

    const start = performance.now();
    try {
      const { collection, getDocs } = this.mods.firestore;
      const colRef = collection(this.db, ...pathParts);
      const snapshot = await getDocs(colRef);
      const items = [];
      snapshot.forEach(docSnap => {
        items.push({ id: docSnap.id, ...docSnap.data() });
      });
      this.lastLatencyMs = Math.round(performance.now() - start);
      this.lastSyncAt = new Date().toISOString();
      return items;
    } catch (e) {
      this.lastError = e.message;
      console.error(`Error fetching collection ${collectionName}:`, e);
      return null;
    }
  }

  // --- USER PROFILE & PUBLIC SYSTEM DATA ---
  async ensureUserProfile(user, extra = {}) {
    if (!this.isInitialized || !this.db || !user) return null;
    try {
      const { doc, getDoc, setDoc } = this.mods.firestore;
      const userRef = doc(this.db, 'users', user.uid);
      const snap = await getDoc(userRef);
      const now = new Date().toISOString();

      if (!snap.exists()) {
        const profile = {
          uid: user.uid,
          email: user.email || '',
          displayName: user.displayName || extra.displayName || (user.email ? user.email.split('@')[0] : 'Caregiver'),
          role: 'user',
          active: true,
          language: localStorage.getItem('smartmed_lang') || 'en',
          createdAt: now,
          lastLoginAt: now,
          remindersCount: extra.remindersCount || 0
        };
        await setDoc(userRef, profile);
        return profile;
      }

      const existing = snap.data();
      if (existing.active !== false) {
        await setDoc(userRef, {
          lastLoginAt: now,
          displayName: extra.displayName || existing.displayName || user.displayName || '',
          language: localStorage.getItem('smartmed_lang') || existing.language || 'en'
        }, { merge: true });
      }
      return existing;
    } catch (e) {
      console.error('Error syncing user profile:', e);
      return null;
    }
  }

  async updateUserStats(stats) {
    const uid = this._getCurrentUid();
    if (!this.isInitialized || !this.db || !uid) return false;
    try {
      const { doc, setDoc } = this.mods.firestore;
      await setDoc(doc(this.db, 'users', uid), {
        ...stats,
        lastActiveAt: new Date().toISOString()
      }, { merge: true });
      return true;
    } catch (e) {
      return false;
    }
  }

  async submitIssue({ subject, category, description }) {
    const uid = this._getCurrentUid();
    if (!this.isInitialized || !this.db || !uid) {
      return { ok: false, reason: 'firebase_required' };
    }
    try {
      const { collection, addDoc } = this.mods.firestore;
      const user = this.auth.currentUser;
      const docRef = await addDoc(collection(this.db, 'issues'), {
        userId: uid,
        userEmail: user.email || '',
        userName: user.displayName || 'Caregiver',
        subject,
        category,
        description,
        status: 'open',
        createdAt: new Date().toISOString()
      });
      return { ok: true, id: docRef.id };
    } catch (e) {
      return { ok: false, reason: e.message };
    }
  }

  async fetchAnnouncements() {
    if (!this.isInitialized || !this.db || !this._getCurrentUid()) return [];
    try {
      const { collection, getDocs, query, orderBy, limit } = this.mods.firestore;
      const q = query(collection(this.db, 'announcements'), orderBy('createdAt', 'desc'), limit(10));
      const snap = await getDocs(q);
      const list = [];
      snap.forEach(d => {
        const data = d.data();
        if (data.active !== false) list.push({ id: d.id, ...data });
      });
      return list;
    } catch (e) {
      return [];
    }
  }

  async fetchSystemLanguages() {
    if (!this.isInitialized || !this.db) return null;
    try {
      const { doc, getDoc } = this.mods.firestore;
      const snap = await getDoc(doc(this.db, 'systemConfig', 'languages'));
      return snap.exists() ? snap.data() : null;
    } catch (e) {
      return null;
    }
  }

  async logActivity(action, details = '') {
    const uid = this._getCurrentUid();
    if (!this.isInitialized || !this.db || !uid) return false;
    try {
      const { collection, addDoc } = this.mods.firestore;
      await addDoc(collection(this.db, 'activityLogs'), {
        userId: uid,
        action,
        details: String(details).slice(0, 240),
        timestamp: new Date().toISOString()
      });
      return true;
    } catch (e) {
      return false;
    }
  }

  async trackAnalyticsEvent(eventType, meta = {}) {
    const uid = this._getCurrentUid();
    if (!this.isInitialized || !this.db || !uid) return false;
    try {
      const { collection, addDoc } = this.mods.firestore;
      await addDoc(collection(this.db, 'analytics'), {
        userId: uid,
        eventType,
        language: localStorage.getItem('smartmed_lang') || 'en',
        date: window.smartUtils ? window.smartUtils.getLocalDateStr() : new Date().toISOString().slice(0, 10),
        ...meta,
        timestamp: new Date().toISOString()
      });
      return true;
    } catch (e) {
      return false;
    }
  }

  // --- SERVER-PROTECTED ADMIN QUERIES (Require isAdmin() in firestore.rules) ---
  async verifyServerAdmin(user) {
    if (!this.isInitialized || !this.db || !user) return false;
    try {
      const tokenRes = await user.getIdTokenResult(true);
      if (tokenRes && tokenRes.claims && tokenRes.claims.admin === true) {
        return true;
      }
      const { doc, getDoc } = this.mods.firestore;
      const adminSnap = await getDoc(doc(this.db, 'admins', user.uid));
      return adminSnap.exists() && adminSnap.data().active !== false;
    } catch (e) {
      console.warn('Admin verification rejected by server rules:', e.message);
      return false;
    }
  }

  async adminFetchCollection(colName, orderField = null, maxItems = 100) {
    if (!this.isInitialized || !this.db) throw new Error('Firebase is not initialized.');
    const { collection, getDocs, query, orderBy, limit } = this.mods.firestore;
    const baseCol = collection(this.db, colName);
    const q = orderField
      ? query(baseCol, orderBy(orderField, 'desc'), limit(maxItems))
      : query(baseCol, limit(maxItems));
    const snap = await getDocs(q);
    const items = [];
    snap.forEach(d => items.push({ id: d.id, ...d.data() }));
    return items;
  }

  async adminSetUserActive(uid, active) {
    const { doc, updateDoc } = this.mods.firestore;
    await updateDoc(doc(this.db, 'users', uid), {
      active: !!active,
      updatedAt: new Date().toISOString()
    });
  }

  async adminUpdateIssue(issueId, updates) {
    const { doc, updateDoc } = this.mods.firestore;
    await updateDoc(doc(this.db, 'issues', issueId), {
      ...updates,
      updatedAt: new Date().toISOString()
    });
  }

  async adminPublishAnnouncement({ title, message, severity = 'info' }) {
    const { collection, addDoc } = this.mods.firestore;
    const docRef = await addDoc(collection(this.db, 'announcements'), {
      title,
      message,
      severity,
      active: true,
      createdBy: this._getCurrentUid(),
      createdAt: new Date().toISOString()
    });
    return docRef.id;
  }

  async adminToggleAnnouncement(id, active) {
    const { doc, updateDoc } = this.mods.firestore;
    await updateDoc(doc(this.db, 'announcements', id), { active: !!active });
  }

  async adminSaveLanguages(enabledCodes) {
    const { doc, setDoc } = this.mods.firestore;
    await setDoc(doc(this.db, 'systemConfig', 'languages'), {
      enabled: enabledCodes,
      updatedAt: new Date().toISOString(),
      updatedBy: this._getCurrentUid()
    }, { merge: true });
  }

  getHealthStatus() {
    return {
      configured: this.isConfigured(),
      initialized: this.isInitialized,
      authenticated: !!this._getCurrentUid(),
      lastLatencyMs: this.lastLatencyMs,
      lastSyncAt: this.lastSyncAt,
      lastError: this.lastError
    };
  }
}

window.firebaseService = new FirebaseService();
