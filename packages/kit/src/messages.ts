import { defineMessages } from './i18n.ts';
import type { Texts } from './locales/en.ts';

export const messages = defineMessages<Texts>(import.meta.glob<{ default: Texts }>('./locales/*.ts'));
