/**
 * SmartMed Care - Browser Notifications & Smartwatch Forwarding Manager
 * Manages Notification API permissions, system push alerts, and smartwatch forwarding.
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
    return Notification.permission; // 'granted', 'denied', 'default'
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

  // Sends an immediate system notification
  sendMedicineNotification({ title, body, icon = 'icons/icon-192.png', tag = 'smartmed-alert', data = {} }) {
    if (!this.isSupported() || Notification.permission !== 'granted') {
      console.warn('Notifications not permitted or not supported');
      return null;
    }

    try {
      // Check if service worker is active for more reliable background notifications
      if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
        navigator.serviceWorker.ready.then(registration => {
          registration.showNotification(title, {
            body: body,
            icon: icon,
            badge: 'icons/icon-192.png',
            tag: tag,
            renotify: true,
            requireInteraction: true,
            vibrate: [500, 250, 500, 250, 500],
            data: data
          });
        });
        return true;
      }

      // Standard desktop/mobile browser notification fallback
      const notification = new Notification(title, {
        body: body,
        icon: icon,
        tag: tag,
        renotify: true,
        requireInteraction: true,
        vibrate: [500, 250, 500, 250, 500],
        data: data
      });

      notification.onclick = function() {
        window.focus();
        this.close();
      };

      return notification;
    } catch (e) {
      console.error('Failed to dispatch notification:', e);
      return null;
    }
  }

  // Test notification specifically designed to verify forwarding to smartwatches
  sendTestNotification() {
    const lang = window.i18n ? window.i18n.getLanguage() : 'en';
    const t = (k, fallback) => (window.i18n ? window.i18n.t(k, fallback) : fallback);

    const title = `🔔 ${t('appName', 'SmartMed Care')} - ${t('testNotification', 'Test Alert')}`;
    const body = `${t('testNotificationSent', 'Test alert sent!')} Check your smartphone and connected smartwatch (Noise Icon 2, Apple Watch, or Wear OS).`;

    if (Notification.permission === 'granted') {
      this.sendMedicineNotification({
        title: title,
        body: body,
        tag: 'smartmed-test-' + Date.now()
      });
      if (window.alarmAudio) {
        window.alarmAudio.playToneBurst();
        window.alarmAudio.triggerVibration();
      }
      return true;
    } else {
      this.requestPermission().then(res => {
        if (res === 'granted') {
          this.sendMedicineNotification({
            title: title,
            body: body,
            tag: 'smartmed-test-' + Date.now()
          });
        }
      });
      return false;
    }
  }

  // Connected Devices Management
  getConnectedDevices() {
    try {
      const data = localStorage.getItem(this.devicesKey);
      if (data) return JSON.parse(data);
    } catch (e) {
      console.error('Error parsing connected devices:', e);
    }

    // Default current device
    const currentDevice = {
      id: 'dev_' + Date.now(),
      name: this.detectDeviceName(),
      type: 'smartphone',
      platform: navigator.platform || 'Browser Client',
      addedAt: new Date().toLocaleDateString(),
      status: 'active'
    };
    const defaultList = [currentDevice];
    this.saveConnectedDevices(defaultList);
    return defaultList;
  }

  saveConnectedDevices(devices) {
    localStorage.setItem(this.devicesKey, JSON.stringify(devices));
  }

  addDevice(name, type = 'smartphone') {
    const devices = this.getConnectedDevices();
    const newDev = {
      id: 'dev_' + Date.now(),
      name: name,
      type: type,
      platform: navigator.userAgent.includes('Mobile') ? 'Mobile Web / PWA' : 'Desktop Browser',
      addedAt: new Date().toLocaleDateString(),
      status: 'active'
    };
    devices.push(newDev);
    this.saveConnectedDevices(devices);
    return newDev;
  }

  removeDevice(id) {
    let devices = this.getConnectedDevices();
    devices = devices.filter(d => d.id !== id);
    this.saveConnectedDevices(devices);
    return devices;
  }

  detectDeviceName() {
    const ua = navigator.userAgent;
    if (/android/i.test(ua)) return 'Android Smartphone (Caregiver)';
    if (/iPad|iPhone|iPod/.test(ua)) return 'iPhone / iPad (Caregiver)';
    if (/Windows/i.test(ua)) return 'Nursing Home PC / Tablet (Windows)';
    if (/Macintosh/i.test(ua)) return 'Caregiver Mac Station';
    return 'Caregiver Browser Station';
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
