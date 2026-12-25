import { defineTool } from '@jackofsome/kit';
import { description, name } from './about.ts';

export default defineTool({
  id: 'pdf-sign',
  name,
  description,
  icon: 'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z',
  accent: '#2146c7',
  accepts: ['application/pdf'],
  load: () => import('./src/PdfSignTool.tsx'),
});
