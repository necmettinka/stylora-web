# STYLORA Web — Çevrimdışı Kişisel Gardırop, Dolap Haritası ve Sanal Kabin (PWA)

STYLORA Web; tamamen tarayıcı içinde (istemci tarafında) çalışan, sunucu veya hesap gerektirmeyen, yüklenebilir ve uçak modunda dahi çalışan Türkçe bir kişisel gardırop yönetim ve 2B sanal kabin uygulamasıdır.

## Öne Çıkan Özellikler

- **Tamamen Yerel ve Çevrimdışı Yapay Zeka (ONNX Runtime Web + Web Worker):**
  - **U²-NetP** (`4.36 MB`, Apache-2.0): Tekil ürün ve belirgin nesne arka plan temizleme.
  - **SegFormer B2 Clothes** (`27.50 MB`, MIT): Giyilmiş fotoğrafları 18 sınıf bazında ayırarak üst, alt, elbise, dış giyim, ayakkabı, çanta ve aksesuarları tek tek ayıklama.
  - **MoveNet SinglePose Lightning** (`2.66 MB`, Apache-2.0): 17 vücut eklem noktası tespiti ile otomatik hizalama ve kullanıcı modeli kalibrasyonu.
  - **Otomatik / Ürün / Üzerimde / Düz fon / Modeli ayır / Orijinale dön** modları ve kaynak koordinatında çalışan **Fırçayla düzelt** (sil/geri getir, 3 fırça boyutu, 1–4x yakınlaştırma, açık/koyu arka plan, geri/ileri al).
- **Kişisel Gardırop & Dolap Haritası:**
  - Tek seferde 20 fotoğrafa kadar kuyruklu içe aktarma, durdur/devam et, hatalıları yeniden dene.
  - Türkçe karakter (`I/İ/ı/i`, aksan) duyarsız ve kelime sırasından bağımsız anlık arama, filtreleme ve sıralama.
  - Fiziksel dolap ve bölüm (raf/çekmece/askılık) haritası; dolap fotoğrafı üzerinde bölge çizme ve *"Nerede?"* tek dokunuş konumu.
- **2B Sanal Kabin & Stil Pano:**
  - Manken veya kendi fotoğrafın üzerinde 17+ yatay kumaş dilimi analizi ve `9×17` üçgen deformasyon ağı ile otomatik giydirme.
  - Sürükleme, iki parmakla ölçekleme, %25–%280 ölçek, %40–%220 en/boy, 5° döndürme ve yüksek çözünürlüklü PNG dışa aktarma.
- **Kural Tabanlı Stilist ("Bugün ne giysem?"):**
  - Çamaşırdaki parçaları hariç tutar, mevsim ve tarz filtrelerini uygular, "Mutlaka olsun" parçasını her kombinde zorunlu kılar.
- **Tam Yerel ZIP Yedekleme & Geri Yükleme:**
  - Tüm veritabanı, orijinal/kesilmiş görseller, dolap fotoğrafları ve kombinler tek bir `.zip` arşivine aktarılır ve doğrulama sonrası geri yüklenir.

---

## Kurulum ve Geliştirme

Gereksinimler: Node.js 18+ ve npm 9+.

```bash
npm ci
npm run prepare-models
npm run dev
```

### Model ve Marka Varlıklarını Hazırlama

Model dosyaları hazırlık adımında indirilir. Yazı tipleri depoya dahildir. Yeniden indirmek veya SHA-256 manifestini güncellemek için:

```bash
npm run prepare-models
```

---

## Testler

### Birim ve Entegrasyon Testleri (Vitest)
```bash
npm test
```
Kapsam: Türkçe arama/sıralama (`I/İ/ı/i`), 17 dilimli otomatik giydirme ve 10× koordinat dönüşüm kararlılığı, stilist puanlama/çamaşır/mevsim kuralları, paylaşılan kaynak blob koruması ve bozuk/geçerli ZIP yedekleme testleri.

### Uçtan Uca Tarayıcı Testleri (Playwright)
```bash
npm run test:e2e
```
Gerçek tarayıcıda (Firefox) temiz açılış, çevrimdışı model indirme + SHA-256 + gerçek ONNX çıkarım testi, uçak modu simülasyonu (`setOffline(true)`), IndexedDB kalıcılığı, kabin kombin kaydı, dolap haritası ve `360 / 390 / 430 / 768 / 1440 px` yanıtlayıcı ekran görüntülerini doğrular.

---

## Üretim Derlemesi ve HTTPS Statik Sunum

```bash
npm run build
```

Çıktılar `dist/` klasörüne üretilir. Service Worker ve PWA kurulumu için üretim ortamında **HTTPS** üzerinden statik olarak sunulmalıdır (yerelde test için `npm run preview` kullanılabilir):

```bash
npm run preview -- --port 4173
```

---

## Telefona Uygulama Olarak Kurma (PWA)

- **Android (Chrome):** Sağ üstteki `⋮` menüsüne dokunun › **Ana ekrana ekle** veya **Uygulamayı yükle** seçeneğini seçin.
- **iPhone / iPad (Safari):** Alt araç çubuğundaki **Paylaş** simgesine dokunun › **Ana Ekrana Ekle** seçeneğini seçip onaylayın.

---

## Çevrimdışı Kullanım ve Yedekleme

1. Uygulama içinde **Çevrimdışı ve yedekleme** ekranına gidin.
2. **Çevrimdışı kullanım için indir ve test et** düğmesine dokunun. Modeller ve WASM motoru SHA-256 bütünlük doğrulamasıyla cihaz önbelleğine kaydedilir ve gerçek çıkarım testi çalıştırılır.
3. **ZIP yedeği indir** ile tüm dolabınızı düzenli olarak yedekleyin; veriler yalnızca kullandığınız tarayıcıda tutulur ve cihazlar arasında otomatik eşitleme yapılmaz.

---

## Yapay Zeka Modelleri ve Lisans Envanteri

| Model / Bileşen | Boyut | Lisans | Görevi | SHA-256 |
| --- | --- | --- | --- | --- |
| `u2netp.onnx` | 4.36 MB | Apache-2.0 | Ürün arka plan temizleme | `309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8` |
| `segformer_b2_clothes_q.onnx` | 27.50 MB | MIT | 18 sınıflı giysi ayrıştırma | `2b18fbdd196a7ee12702c2fceaa6f812fe70d1154573a43bd62667b9157ee48d` |
| `movenet_lightning_q.onnx` | 2.66 MB | Apache-2.0 | 17 noktalı poz tespiti | `5021097f4e9a4be612f2feb1d7d998f4a07b2ab3dbee0e8717e059c00315587f` |
| `onnxruntime-web` (WASM) | ~42.4 MB | MIT | Tarayıcı içi ONNX çıkarımı | `public/models/manifest.json` içinde |
| `Playfair Display` & `Manrope` | Yerel `.woff2` | OFL-1.1 | Türkçe karakterli tipografi | `public/fonts/` |
