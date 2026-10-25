# SmartMed Care (ಸ್ಮಾರ್ಟ್‌ಮೆಡ್ ಕೇರ್)

**Modern, Multilingual Medicine Reminder & Caregiver Management System for Elderly People and Old-Age Homes.**

---

## 🌟 Quick Start Guide (For Complete Beginners)

You do **not** need to install complex build tools or database servers to run SmartMed Care. It runs directly in your browser.

### Option 1: Fast Python Local Server (Recommended for PWA & Notifications)
1. Open PowerShell or Command Prompt on your computer.
2. Run this command:
   ```powershell
   cd C:\Users\Windows\.gemini\antigravity\scratch\smartmed-care
   python -m http.server 8080
   ```
3. Open your browser (Google Chrome or Microsoft Edge) and navigate to:
   ```
   http://localhost:8080
   ```
4. Click the **"⚡ Load Sample Demo Data"** button in the top right to immediately see realistic old-age home residents and schedules!

### Option 2: Direct File Open
You can also navigate to `C:\Users\Windows\.gemini\antigravity\scratch\smartmed-care` in Windows File Explorer and double-click `index.html`.

---

## 📋 Features Overview

### 1. Medicine & Resident Management
* **Multi-Resident Support:** Register elderly residents with their room/bed number, age, gender, emergency contact phone, and medical notes/allergies.
* **Flexible Medicine Schedules:**
  * Resident name & medicine name (medicine names entered by caregivers are kept authentic and never translated incorrectly).
  * Dosage (e.g., 500mg, 1 tablet, 5ml).
  * Instructions (Before meals, After meals, With warm water, At bedtime, On empty stomach, or custom).
  * Start and end dates.
  * **Multiple reminder times per day** (e.g., 08:00, 14:00, 20:30).
  * **Repeat schedules:** Every day, weekdays, weekends, or specific days of the week.
* **Action Tracking:** Mark doses as **TAKEN** (logs caregiver timestamp), **SNOOZED** (5, 10, 15, or 30 mins), or **MISSED**.
* **Smart Dashboard:** Live timeline grouped by time of day (Morning 🌅, Afternoon ☀️, Evening 🌇, Night 🌙) with overdue warnings and compliance rates.

### 2. Alarm Clock System
* **Live Scheduler:** Ticking clock runs every 8 seconds checking scheduled doses.
* **Web Audio Synthesizer:** Pure synthesized audio chimes, gentle temple bells, and hospital beeps generated in-browser without external sound files.
* **Vibration Support:** Vibrates supported Android smartphones during alarms.
* **Fullscreen Alarm Modal:** Displays high-contrast text and extra-large touch buttons:
  * **[ TAKEN ]** (Big green button)
  * **[ SNOOZE ]** (Big orange button)
  * **[ DISMISS ]** (Dismiss button)
* **Duplicate Prevention:** Tracks doses with a unique key (`${scheduleId}_${date}_${time}`) so alarms never ring twice for the same dose.

### 3. 14 Languages Supported
Includes complete translations, proper Unicode fonts, and Right-to-Left (RTL) support:
1. **English** (`en`)
2. **Kannada** (`kn`) - Complete native Kannada script translations (ಔಷಧ, ನಿವಾಸಿ, ಎಚ್ಚರಿಕೆ, ಇತ್ಯಾದಿ).
3. **Hindi** (`hi`)
4. **Malayalam** (`ml`)
5. **Tamil** (`ta`)
6. **Telugu** (`te`)
7. **Urdu** (`ur`) - Right-to-Left (RTL)
8. **Arabic** (`ar`) - Right-to-Left (RTL)
9. **Bengali** (`bn`)
10. **Marathi** (`mr`)
11. **Gujarati** (`gu`)
12. **Punjabi** (`pa`)
13. **Odia** (`or`)
14. **Assamese** (`as`)

Language can be switched instantly from the header dropdown without page reloads and without losing unsaved form fields.

---

## ⌚ Smartphone & Smartwatch Connection Guide

SmartMed Care uses **standard smartphone notification forwarding** to send medicine alerts to smartwatches:

```
SmartMed Website / PWA 
      │ (Browser Notification)
      ▼
Caregiver Smartphone (Android / iPhone)
      │ (Bluetooth / Companion App)
      ▼
Smartwatch Wristband (Noise Icon 2, Apple Watch, Wear OS)
```

### Noise Icon 2 Setup
1. Install and open the **NoiseFit** app on the smartphone paired with the Noise Icon 2.
2. Go to **Device** &rarr; **Notifications & Alerts**.
3. Under App Notifications, enable your mobile browser (e.g. **Chrome** or **Edge**).
4. Keep Bluetooth enabled and grant notification access permissions.
5. On the SmartMed Care website, click **"Send Test Alert to Phone & Watch"** in the Device Connections tab. The alert will vibrate your watch!

### Apple Watch Setup
1. Open the **Watch** app on your paired iPhone.
2. Tap **Notifications**.
3. Scroll down to **"Mirror iPhone Alerts From"**.
4. Ensure notifications for your browser (**Safari** or **Chrome**) are turned **ON**.

### Wear OS / Samsung Galaxy Watch Setup
1. Open the **Galaxy Wearable** or **Wear OS** companion app on your phone.
2. Go to **Watch Settings** &rarr; **Notifications** &rarr; **App Notifications**.
3. Enable notifications for your web browser.

---

## ⚠️ Important Browser Limitations & Realities

* **Audio Autoplay Rules:** All modern browsers require a user interaction (a click or tap anywhere on the page) before audio can play. SmartMed Care unlocks the audio synthesizer as soon as you click any button.
* **Background Tabs & Lock Screens:** Mobile operating systems (iOS and Android) throttle or suspend JavaScript timers in background browser tabs to save battery. While browser push notifications will appear, a website **cannot guarantee an unmissable loud alarm siren if the phone screen is locked or in silent mode**.
* **When is a Native App Needed?** If an old-age home requires guaranteed sirens on locked caregiver phones even in Do-Not-Disturb mode, a native Android/iOS app with foreground alarm services (`USE_EXACT_ALARM`) would be required.

---

## ☁️ Optional Firebase Cloud Sync Setup

By default, SmartMed Care works 100% offline using secure browser storage. To enable multi-caregiver real-time sync:

1. Go to [https://console.firebase.google.com/](https://console.firebase.google.com/) and create a free project.
2. In the Firebase console, go to **Project Settings** &rarr; **General** &rarr; **Your Apps** &rarr; Click the **Web (`</>`)** icon.
3. Copy the `firebaseConfig` object.
4. In SmartMed Care, navigate to **Settings** &rarr; **Configure Firebase Credentials**.
5. Paste your config and specify your **Facility ID** (e.g. `shanti_dham_care_01`).
6. Deploy the included `firestore.rules` file to your Firebase console to ensure Home A's residents are isolated from Home B.
