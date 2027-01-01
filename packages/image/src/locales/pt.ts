import type { Texts } from './en.ts';

const texts: Texts = {
  cutOff: 'O arquivo não está completo: falta uma parte da imagem. Baixe ou copie o arquivo de novo.',
  mistake: 'Este desenho tem um erro, por isso os navegadores não conseguem mostrá-lo. Abra-o no programa em que foi feito e salve de novo.',
  endless: 'Este desenho repete suas partes tantas vezes que o navegador nunca terminaria. Salve-o como PNG no programa em que foi feito.',
  blank: 'Não há nada para ver neste desenho.',
  lacksPictures: 'Algumas imagens deste desenho estão em outros arquivos, que não estão aqui. Incorpore-as no programa em que ele foi feito e salve de novo.',
  lacksFonts: (names: string, count: number) =>
    `Este navegador não tem ${count > 1 ? 'as fontes' : 'a fonte'} ${names}, por isso o texto deste desenho aparece diferente. Converta o texto em curvas (contornos) no programa em que o desenho foi feito e salve de novo.`,
  animated: 'Uma animação vira uma imagem estática.',
  refused: 'Este navegador não deixa o site ler o que ele desenhou. A imagem sairia errada, por isso não foi criada.',
  allow: 'Permita que este site use os dados de imagem do canvas e tente de novo. Se o navegador não perguntar sozinho, clique no pequeno ícone de imagem no início da barra de endereços.',
  still: 'Ainda não foi permitido. Se o navegador não pergunta nem mostra esse ícone, use outro navegador.',
  again: 'Tentar de novo',
};

export default texts;
