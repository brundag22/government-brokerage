import React, { createContext, useContext, useState, useEffect } from 'react';

const LANG_KEY = 'govbridge_lang';

const MESSAGES = {
  en: {
    brandSub: 'Assisted Certificate Service (Pilot)',
    nonGovBanner: 'Not affiliated with any government agency · Fees, rules, and timelines marked "Sample" are unverified.',
    testMoneyLabel: 'Test Money (not real escrow)',
    sampleBadge: 'Sample / Unverified',
    verifiedBadge: 'Verified Data',
    currentStatus: 'Current Status',
    whoActsNext: 'Who Acts Next',
    overviewVerify: 'Services & Verify',
    signIn: 'Sign In',
    createAccount: 'Create Account',
    signOut: 'Sign Out',
    verifyRef: 'Check Status',
    browseServices: 'Browse Services',
    startApplication: 'Start Application',
    backToCatalog: 'Back to Services',
    eligibility: 'Eligibility',
    documentsNeeded: 'Documents Needed',
    feeBreakdown: 'Fee Breakdown',
    estimatedTimeline: 'Estimated Timeline',
    messages: 'Messages',
    sendMessage: 'Send',
    noMessages: 'No messages yet. Ask a question about your request.',
    verifyEmail: 'Verify Email',
    forgotPassword: 'Forgot Password?',
    resetPassword: 'Reset Password',
    citizenPortalTitle: 'Your Certificate Requests',
    agentPortalTitle: 'Agent Work Queue',
    adminPortalTitle: 'Admin Control Center',
    retry: 'Retry Connection',
    langToggle: 'ಕನ್ನಡ',
  },
  kn: {
    brandSub: 'ಸಹಾಯಕ ಪ್ರಮಾಣಪತ್ರ ಸೇವೆ (ಪೈಲಟ್)',
    nonGovBanner: 'ಯಾವುದೇ ಸರ್ಕಾರಿ ಸಂಸ್ಥೆಯೊಂದಿಗೆ ಸಂಬಂಧಿಸಿಲ್ಲ · "ಮಾದರಿ" ಎಂದು ಗುರುತಿಸಲಾದ ಶುಲ್ಕ/ನಿಯಮಗಳು ದೃಢೀಕರಿಸಲಾಗಿಲ್ಲ.',
    testMoneyLabel: 'ಪರೀಕ್ಷಾ ಹಣ (ನಿಜವಾದ ಎಸ್ಕ್ರೋ ಅಲ್ಲ)',
    sampleBadge: 'ಮಾದರಿ / ಅಪರಿಶೀಲಿತ',
    verifiedBadge: 'ದೃಢೀಕೃತ ಡೇಟಾ',
    currentStatus: 'ಪ್ರಸ್ತುತ ಸ್ಥಿತಿ',
    whoActsNext: 'ಮುಂದೆ ಯಾರು ಕ್ರಮ ಕೈಗೊಳ್ಳುತ್ತಾರೆ',
    overviewVerify: 'ಸೇವೆಗಳು ಮತ್ತು ಸ್ಥಿತಿ',
    signIn: 'ಸೈನ್ ಇನ್',
    createAccount: 'ಖಾತೆ ತೆರೆಯಿರಿ',
    signOut: 'ಸೈನ್ ಔಟ್',
    verifyRef: 'ಸ್ಥಿತಿ ಪರಿಶೀಲಿಸಿ',
    browseServices: 'ಸೇವೆಗಳನ್ನು ನೋಡಿ',
    startApplication: 'ಅರ್ಜಿ ಪ್ರಾರಂಭಿಸಿ',
    backToCatalog: 'ಸೇವೆಗಳಿಗೆ ಹಿಂತಿರುಗಿ',
    eligibility: 'ಅರ್ಹತೆ',
    documentsNeeded: 'ಬೇಕಾದ ದಾಖಲೆಗಳು',
    feeBreakdown: 'ಶುಲ್ಕ ವಿವರ',
    estimatedTimeline: 'ಅಂದಾಜು ಅವಧಿ',
    messages: 'ಸಂದೇಶಗಳು',
    sendMessage: 'ಕಳುಹಿಸಿ',
    noMessages: 'ಇನ್ನೂ ಯಾವುದೇ ಸಂದೇಶಗಳಿಲ್ಲ. ನಿಮ್ಮ ಅರ್ಜಿಯ ಬಗ್ಗೆ ಪ್ರಶ್ನೆ ಕೇಳಿ.',
    verifyEmail: 'ಇಮೇಲ್ ದೃಢೀಕರಿಸಿ',
    forgotPassword: 'ಪಾಸ್‌ವರ್ಡ್ ಮರೆತಿರಾ?',
    resetPassword: 'ಪಾಸ್‌ವರ್ಡ್ ಮರುಹೊಂದಿಸಿ',
    citizenPortalTitle: 'ನಿಮ್ಮ ಪ್ರಮಾಣಪತ್ರ ಅರ್ಜಿಗಳು',
    agentPortalTitle: 'ಏಜೆಂಟ್ ಕಾರ್ಯ ಸರತಿ',
    adminPortalTitle: 'ಆಡಳಿತ ನಿಯಂತ್ರಣ ಕೇಂದ್ರ',
    retry: 'ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ',
    langToggle: 'EN',
  },
};

const I18nContext = createContext({
  lang: 'en',
  setLang: () => {},
  toggleLang: () => {},
  t: (k) => MESSAGES.en[k] || k,
});

export function I18nProvider({ children }) {
  const [lang, setLang] = useState(() => {
    try {
      const saved = localStorage.getItem(LANG_KEY);
      return saved === 'kn' ? 'kn' : 'en';
    } catch {
      return 'en';
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(LANG_KEY, lang);
    } catch { /* ignore */ }
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('lang', lang);
    }
  }, [lang]);

  const toggleLang = () => setLang((prev) => (prev === 'en' ? 'kn' : 'en'));
  const t = (key) => MESSAGES[lang]?.[key] || MESSAGES.en[key] || key;

  return (
    <I18nContext.Provider value={{ lang, setLang, toggleLang, t }}>
      {children}
    </I18nContext.Provider>
  );
}

export function useI18n() {
  return useContext(I18nContext);
}
