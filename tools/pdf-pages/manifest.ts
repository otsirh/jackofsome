import { IMAGE_TYPES } from '@jackofsome/image/types';
import { defineTool } from '@jackofsome/kit';
import { description, name } from './about.ts';

export default defineTool({
  id: 'pdf-pages',
  name,
  description,
  icon: 'M4 3h7v8H4ZM13 13h7v8h-7ZM15 4h2a3 3 0 0 1 3 3v2M9 20H7a3 3 0 0 1-3-3v-2',
  accent: '#a8322d',
  accepts: ['application/pdf'],
  acceptsMany: ['application/pdf', ...IMAGE_TYPES],
  load: () => import('./src/PdfPagesTool.tsx'),
});
