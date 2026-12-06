/** Language names shown to the user, by code. Lang Compare and the alert language menu use the same names. */
export const LANG_NAME: Record<string, string> = {
  en: 'English', es: 'Español', fr: 'Français', de: 'Deutsch', ja: '日本語', zh: '中文', hi: 'हिन्दी', pt: 'Português', ko: '한국어',
}
/** The name of a language (中文, 日本語), or its code in capitals when we have no name for it. */
export const langName = (code: string) => LANG_NAME[code] ?? code.toUpperCase()

/** Languages the spoken alerts can be translated into, in menu order. */
export const ALERT_LANGS = ['en', 'es', 'fr', 'de', 'ja', 'zh', 'hi', 'pt', 'ko']

/** Languages Lang Compare can pair the English talk with. */
export const COMPARE_LANGS = ['zh', 'ja']
