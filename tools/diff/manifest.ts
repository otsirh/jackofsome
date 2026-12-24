import { defineTool } from '@handy/kit';

export default defineTool({
  id: 'diff',
  name: { bg: 'Сравни текстове', en: 'Compare texts' },
  description: { bg: 'Виж какво точно се е променило между две версии.', en: 'See exactly what changed between two versions.' },
  icon: 'M4 5h7v14H4ZM13 5h7v14h-7M6 9h3M6 13h3M15 13h3',
  accent: '#0f766e',
  accepts: ['text/plain', 'text/markdown', 'text/csv'],
  load: () => import('./src/DiffTool.tsx'),
});
