import type { Texts } from './en.ts';

const texts: Texts = {
  dropTitle: 'PDF dosyalarını ve fotoğrafları buraya bırakın',
  choose: 'Dosya seç',
  local: 'Dosyalar tarayıcınızda kalır. Hiçbir yere yüklenmez.',
  opening: 'Açılıyor…',
  failures: {
    word: 'Bu bir Word dosyası. PDF olarak kaydedip tekrar ekleyin.',
    xfa: 'Bu formu yalnızca Adobe Reader açabilir. Oradan PDF olarak yazdırıp yeni dosyayı ekleyin.',
    invalid: 'PDF olarak açılamıyor. Hasarlı veya farklı türde bir dosya olabilir.',
    image: 'Bu tarayıcı görseli açamıyor. JPG veya PNG deneyin.',
  },
  add: 'Dosya ekle',
  selectAll: 'Tümünü seç',
  selectNone: 'Seçimi temizle',
  selected: (count: number) => `Seçili: ${count}`,
  rotate: 'Döndür',
  remove: 'Sil',
  keep: 'Yalnızca seçilileri tut',
  undo: 'Geri al',
  redo: 'Yinele',
  download: 'PDF indir',
  saving: 'Kaydediliyor…',
  hint: 'Sıralamak için sayfaları sürükleyin. Telefonda basılı tutup sürükleyin.',
  empty: 'Hiç sayfa kalmadı.',
  page: (number: number) => `Sayfa ${number}`,
  from: (name: string, page: number) => `${name}, s. ${page}`,
  earlier: 'Başa doğru taşı',
  later: 'Sona doğru taşı',
  dragging: (count: number) => `${count} sayfa`,
  digitallySigned: 'Dosyalardan birinde dijital imza var. İmza yeni dosyada görünür ama artık geçerli olmaz.',
  unlocked: 'İndirilen dosyada parola olmayacak. Kime gönderdiğinize dikkat edin.',
  saveFailed: 'Dosya kaydedilemedi. Sayfalarınız hâlâ burada.',
  sourceFailed: (name: string) => `“${name}” dosyası hasarlı ve eklenemiyor. Sayfalarını silip tekrar deneyin.`,
  unsaved: 'Sayfalarınızı indirmediniz. Silinsin mi?',
};

export default texts;
