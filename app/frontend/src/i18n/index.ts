import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'

import { saveUiPrefs } from '../lib/uiPrefs'
import en from './en.json'
import ro from './ro.json'

export const LANGUAGES = ['ro', 'en'] as const
export type Language = (typeof LANGUAGES)[number]

const STORAGE_KEY = 'spia.language'

export function storedLanguage(): Language {
  const stored = globalThis.localStorage?.getItem(STORAGE_KEY)
  return stored === 'en' ? 'en' : 'ro' // Romanian is the default (SRS RNF21)
}

void i18n.use(initReactI18next).init({
  resources: { ro: { translation: ro }, en: { translation: en } },
  lng: storedLanguage(),
  fallbackLng: 'ro',
  interpolation: { escapeValue: false }, // React already escapes
  returnNull: false,
})

export function setLanguage(language: Language): void {
  saveUiPrefs({ language })
  void i18n.changeLanguage(language)
  document.documentElement.lang = language
}

export default i18n
