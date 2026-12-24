import { defineTool } from '@handy/kit';

export default defineTool({
  id: 'pdf-sign',
  name: { bg: 'Попълни и подпиши PDF', en: 'Fill and sign PDF' },
  description: {
    bg: 'Попълни формуляр, сложи подпис и свали готовия файл.',
    en: 'Fill in a form, add your signature and download the result.',
  },
  icon: 'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z',
  accent: '#2146c7',
  accepts: ['application/pdf'],
  load: () => import('./src/PdfSignTool.tsx'),
});
