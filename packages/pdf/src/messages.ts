import { defineMessages, kitMessages } from '@jackofsome/kit';
import type { Texts } from './locales/en.ts';

export const messages = defineMessages<Texts>(import.meta.glob<{ default: Texts }>('./locales/*.ts'), kitMessages);
