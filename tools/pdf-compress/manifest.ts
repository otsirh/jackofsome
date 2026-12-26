import { defineTool } from '@jackofsome/kit';
import { description, name } from './about.ts';

export default defineTool({
  id: 'pdf-compress',
  name,
  description,
  icon: 'M4 12h16M12 3v5.5M9 5.5l3 3 3-3M12 21v-5.5M9 18.5l3-3 3 3',
  accent: '#ad1f6e',
  accepts: ['application/pdf'],
  acceptsMany: ['application/pdf'],
  load: () => import('./src/PdfCompressTool.tsx'),
});
