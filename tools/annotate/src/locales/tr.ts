import type { Texts } from './en.ts';

const texts: Texts = {
  dropTitle: 'Ekran görüntüsünü ⌘V veya Ctrl+V ile yapıştırın ya da buraya bir görsel bırakın',
  choose: 'Görsel seç',
  paste: 'Yapıştır',
  local: 'Görsel tarayıcınızda kalır. Hiçbir yere yüklenmez.',
  openFailed: 'Bu tarayıcı görseli açamıyor. PNG veya JPG deneyin.',
  nothingToPaste: 'Kopyalanmış bir görsel yok ya da tarayıcı erişime izin vermiyor. ⌘V veya Ctrl+V deneyin.',
  tools: {
    select: 'Seç', arrow: 'Ok', box: 'Kutu', ellipse: 'Daire', marker: 'Vurgula',
    pen: 'Kalem', text: 'Metin', step: 'Numara', hide: 'Gizle', crop: 'Kırp',
  },
  hints: {
    select: 'Taşımak veya değiştirmek için bir öğeye tıklayın.',
    arrow: 'Göstermek istediğiniz yere doğru sürükleyin.',
    box: 'Görselin bir bölümünü çevreleyecek şekilde sürükleyin.',
    ellipse: 'Görselin bir bölümünü çevreleyecek şekilde sürükleyin.',
    marker: 'Vurgulamak istediğiniz yerin üzerinde sürükleyin.',
    pen: 'Serbestçe çizin.',
    text: 'Yazmak istediğiniz yere tıklayın.',
    step: 'Sıradaki numarayı koymak için tıklayın.',
    hide: 'Görünmemesi gereken yerin üzerinde sürükleyin. Tamamen kapatılır ve son görselden geri getirilemez.',
    crop: 'Kalacak bölümü çevreleyecek şekilde sürükleyin.',
  },
  colors: { red: 'Kırmızı', yellow: 'Sarı', green: 'Yeşil', blue: 'Mavi', black: 'Siyah', white: 'Beyaz' },
  sizes: ['İnce', 'Orta', 'Kalın'],
  undo: 'Geri al',
  redo: 'Yinele',
  remove: 'Sil',
  uncrop: 'Görselin tamamını geri getir',
  other: 'Başka görsel',
  copy: 'Kopyala',
  copied: 'Kopyalandı',
  copyFailed: 'Tarayıcı kopyalamaya izin vermedi. Bunun yerine görseli indirin.',
  download: 'İndir',
  downloadFailed: 'Görsel kaydedilemedi. Değişiklikleriniz hâlâ burada. Daha küçük bir bölüm kırpmayı deneyin.',
  tooLarge: 'Bu görsel bu tarayıcı için çok büyük. Değişiklikleriniz hâlâ burada. Daha küçük bir bölüm kırpmayı deneyin.',
  capped: 'Bu tarayıcıda bu kadar büyük bir görsel için yer yok, bu yüzden görsel küçültüldü.',
  unsaved: 'Kopyalamadığınız veya indirmediğiniz değişiklikler var. Silinsin mi?',
  canvas: 'Açıklamalı görsel',
};

export default texts;
