import type { OutputType } from '@jackofsome/image';
import { newFileName } from '@jackofsome/kit';

const EXTENSIONS: Record<OutputType, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

export const outputName = (name: string, type: OutputType) => newFileName(name, `.${EXTENSIONS[type]}`);
