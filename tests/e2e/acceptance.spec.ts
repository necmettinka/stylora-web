import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const SHOTS_DIR = path.resolve('tests/e2e/screenshots');
fs.mkdirSync(SHOTS_DIR, { recursive: true });

test.describe('STYLORA Uçtan Uca Kabul Testleri', () => {
  test('İlk açılış, çevrimdışı hazırlık, gerçek ONNX ayıklama, kabin, dolap haritası, stilist, yedekleme ve yanıtlayıcı ekran görüntüleri', async ({
    page,
    context,
  }) => {
    const externalRequests: string[] = [];
    page.on('pageerror', (e) => console.log('[PAGEERR]', e.message));
    page.on('request', (req) => {
      const url = req.url();
      if (!url.startsWith('http://127.0.0.1:4173') && !url.startsWith('http://localhost:4173') && !url.startsWith('blob:') && !url.startsWith('data:')) {
        externalRequests.push(url);
      }
    });

    // 1. Temiz açılış (390x844 mobil görünüm)
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'İlk parçanı ekle' })).toBeVisible();
    await page.screenshot({ path: path.join(SHOTS_DIR, '01-onboarding-390.png') });

    // 2. Çevrimdışı AI paketini indir ve gerçek ONNX çıkarımı ile test et
    await page.getByRole('button', { name: 'Çevrimdışı ve yedekleme' }).click();
    await page.getByRole('button', { name: /Çevrimdışı kullanım için indir/i }).click();
    await expect(page.getByText('Çevrimdışı hazır', { exact: true })).toBeVisible({ timeout: 120000 });
    await page.screenshot({ path: path.join(SHOTS_DIR, '02-offline-ready-390.png') });

    // 3. Bağlantıyı kes (uçak modu simülasyonu) ve önbellekten yüklemeyi doğrula
    await page.waitForFunction(() => Boolean(navigator.serviceWorker?.controller));
    const cacheKeys = await page.evaluate(() => caches.keys());
    expect(cacheKeys).toContain('stylora-models-v1');
    expect(cacheKeys).toContain('stylora-app-v1');
    const cachedModelUrls = await page.evaluate(async () => {
      const c = await caches.open('stylora-models-v1');
      return (await c.keys()).map((r) => new URL(r.url).pathname);
    });
    expect(cachedModelUrls).toContain('/models/u2netp.onnx');
    expect(cachedModelUrls).toContain('/models/segformer_b2_clothes_q.onnx');
    expect(cachedModelUrls).toContain('/models/movenet_lightning_q.onnx');

    await context.setOffline(true);

    // Dolap sekmesine dönüp ilk açılışı doğrula (tamamen çevrimdışı)
    await page.getByRole('button', { name: 'Dolap', exact: true }).click();
      await page.waitForTimeout(250);
    await expect(page.getByRole('heading', { name: 'İlk parçanı ekle' })).toBeVisible();

    // 4. Çevrimdışı ortamda gerçek fotoğraf yükle ve ONNX Worker ile ayıkla
    await page.getByRole('button', { name: 'Fotoğraf ekle' }).click();
    const fileInput = page.locator('input[type="file"][multiple]');
    const sampleImg = path.resolve('public/assets/brand/stylist-cover.webp');
    const t0 = Date.now();
    await fileInput.setInputFiles(sampleImg);
    const sumEl = page.getByText(/İşlem özeti:/i);
    await expect(sumEl).toBeVisible({ timeout: 90000 });
    const summaryText = await sumEl.locator("..").textContent();
    console.log('[E2E] Özet:', summaryText);
    expect(summaryText).toMatch(/[1-9]\d*\s+parça ayıklandı/);
    const inferenceMs = Date.now() - t0;
    console.log(`[E2E] Gerçek tarayıcı ONNX ayıklama süresi: ${inferenceMs} ms`);

    // Modalı kapat ve Dolap kataloğunu doğrula
    await page.getByRole('button', { name: 'Kapat' }).click();
    await expect(page.getByRole('heading', { name: 'Dolap' })).toBeVisible();
    await page.screenshot({ path: path.join(SHOTS_DIR, '03-wardrobe-390.png') });

    // 5. Bağlantıyı açıp sayfayı yenile ve verinin IndexedDB'den geri geldiğini doğrula, sonra tekrar kes
    await context.setOffline(false);
    await page.reload();
    await context.setOffline(true);
    await expect(page.getByRole('heading', { name: 'Dolap' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Dene' }).first()).toBeVisible();

    // 6. "Dene" -> Kabin sahnesinde otomatik yerleşim & kombin kaydetme
    await page.getByRole('button', { name: 'Dene' }).first().click();
    await expect(page.getByLabel('Sanal kabin sahnesi')).toBeVisible();
    await page.getByPlaceholder('Kombin adı (ör. Ofis Pazartesi)').fill('Sabah Ofis');
    await page.getByRole('button', { name: 'Kaydet', exact: true }).click();
    await expect(page.getByText('Kombin kaydedildi.')).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(SHOTS_DIR, '04-cabin-390.png') });

    // 7. Dolap Haritası: iki dolapta aynı adla çekmece oluştur
    await page.getByRole('button', { name: 'Dolaplarım' }).click();
    await page.getByPlaceholder('Örn. Yatak odası › Sağ dolap').fill('Yatak Odası');
    await page.getByRole('button', { name: 'Dolap ekle' }).click();
    await page.getByPlaceholder('Bölüm adı (ör. 2. çekmece)').fill('Üst Çekmece');
    await page.getByRole('button', { name: 'Bölüm ekle' }).click();

    await page.getByPlaceholder('Örn. Yatak odası › Sağ dolap').fill('Koridor Dolabı');
    await page.getByRole('button', { name: 'Dolap ekle' }).click();
    await page.getByPlaceholder('Bölüm adı (ör. 2. çekmece)').fill('Üst Çekmece');
    await page.getByRole('button', { name: 'Bölüm ekle' }).click();
    await page.screenshot({ path: path.join(SHOTS_DIR, '05-closets-390.png') });

    // 8. Stilist ekranı
    await page.getByRole('button', { name: 'Stilist' }).click();
    await expect(page.getByRole('heading', { name: 'Bugün ne giysem?' })).toBeVisible();
    await page.screenshot({ path: path.join(SHOTS_DIR, '06-stylist-390.png') });

    // 9. Kombinlerim ekranı
    await page.getByRole('button', { name: 'Kombinler', exact: true }).click();
    await expect(page.getByText('Sabah Ofis')).toBeVisible();

    // 10. Farklı genişlikler: 360, 430, 768, 1440 px ekran görüntüleri
    for (const [w, h] of [
      [360, 780],
      [430, 932],
      [768, 1024],
      [1440, 900],
    ]) {
      await page.setViewportSize({ width: w, height: h });
      await page.getByRole('button', { name: 'Dolap', exact: true }).click();
      await page.screenshot({ path: path.join(SHOTS_DIR, `07-wardrobe-${w}.png`) });
      await page.getByRole('button', { name: 'Kabin', exact: true }).click();
      await page.waitForTimeout(350);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
      expect(overflow).toBe(false);
      await page.screenshot({ path: path.join(SHOTS_DIR, `08-cabin-${w}.png`) });
    }

    // Dış ağa kullanıcı verisi sızıntısı olmamalı
    expect(externalRequests).toEqual([]);
  });
});
