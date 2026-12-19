/**
 * Lightweight English & Hindi i18n Dictionary (Phase 10, gated behind i18n_hi for Hindi).
 */

export type SupportedLocale = "en" | "hi";

export const TRANSLATIONS = {
  en: {
    "serviceDesk.title": "Service Desk & SLA Portal",
    "serviceDesk.subtitle": "Support queues, SLA timers, internal notes, canned responses & KB links",
    "serviceDesk.submitRequest": "Submit Service Request",
    "serviceDesk.createQueue": "Create Queue",
    "serviceDesk.slaBreached": "SLA Breached",
    "serviceDesk.slaOnTrack": "SLA On Track",
    "serviceDesk.internalNote": "Internal Agent Note",
    "serviceDesk.publicReply": "Public Reply",
    "notifications.quietHours": "Quiet Hours & Digest Preferences",
  },
  hi: {
    "serviceDesk.title": "सेवा डेस्क और SLA पोर्टल",
    "serviceDesk.subtitle": "सहायता कतारें, SLA टाइमर, आंतरिक नोट्स, तैयार उत्तर और ज्ञान आधार लिंक",
    "serviceDesk.submitRequest": "सेवा अनुरोध सबमिट करें",
    "serviceDesk.createQueue": "कतार बनाएँ",
    "serviceDesk.slaBreached": "SLA उल्लंघन",
    "serviceDesk.slaOnTrack": "SLA समय पर",
    "serviceDesk.internalNote": "आंतरिक एजेंट नोट",
    "serviceDesk.publicReply": "सार्वजनिक उत्तर",
    "notifications.quietHours": "शांत समय और डाइजेस्ट प्राथमिकताएँ",
  },
} as const;

export type TranslationKey = keyof typeof TRANSLATIONS.en;

export function t(locale: SupportedLocale, key: TranslationKey): string {
  return TRANSLATIONS[locale]?.[key] ?? TRANSLATIONS.en[key];
}
