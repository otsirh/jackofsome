import type { Texts } from './en.ts';

const texts: Texts = {
  dropTitle: 'Solte imagens aqui',
  choose: 'Escolher imagens',
  local: 'As imagens ficam no seu navegador. Elas nunca são enviadas.',
  format: 'Formato',
  maxBytes: 'Arquivo de até',
  maxSide: 'Lado maior de até',
  pixels: 'px',
  unreadable: (example: string) => `Não deu para entender este tamanho. Digite assim: ${example}.`,
  add: 'Adicionar imagens',
  download: 'Baixar',
  downloadAll: 'Baixar tudo',
  packing: 'Preparando…',
  remove: 'Remover',
  waiting: 'Aguardando…',
  working: 'Processando…',
  failures: {
    open: 'Este navegador não consegue abrir esta imagem.',
    tooLarge: 'Esta imagem é grande demais para este navegador. Defina um limite menor para o lado maior.',
    packing: 'Não foi possível juntar os arquivos. Baixe um por um.',
  },
  before: 'Isto foi feito com as configurações anteriores.',
  capped: 'Este navegador não tem espaço para uma imagem tão grande, por isso ela saiu menor.',
  still: 'Uma animação vira uma imagem estática.',
  clean: 'Os novos arquivos não levam nada da câmera, como o local onde a foto foi tirada.',
};

export default texts;
