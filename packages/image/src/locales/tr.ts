import type { Texts } from './en.ts';

const texts: Texts = {
  cutOff: 'Dosya tam değil: görselin bir bölümü eksik. Dosyayı yeniden indirin veya kopyalayın.',
  refused: 'Bu tarayıcı, sitenin çizdiklerini geri okumasına izin vermiyor. Görsel yanlış çıkacaktı, bu yüzden oluşturulmadı.',
  allow: 'Bu sitenin tuval (canvas) görüntü verilerini kullanmasına izin verip tekrar deneyin. Tarayıcı kendiliğinden sormazsa adres çubuğunun başındaki küçük resim simgesine tıklayın.',
  still: 'Hâlâ izin verilmedi. Tarayıcı sormuyor ve böyle bir simge de göstermiyorsa başka bir tarayıcı kullanın.',
  again: 'Tekrar dene',
};

export default texts;
