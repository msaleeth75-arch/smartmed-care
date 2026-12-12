/**
 * SmartMed Care - Optional Runtime Configuration Template
 *
 * For GitHub Pages / static hosting:
 * 1. Copy this file to `js/config.local.js` (gitignored) OR paste your Firebase Web Config
 *    in the app's Settings -> Firebase Cloud Sync modal.
 * 2. Firebase Web API keys identify your Firebase project; actual data security and admin
 *    roles are enforced server-side by `firestore.rules` and Firebase Auth.
 * 3. NEVER put admin passwords, service-account JSONs, or private AI API secrets here.
 */

window.SMARTMED_RUNTIME_CONFIG = {
  firebase: null,
  // Example:
  // firebase: {
  //   apiKey: "AIzaSy...",
  //   authDomain: "your-project.firebaseapp.com",
  //   projectId: "your-project",
  //   storageBucket: "your-project.appspot.com",
  //   messagingSenderId: "1234567890",
  //   appId: "1:1234567890:web:abcdef"
  // },
  defaultFacilityId: 'facility_mangalore_01',
  vapidPublicKey: '' // Optional: Web Push VAPID public key if using a push server
};
