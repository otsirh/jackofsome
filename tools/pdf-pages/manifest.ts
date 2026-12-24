import { defineTool } from '@handy/kit';
import { description, name } from './about.ts';

const IMAGES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif', 'image/bmp', 'image/heic'];

export default defineTool({
  id: 'pdf-pages',
  name,
  description,
  icon: 'M4 3h7v8H4ZM13 13h7v8h-7ZM15 4h2a3 3 0 0 1 3 3v2M9 20H7a3 3 0 0 1-3-3v-2',
  accent: '#a8322d',
  accepts: ['application/pdf'],
  acceptsMany: ['application/pdf', ...IMAGES],
  load: () => import('./src/PdfPagesTool.tsx'),
});
