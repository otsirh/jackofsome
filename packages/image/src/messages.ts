import { defineMessages } from '@jackofsome/kit';
import type { Texts } from './locales/en.ts';

/** What the tools that open images say alike. They fetch it along with their own: see `defineMessages`. */
export const imageMessages = defineMessages<Texts>(import.meta.glob<{ default: Texts }>('./locales/*.ts'));
