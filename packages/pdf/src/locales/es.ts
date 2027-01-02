import type { Texts } from './en.ts';

const texts: Texts = {
  title: 'Este archivo está protegido con contraseña',
  password: 'Contraseña',
  show: 'Mostrar contraseña',
  wrong: 'Contraseña incorrecta. Inténtalo de nuevo.',
  open: 'Abrir',
  cancel: 'Cancelar',
  otherLock: 'Este PDF está protegido. Solo pueden abrirlo ciertas personas o ciertos programas, y aquí no se abre con ninguna contraseña. Si se te abre con otro programa y su propietario lo permite, guarda desde allí una copia sin esa protección o imprímelo como PDF, y abre aquí el archivo nuevo.',
  notYet: 'Esta página aún no se puede mostrar completa.',
  unread: 'Algo de esta página no se puede mostrar aquí. Sigue en el archivo.',
  unshown: 'Esta página no se puede mostrar aquí. Su contenido sigue en el archivo.',
  pagesMissing: 'Este PDF no está completo: faltan algunas páginas. El archivo nuevo solo tendrá las páginas que quedan. Si necesitas las que faltan, descarga el PDF de nuevo o pide que te envíen otro.',
  print: 'Para imprimir, descarga el PDF e imprime ese archivo.',
  portfolio: 'Este PDF es una cartera (portfolio): sus documentos son archivos adjuntos y esta herramienta solo trabaja con la portada. Guarda los que necesites con Adobe Reader y ábrelos aquí.',
  wrapper: 'Este PDF es solo una portada. El documento en sí está dentro y protegido: solo pueden abrirlo ciertas personas o ciertos programas, y esta herramienta no puede. Si se te abre con otro programa y su propietario lo permite, guarda desde allí una copia sin esa protección o imprímelo como PDF, y abre aquí el archivo nuevo.',
  lockedFiles: 'Los archivos adjuntos a este PDF están protegidos con contraseña. No estarán en el archivo nuevo, pero puedes seguir abriéndolos desde el original, por ejemplo con Adobe Reader.',
  formStopped: (pages: string, count: number) => `En ${count > 1 ? 'las páginas' : 'la página'} ${pages}, el formulario ya no lo hace todo solo, como calcular un total. Si cambias algo ahí, corrige también a mano lo que dependa de ello.`,
};

export default texts;
