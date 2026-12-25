import { defineMessages } from '@jackofsome/kit';
import type { Texts } from './locales/en.ts';

/** For the tools that show `ReadBackNotice` to fetch along with their own: see `defineMessages`. */
export const imageMessages = defineMessages<Texts>(import.meta.glob<{ default: Texts }>('./locales/*.ts'));
