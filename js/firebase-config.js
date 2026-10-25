/**
 * SmartMed Care - Firebase Cloud Sync & Multi-Tenant Data Isolation
 * Provides optional Firebase Authentication and Cloud Firestore sync.
 * Falls back automatically to offline/localStorage when credentials are not configured.
 */

class FirebaseService {
  constructor() {
    this.configKey = 'smartmed_firebase_config';
    this.facilityKey = 'smartmed_facility_id';
    this.isInitialized = false;
    this.app = null;
    this.db = null;
    this.auth = null;

    this.facilityId = localStorage.getItem(this.facilityKey) || 'facility_mangalore_01';
  }

  getConfig() {
    try {
      const cfg = localStorage.getItem(this.configKey);
      if (cfg) return JSON.parse(cfg);
    } catch (e) {
      console.warn('Invalid stored Firebase config:', e);
    }
    return null;
  }

  saveConfig(configObj, facilityId) {
    if (configObj) {
      localStorage.setItem(this.configKey, JSON.stringify(configObj));
    } else {
      localStorage.removeItem(this.configKey);
    }
    if (facilityId) {
      this.facilityId = facilityId.trim();
      localStorage.setItem(this.facilityKey, this.facilityId);
    }
  }

  getFacilityId() {
    return this.facilityId;
  }

  isConfigured() {
    const cfg = this.getConfig();
    return !!(cfg && cfg.apiKey && cfg.projectId);
  }

  // Attempt initializing Firebase via ES Modules or Global SDK if script tags loaded
  async initialize() {
    if (!this.isConfigured()) {
      console.log('Firebase not configured. Running in local/offline storage mode.');
      return false;
    }

    try {
      // Dynamic import of modern Firebase v10 CDN
      const { initializeApp } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js');
      const { getFirestore, doc, setDoc, getDocs, collection } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js');

      const config = this.getConfig();
      this.app = initializeApp(config);
      this.db = getFirestore(this.app);
      this.isInitialized = true;
      console.log('Firebase Cloud Sync initialized successfully for facility:', this.facilityId);
      return true;
    } catch (err) {
      console.warn('Could not load Firebase CDN or connect. Operating in offline mode.', err);
      this.isInitialized = false;
      return false;
    }
  }

  // Push resident or schedule update to Firestore
  async syncDocument(collectionName, docId, data) {
    if (!this.isInitialized || !this.db) {
      return false;
    }
    try {
      const { doc, setDoc } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js');
      // Multi-tenant facility isolation path: facilities/{facilityId}/{collectionName}/{docId}
      const docRef = doc(this.db, 'facilities', this.facilityId, collectionName, docId);
      await setDoc(docRef, { ...data, updatedAt: new Date().toISOString() }, { merge: true });
      return true;
    } catch (e) {
      console.error(`Firebase sync error for ${collectionName}/${docId}:`, e);
      return false;
    }
  }

  // Pull documents for this facility
  async fetchCollection(collectionName) {
    if (!this.isInitialized || !this.db) {
      return null;
    }
    try {
      const { collection, getDocs } = await import('https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js');
      const colRef = collection(this.db, 'facilities', this.facilityId, collectionName);
      const snapshot = await getDocs(colRef);
      const items = [];
      snapshot.forEach(docSnap => {
        items.push({ id: docSnap.id, ...docSnap.data() });
      });
      return items;
    } catch (e) {
      console.error(`Error fetching collection ${collectionName}:`, e);
      return null;
    }
  }
}

window.firebaseService = new FirebaseService();
