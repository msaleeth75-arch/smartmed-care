/**
 * SmartMed Care - Core Security, Validation, Crypto & Lazy-Loader Utilities
 * Zero external dependencies. Designed for performance, XSS protection, and input validation.
 */

(function () {
  const loadedScripts = new Map();

  function escapeHTML(value) {
    if (value === null || value === undefined) return '';
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function sanitizeText(value, maxLen = 200) {
    if (value === null || value === undefined) return '';
    return String(value).replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, maxLen);
  }

  function validateEmail(email) {
    if (!email || typeof email !== 'string') return false;
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());
  }

  function validatePassword(password) {
    if (!password || typeof password !== 'string') {
      return { valid: false, reason: 'Password is required.' };
    }
    if (password.length < 8) {
      return { valid: false, reason: 'Password must be at least 8 characters long.' };
    }
    return { valid: true };
  }

  function generateId(prefix = 'id') {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
      return `${prefix}_${window.crypto.randomUUID().slice(0, 12)}`;
    }
    return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  }

  function getLocalDateStr(date = new Date()) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function bytesToHex(buffer) {
    return Array.from(new Uint8Array(buffer))
      .map(b => b.toString(16).padStart(2, '0'))
      .join('');
  }

  function hexToBytes(hex) {
    const bytes = new Uint8Array(hex.length / 2);
    for (let i = 0; i < hex.length; i += 2) {
      bytes[i / 2] = parseInt(hex.substr(i, 2), 16);
    }
    return bytes;
  }

  // Salted PBKDF2 password hashing via Web Crypto API (never stores plain-text passwords)
  async function hashPassword(password, existingSaltHex = null) {
    const saltBytes = existingSaltHex
      ? hexToBytes(existingSaltHex)
      : window.crypto.getRandomValues(new Uint8Array(16));
    const saltHex = bytesToHex(saltBytes);

    if (window.crypto && window.crypto.subtle) {
      const enc = new TextEncoder();
      const keyMaterial = await window.crypto.subtle.importKey(
        'raw',
        enc.encode(password),
        'PBKDF2',
        false,
        ['deriveBits']
      );
      const derivedBits = await window.crypto.subtle.deriveBits(
        {
          name: 'PBKDF2',
          salt: saltBytes,
          iterations: 100000,
          hash: 'SHA-256'
        },
        keyMaterial,
        256
      );
      return {
        algo: 'PBKDF2-SHA256',
        salt: saltHex,
        hash: bytesToHex(derivedBits)
      };
    }

    throw new Error('Web Crypto API is unavailable in this browser context. Use HTTPS or localhost.');
  }

  async function verifyPassword(password, saltHex, expectedHash) {
    const derived = await hashPassword(password, saltHex);
    if (derived.hash.length !== expectedHash.length) return false;
    // Constant-time comparison
    let diff = 0;
    for (let i = 0; i < derived.hash.length; i++) {
      diff |= derived.hash.charCodeAt(i) ^ expectedHash.charCodeAt(i);
    }
    return diff === 0;
  }

  // Deduplicated lazy script loader
  function loadScriptOnce(src) {
    if (loadedScripts.has(src)) {
      return loadedScripts.get(src);
    }
    const promise = new Promise((resolve, reject) => {
      const existing = document.querySelector(`script[src="${src}"]`);
      if (existing && existing.dataset.loaded === 'true') {
        resolve();
        return;
      }
      const script = document.createElement('script');
      script.src = src;
      script.async = true;
      script.onload = () => {
        script.dataset.loaded = 'true';
        resolve();
      };
      script.onerror = () => {
        loadedScripts.delete(src);
        reject(new Error(`Failed to load module: ${src}`));
      };
      document.head.appendChild(script);
    });
    loadedScripts.set(src, promise);
    return promise;
  }

  // Non-blocking accessible toast feedback
  function showToast(message, type = 'info', duration = 3800) {
    let container = document.getElementById('smartmed-toast-container');
    if (!container) {
      container = document.createElement('div');
      container.id = 'smartmed-toast-container';
      container.className = 'toast-container';
      container.setAttribute('aria-live', 'polite');
      document.body.appendChild(container);
    }

    const toast = document.createElement('div');
    toast.className = `toast-item toast-${type}`;
    const icons = { success: '✅', error: '⚠️', warning: '🔔', info: 'ℹ️' };

    const iconSpan = document.createElement('span');
    iconSpan.className = 'toast-icon';
    iconSpan.textContent = icons[type] || icons.info;

    const textSpan = document.createElement('span');
    textSpan.className = 'toast-text';
    textSpan.textContent = message;

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'toast-close';
    closeBtn.setAttribute('aria-label', 'Dismiss');
    closeBtn.textContent = '×';
    closeBtn.onclick = () => toast.remove();

    toast.appendChild(iconSpan);
    toast.appendChild(textSpan);
    toast.appendChild(closeBtn);
    container.appendChild(toast);

    requestAnimationFrame(() => toast.classList.add('toast-visible'));

    if (duration > 0) {
      setTimeout(() => {
        toast.classList.remove('toast-visible');
        setTimeout(() => toast.remove(), 220);
      }, duration);
    }
  }

  window.smartUtils = {
    escapeHTML,
    sanitizeText,
    validateEmail,
    validatePassword,
    generateId,
    getLocalDateStr,
    hashPassword,
    verifyPassword,
    loadScriptOnce,
    showToast
  };
})();
