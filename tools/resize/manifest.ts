import { IMAGE_TYPES } from '@jackofsome/image/types';
import { defineTool } from '@jackofsome/kit';
import { description, name } from './about.ts';

export default defineTool({
  id: 'resize',
  name,
  description,
  icon: 'M4 12h8v8H4ZM8 4h11a1 1 0 0 1 1 1v11M17 7l-4 4M13 7v4h4',
  accent: '#3a7d1c',
  accepts: IMAGE_TYPES,
  acceptsMany: IMAGE_TYPES,
  load: () => import('./src/ResizeTool.tsx'),
});
