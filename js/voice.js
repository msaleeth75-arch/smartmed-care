/**
 * SmartMed Care - Multilingual SpeechSynthesis Voice Reminder Engine
 * Automatically speaks medicine reminders aloud when alarms trigger.
 * Features customizable user names, language detection, device voice matching, and fallback handling.
 */

class VoiceReminderManager {
  constructor() {
    this.isSupported = 'speechSynthesis' in window;
    this.voices = [];
    this.isVoiceEnabled = localStorage.getItem('smartmed_voice_enabled') !== 'false';
    this.userName = localStorage.getItem('smartmed_user_name') || 'Allan';
    this.voiceVolume = parseFloat(localStorage.getItem('smartmed_voice_volume') || '1.0');
    this.voiceRate = parseFloat(localStorage.getItem('smartmed_voice_rate') || '0.92');
    this.selectedVoiceURI = localStorage.getItem('smartmed_voice_uri') || '';

    // Language to BCP-47 locale map
    this.localeMap = {
      en: ['en-US', 'en-GB', 'en-IN', 'en-AU', 'en-CA', 'en'],
      kn: ['kn-IN', 'kn'],
      hi: ['hi-IN', 'hi'],
      ml: ['ml-IN', 'ml'],
      ta: ['ta-IN', 'ta-LK', 'ta-SG', 'ta'],
      te: ['te-IN', 'te'],
      ur: ['ur-PK', 'ur-IN', 'ur'],
      ar: ['ar-SA', 'ar-EG', 'ar-AE', 'ar-QA', 'ar'],
      bn: ['bn-IN', 'bn-BD', 'bn'],
      mr: ['mr-IN', 'mr'],
      gu: ['gu-IN', 'gu'],
      pa: ['pa-IN', 'pa-PK', 'pa'],
      or: ['or-IN', 'or'],
      as: ['as-IN', 'as'],
      fr: ['fr-FR', 'fr-CA', 'fr-BE', 'fr-CH', 'fr'],
      es: ['es-ES', 'es-MX', 'es-US', 'es-AR', 'es'],
      de: ['de-DE', 'de-AT', 'de-CH', 'de']
    };

    this.init();
  }

  init() {
    if (!this.isSupported) {
      console.warn('SpeechSynthesis API is not supported in this browser.');
      return;
    }

    this.loadVoices();

    // Chrome and modern browsers populate speech voices asynchronously
    if (window.speechSynthesis.onvoiceschanged !== undefined) {
      window.speechSynthesis.onvoiceschanged = () => {
        this.loadVoices();
      };
    }
  }

  loadVoices() {
    if (!this.isSupported) return;
    this.voices = window.speechSynthesis.getVoices() || [];
    window.dispatchEvent(new CustomEvent('smartmed:voicesLoaded', { detail: { count: this.voices.length } }));
  }

  getAvailableVoices() {
    if (!this.isSupported) return [];
    if (!this.voices || this.voices.length === 0) {
      this.voices = window.speechSynthesis.getVoices() || [];
    }
    return this.voices;
  }

  // Find best speech voice installed on the device for the given language code
  findBestVoiceForLanguage(langCode) {
    const allVoices = this.getAvailableVoices();
    if (allVoices.length === 0) {
      return { voice: null, isNative: false };
    }

    // 1. If user picked a specific custom voice URI, try that first
    if (this.selectedVoiceURI) {
      const explicitVoice = allVoices.find(v => v.voiceURI === this.selectedVoiceURI);
      if (explicitVoice) {
        return { voice: explicitVoice, isNative: true };
      }
    }

    const preferredLocales = this.localeMap[langCode] || [langCode];

    // 2. Exact language match (e.g., 'kn-IN' or 'kn')
    for (const loc of preferredLocales) {
      const match = allVoices.find(v => {
        const vLang = v.lang.replace('_', '-').toLowerCase();
        const target = loc.toLowerCase();
        return vLang === target || vLang.startsWith(target + '-');
      });
      if (match) {
        return { voice: match, isNative: true };
      }
    }

    // 3. Prefix match (e.g. 'fr' matches 'fr-FR' or 'fr-CA')
    const primaryPrefix = langCode.toLowerCase().split('-')[0];
    const prefixMatch = allVoices.find(v => v.lang.replace('_', '-').toLowerCase().startsWith(primaryPrefix));
    if (prefixMatch) {
      return { voice: prefixMatch, isNative: true };
    }

    // No native voice found for this language on this device
    return { voice: null, isNative: false };
  }

  // Constructs the spoken text in the selected language
  getReminderMessage(langCode, personName, medicineName, dosage) {
    const name = (personName && personName.trim()) ? personName.trim() : (this.userName || 'Allan');
    const medDesc = medicineName ? (dosage ? `${medicineName}, ${dosage}` : medicineName) : '';

    const lang = langCode || (window.i18n ? window.i18n.getLanguage() : 'en');
    const template = window.i18n ? window.i18n.t('voiceAlertTemplate') : "{name}, it's time to take your medicine. Please take your scheduled dose now: {medicine}.";

    let message = template
      .replace('{name}', name)
      .replace('{medicine}', medDesc);

    // Clean up empty medicine placeholder if needed
    message = message.replace(/:\s*\./, '.').replace(/:\s*$/, '.');
    return message;
  }

  // Speak aloud automatically
  speakReminder({ personName, medicineName, dosage, langCode, onStart, onEnd, onError }) {
    if (!this.isSupported) {
      console.warn('Speech synthesis unsupported.');
      return { spoken: false, reason: 'unsupported' };
    }

    const lang = langCode || (window.i18n ? window.i18n.getLanguage() : 'en');
    const message = this.getReminderMessage(lang, personName, medicineName, dosage);

    if (!this.isVoiceEnabled) {
      console.log('Voice reminders disabled in settings.');
      return { spoken: false, reason: 'disabled', text: message };
    }

    const voiceResult = this.findBestVoiceForLanguage(lang);

    if (!voiceResult.voice) {
      console.warn(`No native speech engine voice installed on this device for '${lang}'. Fallback to text banner.`);
      window.dispatchEvent(new CustomEvent('smartmed:voiceUnavailable', {
        detail: { lang, text: message, reason: 'no-voice-installed' }
      }));
      return {
        spoken: false,
        reason: 'no-voice-installed',
        text: message,
        fallbackNotice: window.i18n ? window.i18n.t('voiceUnavailableNotice') : 'Voice for this language is not installed on this device. Displaying reminder as text.'
      };
    }

    try {
      // Cancel any ongoing speech to avoid voice queue overlap
      window.speechSynthesis.cancel();

      const utterance = new SpeechSynthesisUtterance(message);
      utterance.voice = voiceResult.voice;
      utterance.lang = voiceResult.voice.lang;
      utterance.volume = this.voiceVolume;
      utterance.rate = this.voiceRate;
      utterance.pitch = 1.0;

      utterance.onstart = () => {
        if (onStart) onStart();
      };

      utterance.onend = () => {
        if (onEnd) onEnd();
      };

      utterance.onerror = (e) => {
        console.error('SpeechSynthesis error:', e);
        if (onError) onError(e);
      };

      window.speechSynthesis.speak(utterance);
      return { spoken: true, voice: voiceResult.voice.name, text: message };
    } catch (err) {
      console.error('Failed to trigger speech synthesis:', err);
      if (onError) onError(err);
      return { spoken: false, reason: 'error', error: err.message, text: message };
    }
  }

  // Stop current speaking
  stopSpeaking() {
    if (this.isSupported && window.speechSynthesis.speaking) {
      window.speechSynthesis.cancel();
    }
  }

  // Test voice reminder with current configuration
  testVoice(langCode, customName = null) {
    const lang = langCode || (window.i18n ? window.i18n.getLanguage() : 'en');
    const name = customName || this.userName || 'Allan';
    const sampleMed = lang === 'kn' ? 'ಮೆಟ್‌ಫಾರ್ಮಿನ್' : (lang === 'hi' ? 'मेटफॉर्मिन' : 'Metformin');
    const sampleDosage = '500mg';

    return this.speakReminder({
      personName: name,
      medicineName: sampleMed,
      dosage: sampleDosage,
      langCode: lang
    });
  }

  // Preference mutators
  setUserName(name) {
    this.userName = (name && name.trim()) ? name.trim() : 'Allan';
    localStorage.setItem('smartmed_user_name', this.userName);
  }

  getUserName() {
    return this.userName;
  }

  setVoiceEnabled(enabled) {
    this.isVoiceEnabled = !!enabled;
    localStorage.setItem('smartmed_voice_enabled', this.isVoiceEnabled.toString());
  }

  setVoiceVolume(vol) {
    this.voiceVolume = Math.max(0, Math.min(1, parseFloat(vol)));
    localStorage.setItem('smartmed_voice_volume', this.voiceVolume.toString());
  }

  setVoiceRate(rate) {
    this.voiceRate = Math.max(0.5, Math.min(1.5, parseFloat(rate)));
    localStorage.setItem('smartmed_voice_rate', this.voiceRate.toString());
  }

  setSelectedVoiceURI(uri) {
    this.selectedVoiceURI = uri || '';
    localStorage.setItem('smartmed_voice_uri', this.selectedVoiceURI);
  }
}

window.voiceReminder = new VoiceReminderManager();
