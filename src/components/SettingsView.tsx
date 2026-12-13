import React, { useEffect, useRef, useState } from 'react';
import {
  HardDrive,
  Download,
  Upload,
  WifiOff,
  CheckCircle2,
  AlertTriangle,
  Smartphone,
} from 'lucide-react';
import { requestPersistentStorage } from '../db/database';
import {
  getOfflineStatus,
  prepareOfflineAssets,
  type OfflineProgress,
} from '../offline/offlineManager';
import { cvClient } from '../cv/cvClient';
import {
  applyBackupZip,
  exportBackupZip,
  inspectBackupZip,
  type BackupInspectionSummary,
} from '../backup/zipBackup';

interface Props {
  onRestored: () => void;
}

export const SettingsView: React.FC<Props> = ({ onRestored }) => {
  const [storageInfo, setStorageInfo] = useState<{ persisted: boolean; usageBytes: number; quotaBytes: number }>({
    persisted: false,
    usageBytes: 0,
    quotaBytes: 0,
  });
  const [offlineState, setOfflineState] = useState<{
    cached: boolean;
    tested: boolean;
    totalBytes: number;
    cachedBytes: number;
  }>({ cached: false, tested: false, totalBytes: 0, cachedBytes: 0 });
  const [progress, setProgress] = useState<OfflineProgress | null>(null);
  const [backupSummary, setBackupSummary] = useState<BackupInspectionSummary | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const restoreInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    void refreshStatus();
  }, []);

  async function refreshStatus() {
    const [st, off] = await Promise.all([requestPersistentStorage(), getOfflineStatus()]);
    setStorageInfo(st);
    setOfflineState({
      cached: off.cached,
      tested: off.tested,
      totalBytes: off.totalBytes,
      cachedBytes: off.cachedBytes,
    });
  }

  async function handlePrepareOffline() {
    try {
      await prepareOfflineAssets((p) => setProgress(p), () => cvClient.runSelfTest());
      await refreshStatus();
    } catch (err) {
      setProgress({
        phase: 'error',
        totalBytes: 0,
        loadedBytes: 0,
        currentFile: '',
        message: 'Çevrimdışı hazırlık tamamlanamadı.',
        error: err instanceof Error ? err.message : 'Bilinmeyen hata',
      });
    }
  }

  async function handleExportBackup() {
    setStatusMsg('ZIP yedeği hazırlanıyor...');
    try {
      const blob = await exportBackupZip();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `stylora-yedek-${new Date().toISOString().slice(0, 10)}.zip`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      setStatusMsg('Tam yedek ZIP dosyası indirildi.');
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Yedek alınamadı.');
    }
  }

  async function handleInspectBackup(file: File | undefined) {
    if (!file) return;
    const summary = await inspectBackupZip(file);
    setBackupSummary(summary);
  }

  async function handleApplyBackup() {
    if (!backupSummary || !backupSummary.valid) return;
    await applyBackupZip(backupSummary);
    setBackupSummary(null);
    setStatusMsg('Yedek başarıyla geri yüklendi.');
    onRestored();
  }

  const fmtMb = (b: number) => `${(b / 1048576).toFixed(1)} MB`;

  return (
    <section style={{ display: 'grid', gap: 14, maxWidth: 820, margin: '0 auto' }}>
      <h1 style={{ fontSize: '1.55rem' }}>Çevrimdışı hazırlık ve yedekleme</h1>

      {/* Çevrimdışı AI Model Paketi */}
      <div className="card" style={{ padding: 16, display: 'grid', gap: 10 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <WifiOff size={20} color="#65192F" />
            <strong style={{ fontSize: '1.02rem' }}>Çevrimdışı yapay zeka modelleri</strong>
          </div>
          {offlineState.cached && offlineState.tested ? (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--success)', fontWeight: 700, fontSize: '0.84rem' }}>
              <CheckCircle2 size={16} /> Çevrimdışı hazır
            </span>
          ) : (
            <span style={{ fontSize: '0.84rem', color: 'var(--text-muted)', fontWeight: 700 }}>
              {fmtMb(offlineState.cachedBytes)} / {fmtMb(offlineState.totalBytes)}
            </span>
          )}
        </div>

        <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--text-muted)' }}>
          U²-NetP, SegFormer giysi ayrıştırma, MoveNet poz modelleri ve WASM motoru aynı kaynaktan SHA-256 doğrulaması ile cihazınıza kaydedilir ve test edilir.
        </p>

        {progress && (
          <div style={{ display: 'grid', gap: 6 }}>
            <div style={{ fontSize: '0.84rem', fontWeight: 700, color: progress.phase === 'error' ? 'var(--danger)' : 'var(--primary)' }}>
              {progress.error || progress.message}
            </div>
            {progress.totalBytes > 0 && (
              <div style={{ height: 8, background: 'var(--surface)', borderRadius: 999, overflow: 'hidden' }}>
                <div
                  style={{
                    height: '100%',
                    width: `${Math.min(100, Math.round((progress.loadedBytes / progress.totalBytes) * 100))}%`,
                    background: 'var(--primary)',
                  }}
                />
              </div>
            )}
          </div>
        )}

        <button type="button" className="touch-btn btn-primary" onClick={handlePrepareOffline}>
          {offlineState.cached && offlineState.tested ? 'Paketleri yeniden doğrula' : 'Çevrimdışı kullanım için indir ve test et'}
        </button>
      </div>

      {/* Depolama Durumu */}
      <div className="card" style={{ padding: 16, display: 'grid', gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <HardDrive size={20} color="#65192F" />
          <strong style={{ fontSize: '1.02rem' }}>Cihaz depolama durumu</strong>
        </div>
        <div style={{ fontSize: '0.88rem' }}>
          Kullanılan: <strong>{fmtMb(storageInfo.usageBytes)}</strong> · Kota:{' '}
          <strong>{storageInfo.quotaBytes ? fmtMb(storageInfo.quotaBytes) : 'Bilinmiyor'}</strong> · Kalıcı depolama:{' '}
          <strong>{storageInfo.persisted ? 'Etkin' : 'Standart'}</strong>
        </div>
        <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-muted)' }}>
          Veriler yalnızca bu tarayıcıda tutulur; cihazlar arasında otomatik eşitleme yoktur ve tarayıcı verileri temizlenirse silinme riski vardır. Düzenli ZIP yedeği almanız önerilir.
        </p>
      </div>

      {/* Tam Yerel ZIP Yedekleme */}
      <div className="card" style={{ padding: 16, display: 'grid', gap: 10 }}>
        <strong style={{ fontSize: '1.02rem' }}>Tam yerel ZIP yedekleme ve geri yükleme</strong>
        <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--text-muted)' }}>
          Arşiv kişisel fotoğraflarınızı, kesilmiş görselleri, dolap fotoğraflarını, model noktalarını ve kombinlerinizi içerir.
        </p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
          <button type="button" className="touch-btn btn-primary" onClick={handleExportBackup}>
            <Download size={17} /> ZIP yedeği indir
          </button>
          <button type="button" className="touch-btn btn-secondary" onClick={() => restoreInputRef.current?.click()}>
            <Upload size={17} /> ZIP yedekten geri yükle
          </button>
          <input
            ref={restoreInputRef}
            type="file"
            accept=".zip,application/zip"
            style={{ display: 'none' }}
            onChange={(e) => {
              void handleInspectBackup(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </div>

        {statusMsg && <div style={{ fontSize: '0.86rem', fontWeight: 700, color: 'var(--primary)' }}>{statusMsg}</div>}

        {backupSummary && (
          <div
            className="card"
            style={{
              padding: 12,
              background: backupSummary.valid ? 'var(--primary-soft)' : '#FDECEF',
              borderColor: backupSummary.valid ? 'var(--primary)' : 'var(--danger)',
            }}
          >
            {!backupSummary.valid ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--danger)', fontWeight: 700 }}>
                <AlertTriangle size={18} /> {backupSummary.error}
              </div>
            ) : (
              <div style={{ display: 'grid', gap: 8 }}>
                <strong>Yedek özeti ({new Date(backupSummary.exportedAt!).toLocaleString('tr-TR')}):</strong>
                <div style={{ fontSize: '0.85rem' }}>
                  {backupSummary.garmentCount} parça · {backupSummary.closetCount} dolap · {backupSummary.zoneCount} bölüm ·{' '}
                  {backupSummary.outfitCount} kombin · {fmtMb(backupSummary.totalBytes)} medya
                </div>
                <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--danger)', fontWeight: 700 }}>
                  Onaylarsanız mevcut dolap verileri bu yedekteki kayıtlarla değiştirilecektir.
                </p>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button type="button" className="touch-btn btn-secondary" onClick={() => setBackupSummary(null)}>
                    Vazgeç
                  </button>
                  <button type="button" className="touch-btn btn-primary" onClick={handleApplyBackup}>
                    Onayla ve geri yükle
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Ana Ekrana Ekleme Yönergeleri */}
      <div className="card" style={{ padding: 16, display: 'grid', gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Smartphone size={20} color="#65192F" />
          <strong style={{ fontSize: '1.02rem' }}>Telefona uygulama olarak kurma</strong>
        </div>
        <div style={{ fontSize: '0.86rem', display: 'grid', gap: 6 }}>
          <div>
            <strong>Android (Chrome):</strong> Sağ üstteki ⋮ menüsüne dokunun › <em>Ana ekrana ekle</em> veya <em>Uygulamayı yükle</em> seçeneğini seçin.
          </div>
          <div>
            <strong>iPhone / iPad (Safari):</strong> Alt çubuktaki <em>Paylaş</em> simgesine dokunun › <em>Ana Ekrana Ekle</em> seçeneğini seçip onaylayın.
          </div>
        </div>
      </div>
    </section>
  );
};
