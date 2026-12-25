import { defineTool } from '@jackofsome/kit';
import { description, name } from './about.ts';

export default defineTool({
  id: 'json',
  name,
  description,
  icon: 'M8 4c-3 0-3 2-3 4s0 4-2 4c2 0 2 2 2 4s0 4 3 4M16 4c3 0 3 2 3 4s0 4 2 4c-2 0-2 2-2 4s0 4-3 4',
  accent: '#9a4a00',
  accepts: ['application/json'],
  load: () => import('./src/JsonTool.tsx'),
});
