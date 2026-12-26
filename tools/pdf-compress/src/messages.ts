import { imageMessages } from '@jackofsome/image';
import { defineMessages, kitMessages } from '@jackofsome/kit';
import { pdfMessages } from '@jackofsome/pdf';
import type { Texts } from './locales/en.ts';

export const messages = defineMessages<Texts>(import.meta.glob<{ default: Texts }>('./locales/*.ts'), imageMessages, pdfMessages, kitMessages);
