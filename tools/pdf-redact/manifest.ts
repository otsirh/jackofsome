import { defineTool } from '@jackofsome/kit';
import { description, name } from './about.ts';

export default defineTool({
  id: 'pdf-redact',
  name,
  description,
  icon: 'M4 6h16M4 18h10M4 10.5h16v3H4Z',
  accent: '#44607a',
  accepts: ['application/pdf'],
  load: () => import('./src/PdfRedactTool.tsx'),
});
