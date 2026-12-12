/**
 * SmartMed Care - Browser Notifications, Web Push & Honest Smartwatch Connectivity Manager
 * Uses supported browser APIs only and clearly reports actual connection & permission status.
 */

class NotificationManager {
  constructor() {
    this.devicesKey = 'smartmed_connected_devices';
  }

  isSupported() {
    return 'Notification' in window;
  }

  getPermissionStatus() {
    if (!this.isSupported()) return 'unsupported';
    return Notification.permission;
  }

  async getLiveCapabilities() {
    const ua = navigator.userAgent || '';
    const isIOS = /iPad|iPhone|iPod/.test(ua);
    const isAndroid = /android/i.test(ua);
    const isStandalonePWA = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;

    let swActive = false;
    let pushSubscribed = false;
    if ('serviceWorker' in navigator) {
      try {
        const reg = await navigator.serviceWorker.getRegistration();
        swActive = !!(reg && reg.active);
        if (reg && 'pushManager' in reg) {
          const sub = await reg.pushManager.getSubscription();
          pushSubscribed = !!sub;
        }
      } catch (e) {
        swActive = false;
      }
    }

    return {
      notificationApi: this.isSupported(),
      permission: this.getPermissionStatus(),
      serviceWorker: 'serviceWorker' in navigator,
      serviceWorkerActive: swActive,
      pushManager: 'PushManager' in window,
      pushSubscribed,
      vapidConfigured: !!(window.SMARTMED_RUNTIME_CONFIG && window.SMARTMED_RUNTIME_CONFIG.vapidPublicKey),
      vibration: 'vibrate' in navigator,
      webBluetooth: 'bluetooth' in navigator,
      speechSynthesis: 'speechSynthesis' in window,
      isIOS,
      isAndroid,
      isStandalonePWA
    };
  }

  async requestPermission() {
    if (!this.isSupported()) {
      return 'unsupported';
    }
    try {
      const permission = await Notification.requestPermission();
      this.updatePermissionUI();
      return permission;
    } catch (err) {
      console.error('Error requesting notification permission:', err);
      return 'denied';
    }
  }

  sendMedicineNotification({ title, body, icon = './icons/icon-192.svg', tag = 'smartmed-alert', data = {} }) {
    if (!this.isSupported() || Notification.permission !== 'granted') {
      return null;
    }

    try {
      if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
        navigator.serviceWorker.ready.then(registration => {
          registration.showNotification(title, {
            body,
            icon,
            badge: './icons/icon-192.svg',
            tag,
            renotify: true,
            requireInteraction: true,
            silent: false,
            vibrate: [500, 200, 500, 200, 600],
            actions: [
              { action: 'taken', title: '✅ Mark Taken' },
              { action: 'snooze', title: '⏳ Snooze 5m' }
            ],
            data
          });
        }).catch(() => {});
        return true;
      }

      const notification = new Notification(title, {
        body,
        icon,
        tag,
        renotify: true,
        requireInteraction: true,
        silent: false,
        data
      });

      notification.onclick = function () {
        window.focus();
        this.close();
      };

      return notification;
    } catch (e) {
      console.error('Failed to dispatch notification:', e);
      return null;
    }
  }

  sendTestNotification() {
    const t = (k, fallback) => (window.i18n ? window.i18n.t(k, fallback) : fallback);
    const title = `🔔 ${t('appName', 'SmartMed Care')} - ${t('testNotification', 'Test Alert')}`;
    const body = `${t('testNotificationSent', 'Test alert sent!')} Check your smartphone notification shade and paired watch forwarding.`;

    if (Notification.permission === 'granted') {
      this.sendMedicineNotification({
        title,
        body,
        tag: 'smartmed-test-' + Date.now()
      });
      if (window.alarmAudio) {
        window.alarmAudio.playToneBurst();
        window.alarmAudio.triggerVibration();
      }
      if (window.smartUtils) {
        window.smartUtils.showToast(t('testNotificationSent', 'Test notification sent!'), 'success');
      }
      return true;
    } else {
      this.requestPermission().then(res => {
        if (res === 'granted') {
          this.sendMedicineNotification({
            title,
            body,
            tag: 'smartmed-test-' + Date.now()
          });
          if (window.smartUtils) {
            window.smartUtils.showToast(t('testNotificationSent', 'Test notification sent!'), 'success');
          }
        } else if (window.smartUtils) {
          window.smartUtils.showToast('Please allow browser notifications to test alerts.', 'warning');
        }
      });
      return false;
    }
  }

  // Connected Devices Management (scoped per user if signed in)
  _getDevicesStorageKey() {
    const uid = window.authManager && window.authManager.getUser() ? window.authManager.getUser().uid : null;
    if (uid && uid !== 'guest_local') return `smartmed_u_${uid}_devices`;
    return this.devicesKey;
  }

  getConnectedDevices() {
    const key = this._getDevicesStorageKey();
    try {
      const data = localStorage.getItem(key);
      if (data) return JSON.parse(data);
    } catch (e) {
      console.error('Error parsing connected devices:', e);
    }

    const currentDevice = {
      id: 'dev_current_browser',
      name: this.detectDeviceName(),
      type: 'smartphone',
      category: 'browser',
      platform: navigator.platform || 'Browser Client',
      addedAt: new Date().toLocaleDateString(),
      connectionMode: 'direct_browser'
    };
    const defaultList = [currentDevice];
    this.saveConnectedDevices(defaultList);
    return defaultList;
  }

  saveConnectedDevices(devices) {
    localStorage.setItem(this._getDevicesStorageKey(), JSON.stringify(devices));
  }

  addDevice(name, type = 'smartwatch', category = 'companion') {
    const cleanName = window.smartUtils ? window.smartUtils.sanitizeText(name, 80) : String(name).trim();
    if (!cleanName) return null;
    const devices = this.getConnectedDevices();
    const newDev = {
      id: 'dev_' + Date.now(),
      name: cleanName,
      type,
      category, // 'browser' | 'noise' | 'apple_watch' | 'wear_os' | 'smartphone'
      platform: type === 'smartwatch' ? 'Companion App Forwarding' : (navigator.userAgent.includes('Mobile') ? 'Mobile Web / PWA' : 'Desktop Browser'),
      addedAt: new Date().toLocaleDateString(),
      connectionMode: type === 'smartwatch' ? 'companion_forwarding' : 'direct_browser'
    };
    devices.push(newDev);
    this.saveConnectedDevices(devices);
    if (window.firebaseService) {
      window.firebaseService.syncDocument('devices', newDev.id, newDev);
    }
    return newDev;
  }

  removeDevice(id) {
    let devices = this.getConnectedDevices();
    devices = devices.filter(d => d.id !== id);
    this.saveConnectedDevices(devices);
    if (window.firebaseService) {
      window.firebaseService.deleteDocument('devices', id);
    }
    return devices;
  }

  detectDeviceName() {
    const ua = navigator.userAgent;
    if (/android/i.test(ua)) return 'Android Smartphone (This Browser)';
    if (/iPad|iPhone|iPod/.test(ua)) return 'iPhone / iPad (This Browser)';
    if (/Windows/i.test(ua)) return 'Windows Caregiver Station (This Browser)';
    if (/Macintosh/i.test(ua)) return 'Mac Caregiver Station (This Browser)';
    return 'Web Browser Station (This Device)';
  }

  updatePermissionUI() {
    const banner = document.getElementById('notification-permission-banner');
    const statusText = document.getElementById('notification-status-badge');
    const status = this.getPermissionStatus();

    if (!banner && !statusText) return;

    if (status === 'granted') {
      if (banner) banner.style.display = 'none';
      if (statusText) {
        statusText.className = 'status-badge badge-active';
        statusText.textContent = window.i18n ? window.i18n.t('notificationsActive') : 'Active';
      }
    } else if (status === 'denied') {
      if (banner) banner.style.display = 'block';
      if (statusText) {
        statusText.className = 'status-badge badge-danger';
        statusText.textContent = window.i18n ? window.i18n.t('notificationsDenied') : 'Blocked';
      }
    } else if (status === 'unsupported') {
      if (banner) banner.style.display = 'none';
      if (statusText) {
        statusText.className = 'status-badge badge-neutral';
        statusText.textContent = 'Unsupported in this browser';
      }
    } else {
      if (banner) banner.style.display = 'block';
      if (statusText) {
        statusText.className = 'status-badge badge-warning';
        statusText.textContent = window.i18n ? window.i18n.t('enableNotifications') : 'Permission Needed';
      }
    }
  }
}

window.notifications = new NotificationManager();
