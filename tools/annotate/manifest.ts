import { defineTool } from '@handy/kit';

export default defineTool({
  id: 'annotate',
  name: { bg: 'Отбележи върху снимка', en: 'Mark up an image' },
  description: {
    bg: 'Сложи стрелки, рамки, текст и номера върху снимка или скрийншот, или скрий лични данни.',
    en: 'Add arrows, boxes, text and numbers to a photo or screenshot, or hide private details.',
  },
  icon: 'M20 11V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h6M20 20l-8-8M12 17v-5h5',
  accent: '#7a2e8e',
  accepts: ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/avif', 'image/bmp', 'image/heic'],
  load: () => import('./src/AnnotateTool.tsx'),
});
