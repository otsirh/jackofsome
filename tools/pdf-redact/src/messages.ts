import { imageMessages } from '@handy/image';
import { defineMessages } from '@handy/kit';
import type { Texts } from './locales/en.ts';

export const messages = defineMessages<Texts>(import.meta.glob<{ default: Texts }>('./locales/*.ts'), imageMessages);
