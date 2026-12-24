import { defineTool } from '@handy/kit';

export default defineTool({
  id: 'json',
  name: { bg: 'Подреди и провери JSON', en: 'Format and check JSON' },
  description: { bg: 'Разгледай JSON като дърво, подреди го или намери къде е счупен.', en: 'Browse JSON as a tree, format it, or find where it is broken.' },
  icon: 'M8 4c-3 0-3 2-3 4s0 4-2 4c2 0 2 2 2 4s0 4 3 4M16 4c3 0 3 2 3 4s0 4 2 4c-2 0-2 2-2 4s0 4-3 4',
  accent: '#9a4a00',
  accepts: ['application/json'],
  load: () => import('./src/JsonTool.tsx'),
});
