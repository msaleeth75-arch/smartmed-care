/**
 * SmartMed Care - Authentication & Session Manager
 * Supports Firebase Auth (Email/Password, Google Sign-In, Password Reset, Persistence)
 * and Offline Local Account Vault (Salted PBKDF2-SHA256 via Web Crypto API).
 */

class AuthManager {
  constructor() {
    this.localAccountsKey = 'smartmed_local_accounts_v1';
    this.localSessionKey = 'smartmed_local_session_v1';
    this.guestModeKey = 'smartmed_guest_mode';
    this.currentUser = null; // { uid, email, displayName, provider, mode: 'firebase'|'local'|'guest', role: 'user', active: true }
    this.authReady = false;
    this._unsubAuth = null;
  }

  async init() {
    const fb = window.firebaseService;
    if (fb && fb.isConfigured()) {
      const ok = await fb.initialize();
      if (ok && fb.auth && fb.mods.auth) {
        const { onAuthStateChanged, signOut } = fb.mods.auth;
        return new Promise((resolve) => {
          let resolved = false;
          this._unsubAuth = onAuthStateChanged(fb.auth, async (fbUser) => {
            if (fbUser) {
              const profile = await fb.ensureUserProfile(fbUser);
              if (profile && profile.active === false) {
                await signOut(fb.auth);
                this.currentUser = null;
                this._emitAuthChanged();
                if (window.smartUtils) {
                  window.smartUtils.showToast('This account has been deactivated by an administrator.', 'error', 6000);
                }
              } else {
                this.currentUser = {
                  uid: fbUser.uid,
                  email: fbUser.email || '',
                  displayName: (profile && profile.displayName) || fbUser.displayName || (fbUser.email ? fbUser.email.split('@')[0] : 'Caregiver'),
                  photoURL: fbUser.photoURL || '',
                  provider: (fbUser.providerData && fbUser.providerData[0] && fbUser.providerData[0].providerId) || 'password',
                  mode: 'firebase',
                  role: (profile && profile.role) || 'user',
                  active: true,
                  createdAt: profile ? profile.createdAt : new Date().toISOString()
                };
                localStorage.removeItem(this.guestModeKey);
                this._emitAuthChanged();
              }
            } else {
              // Check if user chose guest mode
              if (sessionStorage.getItem(this.guestModeKey) === 'true' || localStorage.getItem(this.guestModeKey) === 'true') {
                this.currentUser = this._buildGuestUser();
              } else {
                this.currentUser = null;
              }
              this._emitAuthChanged();
            }
            this.authReady = true;
            if (!resolved) {
              resolved = true;
              resolve(this.currentUser);
            }
          });
        });
      }
    }

    // Local / Offline Auth Mode
    const savedSession = this._readLocalSession();
    if (savedSession) {
      const accounts = this._readLocalAccounts();
      const acct = accounts.find(a => a.uid === savedSession.uid);
      if (acct && acct.active !== false) {
        this.currentUser = {
          uid: acct.uid,
          email: acct.email,
          displayName: acct.displayName,
          provider: 'local',
          mode: 'local',
          role: 'user',
          active: true,
          createdAt: acct.createdAt
        };
      }
    } else if (sessionStorage.getItem(this.guestModeKey) === 'true' || localStorage.getItem(this.guestModeKey) === 'true') {
      this.currentUser = this._buildGuestUser();
    }

    this.authReady = true;
    this._emitAuthChanged();
    return this.currentUser;
  }

  _buildGuestUser() {
    return {
      uid: 'guest_local',
      email: '',
      displayName: localStorage.getItem('smartmed_user_name') || 'Guest Caregiver',
      provider: 'guest',
      mode: 'guest',
      role: 'user',
      active: true
    };
  }

  _emitAuthChanged() {
    window.dispatchEvent(new CustomEvent('smartmed:authChanged', { detail: { user: this.currentUser } }));
  }

  isFirebaseAuthActive() {
    return !!(window.firebaseService && window.firebaseService.isInitialized && window.firebaseService.auth);
  }

  getUser() {
    return this.currentUser;
  }

  isAuthenticated() {
    return !!(this.currentUser && this.currentUser.mode !== 'guest');
  }

  // --- REGISTER ---
  async register({ name, email, password, remember = true }) {
    const cleanName = window.smartUtils.sanitizeText(name, 80);
    const cleanEmail = window.smartUtils.sanitizeText(email, 120).toLowerCase();

    if (!cleanName) throw new Error('Full name is required.');
    if (!window.smartUtils.validateEmail(cleanEmail)) throw new Error('Please enter a valid email address.');
    const pwCheck = window.smartUtils.validatePassword(password);
    if (!pwCheck.valid) throw new Error(pwCheck.reason);

    if (this.isFirebaseAuthActive()) {
      try {
        const { auth } = window.firebaseService.mods;
        const fbAuth = window.firebaseService.auth;
        const persistence = remember ? auth.browserLocalPersistence : auth.browserSessionPersistence;
        await auth.setPersistence(fbAuth, persistence);
        const cred = await auth.createUserWithEmailAndPassword(fbAuth, cleanEmail, password);
        await auth.updateProfile(cred.user, { displayName: cleanName });
        await window.firebaseService.ensureUserProfile(cred.user, { displayName: cleanName });
        await window.firebaseService.logActivity('user_register', `Registered account`);
        await window.firebaseService.trackAnalyticsEvent('signup', { method: 'password' });
        return { ok: true, mode: 'firebase' };
      } catch (err) {
        throw new Error(this._mapFirebaseError(err));
      }
    }

    // Local salted PBKDF2 account creation
    const accounts = this._readLocalAccounts();
    if (accounts.some(a => a.email === cleanEmail)) {
      throw new Error('An account with this email already exists on this device.');
    }

    const pwHashObj = await window.smartUtils.hashPassword(password);
    const uid = window.smartUtils.generateId('loc');
    const now = new Date().toISOString();
    const newAccount = {
      uid,
      email: cleanEmail,
      displayName: cleanName,
      passwordHash: pwHashObj.hash,
      passwordSalt: pwHashObj.salt,
      passwordAlgo: pwHashObj.algo,
      role: 'user',
      active: true,
      createdAt: now,
      lastLoginAt: now
    };
    accounts.push(newAccount);
    localStorage.setItem(this.localAccountsKey, JSON.stringify(accounts));

    this._writeLocalSession({ uid, createdAt: now }, remember);
    localStorage.removeItem(this.guestModeKey);
    sessionStorage.removeItem(this.guestModeKey);

    this.currentUser = {
      uid,
      email: cleanEmail,
      displayName: cleanName,
      provider: 'local',
      mode: 'local',
      role: 'user',
      active: true,
      createdAt: now
    };
    this._emitAuthChanged();
    return { ok: true, mode: 'local' };
  }

  // --- EMAIL/PASSWORD LOGIN ---
  async login({ email, password, remember = true }) {
    const cleanEmail = window.smartUtils.sanitizeText(email, 120).toLowerCase();
    if (!window.smartUtils.validateEmail(cleanEmail)) throw new Error('Please enter a valid email address.');
    if (!password) throw new Error('Please enter your password.');

    if (this.isFirebaseAuthActive()) {
      try {
        const { auth } = window.firebaseService.mods;
        const fbAuth = window.firebaseService.auth;
        const persistence = remember ? auth.browserLocalPersistence : auth.browserSessionPersistence;
        await auth.setPersistence(fbAuth, persistence);
        const cred = await auth.signInWithEmailAndPassword(fbAuth, cleanEmail, password);
        const profile = await window.firebaseService.ensureUserProfile(cred.user);
        if (profile && profile.active === false) {
          await auth.signOut(fbAuth);
          throw new Error('This account has been deactivated by an administrator.');
        }
        await window.firebaseService.logActivity('user_login', 'Email/password sign-in');
        await window.firebaseService.trackAnalyticsEvent('login', { method: 'password' });
        return { ok: true, mode: 'firebase' };
      } catch (err) {
        throw new Error(this._mapFirebaseError(err));
      }
    }

    // Local salted PBKDF2 verification
    const accounts = this._readLocalAccounts();
    const acct = accounts.find(a => a.email === cleanEmail);
    if (!acct) {
      throw new Error('Invalid email or password.');
    }
    if (acct.active === false) {
      throw new Error('This account is deactivated.');
    }
    const valid = await window.smartUtils.verifyPassword(password, acct.passwordSalt, acct.passwordHash);
    if (!valid) {
      throw new Error('Invalid email or password.');
    }

    acct.lastLoginAt = new Date().toISOString();
    localStorage.setItem(this.localAccountsKey, JSON.stringify(accounts));
    this._writeLocalSession({ uid: acct.uid, createdAt: acct.lastLoginAt }, remember);
    localStorage.removeItem(this.guestModeKey);
    sessionStorage.removeItem(this.guestModeKey);

    this.currentUser = {
      uid: acct.uid,
      email: acct.email,
      displayName: acct.displayName,
      provider: 'local',
      mode: 'local',
      role: 'user',
      active: true,
      createdAt: acct.createdAt
    };
    this._emitAuthChanged();
    return { ok: true, mode: 'local' };
  }

  // --- GOOGLE LOGIN (Firebase Auth) ---
  async loginWithGoogle(remember = true) {
    if (!this.isFirebaseAuthActive()) {
      throw new Error('Google Sign-In requires Firebase Authentication. Configure Firebase in Settings or use Email/Password local mode.');
    }
    try {
      const { auth } = window.firebaseService.mods;
      const fbAuth = window.firebaseService.auth;
      const persistence = remember ? auth.browserLocalPersistence : auth.browserSessionPersistence;
      await auth.setPersistence(fbAuth, persistence);
      const provider = new auth.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      const cred = await auth.signInWithPopup(fbAuth, provider);
      const profile = await window.firebaseService.ensureUserProfile(cred.user);
      if (profile && profile.active === false) {
        await auth.signOut(fbAuth);
        throw new Error('This account has been deactivated by an administrator.');
      }
      await window.firebaseService.logActivity('user_login', 'Google sign-in');
      await window.firebaseService.trackAnalyticsEvent('login', { method: 'google' });
      return { ok: true, mode: 'firebase' };
    } catch (err) {
      throw new Error(this._mapFirebaseError(err));
    }
  }

  // --- FORGOT PASSWORD / RESET ---
  async sendPasswordReset(email) {
    const cleanEmail = window.smartUtils.sanitizeText(email, 120).toLowerCase();
    if (!window.smartUtils.validateEmail(cleanEmail)) {
      throw new Error('Please enter a valid email address.');
    }
    if (!this.isFirebaseAuthActive()) {
      throw new Error('Email password reset requires Firebase Authentication. For offline local accounts, use Profile Settings while signed in or configure Firebase.');
    }
    try {
      const { auth } = window.firebaseService.mods;
      await auth.sendPasswordResetEmail(window.firebaseService.auth, cleanEmail);
      return { ok: true };
    } catch (err) {
      throw new Error(this._mapFirebaseError(err));
    }
  }

  // --- UPDATE PROFILE & PASSWORD ---
  async updateProfile({ displayName }) {
    const cleanName = window.smartUtils.sanitizeText(displayName, 80);
    if (!cleanName) throw new Error('Display name cannot be empty.');
    if (!this.currentUser) throw new Error('Not signed in.');

    if (this.currentUser.mode === 'firebase' && this.isFirebaseAuthActive()) {
      const { auth } = window.firebaseService.mods;
      const user = window.firebaseService.auth.currentUser;
      await auth.updateProfile(user, { displayName: cleanName });
      await window.firebaseService.updateUserStats({ displayName: cleanName });
    } else if (this.currentUser.mode === 'local') {
      const accounts = this._readLocalAccounts();
      const idx = accounts.findIndex(a => a.uid === this.currentUser.uid);
      if (idx >= 0) {
        accounts[idx].displayName = cleanName;
        localStorage.setItem(this.localAccountsKey, JSON.stringify(accounts));
      }
    }

    this.currentUser.displayName = cleanName;
    if (window.voiceReminder) {
      window.voiceReminder.setUserName(cleanName);
    }
    this._emitAuthChanged();
    return true;
  }

  async changePassword({ currentPassword, newPassword }) {
    const check = window.smartUtils.validatePassword(newPassword);
    if (!check.valid) throw new Error(check.reason);
    if (!this.currentUser) throw new Error('Not signed in.');

    if (this.currentUser.mode === 'firebase' && this.isFirebaseAuthActive()) {
      try {
        const { auth } = window.firebaseService.mods;
        const user = window.firebaseService.auth.currentUser;
        if (currentPassword && user.email) {
          const cred = auth.EmailAuthProvider.credential(user.email, currentPassword);
          await auth.reauthenticateWithCredential(user, cred);
        }
        await auth.updatePassword(user, newPassword);
        await window.firebaseService.logActivity('password_changed', 'User updated password');
        return true;
      } catch (err) {
        throw new Error(this._mapFirebaseError(err));
      }
    }

    if (this.currentUser.mode === 'local') {
      const accounts = this._readLocalAccounts();
      const idx = accounts.findIndex(a => a.uid === this.currentUser.uid);
      if (idx < 0) throw new Error('Account not found.');
      const valid = await window.smartUtils.verifyPassword(currentPassword, accounts[idx].passwordSalt, accounts[idx].passwordHash);
      if (!valid) throw new Error('Current password is incorrect.');
      const pwHashObj = await window.smartUtils.hashPassword(newPassword);
      accounts[idx].passwordHash = pwHashObj.hash;
      accounts[idx].passwordSalt = pwHashObj.salt;
      localStorage.setItem(this.localAccountsKey, JSON.stringify(accounts));
      return true;
    }

    throw new Error('Guest mode does not have a password.');
  }

  // --- GUEST / DEMO ACCESS ---
  enterGuestMode() {
    localStorage.setItem(this.guestModeKey, 'true');
    this.currentUser = this._buildGuestUser();
    this._emitAuthChanged();
    return this.currentUser;
  }

  // --- SECURE LOGOUT ---
  async logout() {
    if (window.alarmAudio) window.alarmAudio.stopAlarmLoop();
    if (window.voiceReminder) window.voiceReminder.stopSpeaking();

    if (this.isFirebaseAuthActive() && window.firebaseService.auth.currentUser) {
      try {
        await window.firebaseService.logActivity('user_logout', 'User signed out');
        const { auth } = window.firebaseService.mods;
        await auth.signOut(window.firebaseService.auth);
      } catch (e) {
        console.warn('Firebase signOut error:', e);
      }
    }

    localStorage.removeItem(this.localSessionKey);
    sessionStorage.removeItem(this.localSessionKey);
    localStorage.removeItem(this.guestModeKey);
    sessionStorage.removeItem(this.guestModeKey);

    this.currentUser = null;
    this._emitAuthChanged();
  }

  // --- HELPERS ---
  _readLocalAccounts() {
    try {
      return JSON.parse(localStorage.getItem(this.localAccountsKey) || '[]');
    } catch (e) {
      return [];
    }
  }

  _readLocalSession() {
    try {
      const s = sessionStorage.getItem(this.localSessionKey) || localStorage.getItem(this.localSessionKey);
      return s ? JSON.parse(s) : null;
    } catch (e) {
      return null;
    }
  }

  _writeLocalSession(sessionObj, remember) {
    localStorage.removeItem(this.localSessionKey);
    sessionStorage.removeItem(this.localSessionKey);
    const store = remember ? localStorage : sessionStorage;
    store.setItem(this.localSessionKey, JSON.stringify(sessionObj));
  }

  _mapFirebaseError(err) {
    const code = (err && err.code) || '';
    const map = {
      'auth/invalid-email': 'Invalid email address format.',
      'auth/user-disabled': 'This account has been disabled.',
      'auth/user-not-found': 'No account found with this email.',
      'auth/wrong-password': 'Incorrect email or password.',
      'auth/invalid-credential': 'Invalid email or password.',
      'auth/email-already-in-use': 'An account already exists with this email.',
      'auth/weak-password': 'Password should be at least 8 characters.',
      'auth/too-many-requests': 'Too many attempts. Please wait a few minutes and try again.',
      'auth/popup-closed-by-user': 'Sign-in popup was closed before completing.',
      'auth/requires-recent-login': 'Please log out and sign back in before changing your password.',
      'auth/operation-not-allowed': 'This sign-in method is not enabled in Firebase Authentication Console.'
    };
    return map[code] || (err && err.message) || 'Authentication error. Please try again.';
  }
}

window.authManager = new AuthManager();
