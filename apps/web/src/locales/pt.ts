import type { Texts } from './en.ts';

const texts: Texts = {
  headline: 'Solte um arquivo e pronto',
  lead: 'Sem instalar nada, sem conta e sem pagar. Os arquivos são processados no navegador e nunca são enviados.',
  drop: 'Solte os arquivos aqui',
  choose: 'Escolher arquivos',
  word: 'Arquivos do Word ainda não abrem aqui. Abra no Word, Pages ou Documentos Google, salve como PDF e solte de novo.',
  office: 'Ainda não há ferramenta para este tipo de arquivo. Abra no programa em que foi criado, salve como PDF e solte de novo.',
  image: 'Ainda não há ferramenta para este tipo de imagem. Abra em outro programa, salve como PDF, JPG ou PNG e solte de novo.',
  unsupported: 'Ainda não há ferramenta para este tipo de arquivo.',
  unsupportedTogether: 'Nenhuma ferramenta abre esses arquivos juntos. Tente um de cada vez.',
  which: (name: string, count: number) => (count > 1 ? `O que fazer com estes ${count} arquivos?` : `O que fazer com ${name}?`),
  onlyTaken: (names: string, count: number) =>
    `Aqui só dá para abrir ${count > 1 ? 'dois arquivos' : 'um arquivo'} por vez. Tudo menos ${names} ficou de fora.`,
  leftOut: (names: string, count: number) => `Esta ferramenta não abre ${names}, por isso ${count > 1 ? 'ficaram' : 'ficou'} de fora.`,
  others: (count: number) => `mais ${count}`,
  tools: 'Ferramentas',
  loading: 'Carregando…',
  notFound: 'Essa página não existe.',
  home: 'Voltar ao início',
  notYet: 'O idioma ainda não mudou.',
  saveFirst: 'Se estiver trabalhando em algo, salve antes de recarregar.',
  licenses: 'Licenças de código aberto',
};

export default texts;
