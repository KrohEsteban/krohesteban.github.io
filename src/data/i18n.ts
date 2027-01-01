import es from './es.json';
import en from './en.json';

export type Content = typeof es;

const enContent: Content = en;

export const content = {
  es,
  en: enContent,
} as const;

export type Lang = keyof typeof content;

export const DEFAULT_LANG: Lang = 'es';
