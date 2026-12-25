import { defineTool } from '@jackofsome/kit';
import { description, name } from './about.ts';

export default defineTool({
  id: 'diff',
  name,
  description,
  icon: 'M4 5h7v14H4ZM13 5h7v14h-7M6 9h3M6 13h3M15 13h3',
  accent: '#0f766e',
  accepts: ['text/plain', 'text/markdown', 'text/csv'],
  acceptsMany: ['text/plain', 'text/markdown', 'text/csv', 'application/json'],
  atMost: 2,
  load: () => import('./src/DiffTool.tsx'),
});
