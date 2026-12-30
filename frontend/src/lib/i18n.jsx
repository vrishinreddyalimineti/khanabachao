import React, { createContext, useContext, useState } from 'react';

const TRANSLATIONS = {
  en: {
    brand: 'KhanaBachao',
    tagline: 'Smarter Stock. Less Waste. Better Business.',
    overview: 'OVERVIEW',
    operations: 'OPERATIONS',
    intelligence: 'INTELLIGENCE',
    management: 'MANAGEMENT',
    system: 'SYSTEM',
    dashboard: 'Dashboard',
    todayActions: "Today's Actions",
    inventory: 'Inventory',
    sales: 'Record Sales',
    requests: 'Invisible Demand',
    barcode: 'Barcode In / Out',
    verification: 'Stock Verification',
    planner: 'Budget Planning',
    forecasts: 'Demand Forecasting',
    rescue: 'Rescue Planner',
    deals: 'Customer Deals',
    donations: 'Donations',
    expiry: 'Expiry & Waste',
    suppliers: 'Suppliers',
    orders: 'Purchase Orders',
    imports: 'Import Dataset',
    activity: 'Activity History',
    alerts: 'Alerts',
    settings: 'Store Settings',
    logout: 'Sign Out',
    addProduct: 'Add Product',
    addFirstProduct: 'Add your first product',
    noProductsYet: 'No products yet',
    recordSale: 'Record Sale',
    voiceEntry: 'Voice Entry',
    generatePlan: 'Generate Purchase Plan',
    assistant: 'KhanaBachao Assistant',
  },
  hi: {
    brand: 'KhanaBachao',
    tagline: 'समझदार स्टॉक। कम बर्बादी। बेहतर व्यापार।',
    overview: 'अवलोकन',
    operations: 'दैनिक कार्य',
    intelligence: 'बुद्धिमत्ता',
    management: 'प्रबंधन',
    system: 'सिस्टम',
    dashboard: 'डैशबोर्ड',
    todayActions: 'आज के कार्य',
    inventory: 'इन्वेंटरी',
    sales: 'बिक्री दर्ज करें',
    requests: 'अदृश्य मांग (छूटी बिक्री)',
    barcode: 'बारकोड इन / आउट',
    verification: 'स्टॉक सत्यापन',
    planner: 'बजट प्लानिंग',
    forecasts: 'मांग पूर्वानुमान',
    rescue: 'रेस्क्यू प्लानर',
    deals: 'ग्राहक ऑफर',
    donations: 'दान',
    expiry: 'एक्सपायरी और बर्बादी',
    suppliers: 'आपूर्तिकर्ता',
    orders: 'खरीद ऑर्डर',
    imports: 'डेटासेट आयात करें',
    activity: 'गतिविधि इतिहास',
    alerts: 'अलर्ट',
    settings: 'स्टोर सेटिंग्स',
    logout: 'लॉग आउट',
    addProduct: 'उत्पाद जोड़ें',
    addFirstProduct: 'अपना पहला उत्पाद जोड़ें',
    noProductsYet: 'अभी कोई उत्पाद नहीं है',
    recordSale: 'बिक्री दर्ज करें',
    voiceEntry: 'वॉयस एंट्री',
    generatePlan: 'खरीद योजना बनाएं',
    assistant: 'KhanaBachao सहायक',
  },
  te: {
    brand: 'KhanaBachao',
    tagline: 'తెలివైన స్టాక్. తక్కువ వృథా. మెరుగైన వ్యాపారం.',
    overview: 'అవలోకనం',
    operations: 'రోజువారీ పనులు',
    intelligence: 'విశ్లేషణ',
    management: 'నిర్వహణ',
    system: 'సిస్టమ్',
    dashboard: 'డాష్‌బోర్డ్',
    todayActions: 'ఈరోజు పనులు',
    inventory: 'ఇన్వెంటరీ',
    sales: 'అమ్మకాలు నమోదు',
    requests: 'అదృశ్య డిమాండ్',
    barcode: 'బార్‌కోడ్ ఇన్ / అవుట్',
    verification: 'స్టాక్ తనిఖీ',
    planner: 'బడ్జెట్ ప్లానింగ్',
    forecasts: 'డిమాండ్ అంచనా',
    rescue: 'రెస్క్యూ ప్లానర్',
    deals: 'కస్టమర్ ఆఫర్లు',
    donations: 'దానాలు',
    expiry: 'గడువు & వృథా',
    suppliers: 'సప్లయర్లు',
    orders: 'కొనుగోలు ఆర్డర్లు',
    imports: 'డేటాసెట్ దిగుమతి',
    activity: 'కార్యాచరణ చరిత్ర',
    alerts: 'హెచ్చరికలు',
    settings: 'స్టోర్ సెట్టింగ్స్',
    logout: 'లాగ్ అవుట్',
    addProduct: 'ఉత్పత్తి జోడించు',
    addFirstProduct: 'మీ మొదటి ఉత్పత్తిని జోడించండి',
    noProductsYet: 'ఇంకా ఉత్పత్తులు లేవు',
    recordSale: 'అమ్మకం నమోదు',
    voiceEntry: 'వాయిస్ ఎంట్రీ',
    generatePlan: 'కొనుగోలు ప్రణాళిక రూపొందించు',
    assistant: 'KhanaBachao సహాయకుడు',
  },
};

const I18nContext = createContext({ lang: 'en', setLang: () => {}, t: (k) => k });

export function I18nProvider({ children }) {
  const [lang, setLangState] = useState(() => localStorage.getItem('kb_lang') || 'en');

  const setLang = (next) => {
    setLangState(next);
    localStorage.setItem('kb_lang', next);
  };

  const t = (key) => TRANSLATIONS[lang]?.[key] || TRANSLATIONS.en[key] || key;

  return (
    <I18nContext.Provider value={{ lang, setLang, t }}>
      {children}
    </I18nContext.Provider>
  );
}

export function useI18n() {
  return useContext(I18nContext);
}
