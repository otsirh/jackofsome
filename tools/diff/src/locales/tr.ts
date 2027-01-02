import type { Texts } from './en.ts';

const texts: Texts = {
  left: 'Eski sürüm',
  right: 'Yeni sürüm',
  placeholder: 'Metin yapıştırın veya buraya dosya bırakın',
  swap: 'Yer değiştir',
  swapped: 'Yerleri değiştirildi.',
  ignoreCase: 'Büyük/küçük harfi yok say',
  ignoreSpaces: 'Boşlukları yok say',
  split: 'Yan yana',
  unified: 'Tek sütun',
  empty: 'Farkları görmek için iki tarafa da metin ekleyin.',
  identical: 'Metinler tamamen aynı.',
  filesDiffer: 'Metinler tamamen aynı, ama dosyalar değil.',
  equivalent: 'Gösterilecek fark yok. Metinler yalnızca satır sonu karakterlerinde veya yok saymayı seçtiğiniz şeylerde farklı.',
  none: 'Gösterilecek fark yok.',
  inPieces: (letter: string, lines: string) => `“${letter}” gibi bazı harfler iki sürümde farklı biçimde kayıtlı (yeni sürümdeki satırlar: ${lines}). Okuyan için aynılar, ama bir program onları ayırt edebilir.`,
  besides: 'Bunun dışında metinler yalnızca satır sonu karakterlerinde veya yok saymayı seçtiğiniz şeylerde farklı.',
  lineEnds: (lines: string) => `Satır sonu karakterleri de farklı (yeni sürümdeki satırlar: ${lines}).`,
  mark: (isNew: boolean) => `Yalnızca ${isNew ? 'yeni' : 'eski'} sürüm bir bayt sırası işaretiyle (BOM) başlıyor. Bu işaret programlara dosyayı nasıl okuyacaklarını söyler ve metinde görünmez. Bazı programların ona ihtiyacı vardır, bazıları ise onun yüzünden hata verir.`,
  encodings: (older: string, newer: string) => `Dosyaların kodlaması farklı: Eski sürüm ${older}, yeni sürüm ${newer} olarak okundu. Birini diğeri sanan bir program yanlış harfler gösterir.`,
  tooDifferent: 'Metinler burada karşılaştırılamayacak kadar büyük ve farklı. Daha küçük bir bölümle deneyin.',
  summary: (changed: number, added: number, removed: number) =>
    [
      changed && `${changed} satır değişti`,
      added && `${added} eklendi`,
      removed && `${removed} silindi`,
    ].filter(Boolean).join(', '),
  folded: (count: number) => `${count} değişmemiş satır daha göster`,
  more: (count: number) => `${count} satır daha göster`,
  unchanged: (count: number) => `${count} değişmemiş satır`,
  missing: (count: number) => `${count} satır daha yazdırılmadı`,
  kinds: { changed: 'Değişti', added: 'Eklendi', removed: 'Silindi' },
};

export default texts;
