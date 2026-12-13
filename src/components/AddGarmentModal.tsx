import React, { useRef, useState } from 'react';
import { Camera, ImagePlus, Upload, Pause, Play, RotateCcw, X, Check } from 'lucide-react';
import { db } from '../db/database';
import type { ExtractionMode, Garment, ProcessingQueueItem } from '../domain/types';
import {
  extractCandidatesFromSource,
  saveCandidateAsGarment,
  saveQueueItemAsOriginalGarment,
  stageFilesToQueue,
  type MultiItemCandidate,
} from '../cv/processingQueue';

interface Props {
  onClose: () => void;
  onAdded: (garments: Garment[]) => void;
}

interface CandidateChoice {
  candidate: MultiItemCandidate;
  previewUrl: string;
  selected: boolean;
}

export const AddGarmentModal: React.FC<Props> = ({ onClose, onAdded }) => {
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const [mode, setMode] = useState<ExtractionMode>('auto');
  const [dragActive, setDragActive] = useState(false);

  const [queueItems, setQueueItems] = useState<ProcessingQueueItem[]>([]);
  const [rejected, setRejected] = useState<Array<{ fileName: string; reason: string }>>([]);
  const [isRunning, setIsRunning] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const pausedRef = useRef(false);
  const cancelTokenRef = useRef(0);

  const [summary, setSummary] = useState<{
    extracted: number;
    original: number;
    failed: number;
  } | null>(null);

  // Tek kareden birden fazla parça çıkarsa seçim ekranı
  const [multiSelect, setMultiSelect] = useState<{
    sourceBlobId: string;
    mode: ExtractionMode;
    choices: CandidateChoice[];
  } | null>(null);

  async function handleFiles(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList).slice(0, 20);
    setSummary(null);
    const { queued, rejected: rej } = await stageFilesToQueue(files, mode);
    setRejected((prev) => [...prev, ...rej]);
    if (queued.length > 0) {
      setQueueItems((prev) => [...prev, ...queued]);
      await processQueueItems(queued, files.length === 1);
    }
  }

  async function processQueueItems(itemsToRun: ProcessingQueueItem[], singleFrameSelection: boolean) {
    const runToken = ++cancelTokenRef.current;
    pausedRef.current = false;
    setIsPaused(false);
    setIsRunning(true);

    let extracted = 0;
    let original = 0;
    let failed = 0;
    const savedGarments: Garment[] = [];

    for (const qItem of itemsToRun) {
      if (cancelTokenRef.current !== runToken) break;
      while (pausedRef.current) {
        if (cancelTokenRef.current !== runToken) break;
        await new Promise((r) => setTimeout(r, 200));
      }
      if (cancelTokenRef.current !== runToken) break;

      setQueueItems((prev) =>
        prev.map((x) => (x.id === qItem.id ? { ...x, status: 'processing', stage: 'Ayıklanıyor...' } : x))
      );
      await db.processingQueue.update(qItem.id, { status: 'processing', stage: 'Ayıklanıyor...', updatedAt: Date.now() });

      try {
        const srcRec = await db.mediaBlobs.get(qItem.sourceBlobId);
        if (!srcRec) throw new Error('Kaynak kopya bulunamadı.');

        const candidates = await extractCandidatesFromSource(srcRec.blob, qItem.mode);
        if (cancelTokenRef.current !== runToken) break;

        // Tek kareden birden fazla parça çıktıysa küçük önizlemelerle seçim yaptır
        if (singleFrameSelection && candidates.length > 1) {
          const choices: CandidateChoice[] = candidates.map((c) => ({
            candidate: c,
            previewUrl: URL.createObjectURL(c.thumbBlob),
            selected: true,
          }));
          setMultiSelect({ sourceBlobId: qItem.sourceBlobId, mode: qItem.mode, choices });
          await db.processingQueue.update(qItem.id, { status: 'done', stage: 'Seçim bekleniyor', updatedAt: Date.now() });
          setQueueItems((prev) =>
            prev.map((x) => (x.id === qItem.id ? { ...x, status: 'done', stage: 'Seçim bekleniyor' } : x))
          );
          setIsRunning(false);
          return;
        }

        const createdIds: string[] = [];
        for (const c of candidates) {
          const g = await saveCandidateAsGarment(c, qItem.sourceBlobId, qItem.mode);
          savedGarments.push(g);
          createdIds.push(g.id);
          extracted++;
        }

        await db.processingQueue.update(qItem.id, {
          status: 'done',
          stage: `${createdIds.length} parça kaydedildi`,
          createdGarmentIds: createdIds,
          updatedAt: Date.now(),
        });
        setQueueItems((prev) =>
          prev.map((x) =>
            x.id === qItem.id
              ? { ...x, status: 'done', stage: `${createdIds.length} parça kaydedildi`, createdGarmentIds: createdIds }
              : x
          )
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Ayıklama başarısız';
        failed++;
        await db.processingQueue.update(qItem.id, {
          status: 'error',
          stage: 'Hata',
          errorMessage: msg,
          updatedAt: Date.now(),
        });
        setQueueItems((prev) =>
          prev.map((x) => (x.id === qItem.id ? { ...x, status: 'error', stage: 'Hata', errorMessage: msg } : x))
        );
      }
    }

    setIsRunning(false);
    setSummary({ extracted, original, failed: failed + rejected.length });
    if (savedGarments.length > 0) {
      onAdded(savedGarments);
    }
  }

  async function handleStopAndKeepOriginals() {
    cancelTokenRef.current++;
    pausedRef.current = false;
    setIsRunning(false);
    setIsPaused(false);

    const pending = queueItems.filter((q) => q.status === 'pending' || q.status === 'processing');
    let origCount = 0;
    const saved: Garment[] = [];
    for (const p of pending) {
      const g = await saveQueueItemAsOriginalGarment(p);
      saved.push(g);
      origCount++;
      await db.processingQueue.update(p.id, {
        status: 'original',
        stage: 'Orijinal olarak kaydedildi',
        createdGarmentIds: [g.id],
        updatedAt: Date.now(),
      });
    }
    setQueueItems((prev) =>
      prev.map((x) =>
        x.status === 'pending' || x.status === 'processing'
          ? { ...x, status: 'original', stage: 'Orijinal olarak kaydedildi' }
          : x
      )
    );
    const doneCount = queueItems.filter((q) => q.status === 'done').length;
    const errCount = queueItems.filter((q) => q.status === 'error').length + rejected.length;
    setSummary({ extracted: doneCount, original: origCount, failed: errCount });
    if (saved.length > 0) onAdded(saved);
  }

  async function handleRetryFailed() {
    const failedItems = queueItems.filter((q) => q.status === 'error');
    if (failedItems.length > 0) {
      await processQueueItems(failedItems, false);
    }
  }

  async function handleConfirmMultiSelect() {
    if (!multiSelect) return;
    const chosen = multiSelect.choices.filter((c) => c.selected);
    const saved: Garment[] = [];
    for (const ch of chosen) {
      const g = await saveCandidateAsGarment(ch.candidate, multiSelect.sourceBlobId, multiSelect.mode);
      saved.push(g);
      URL.revokeObjectURL(ch.previewUrl);
    }
    setMultiSelect(null);
    if (saved.length > 0) {
      onAdded(saved);
    }
    onClose();
  }

  const completedCount = queueItems.filter((q) => q.status === 'done' || q.status === 'original' || q.status === 'error').length;

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Kıyafet ekle">
      <div className="modal-sheet">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
          <h2 style={{ fontSize: '1.35rem' }}>Kıyafet ekle</h2>
          <button type="button" className="btn-icon btn-secondary" onClick={onClose} aria-label="Kapat">
            <X size={20} />
          </button>
        </div>

        {multiSelect ? (
          <div>
            <p style={{ marginTop: 0, fontSize: '0.92rem' }}>
              Tek kareden <strong>{multiSelect.choices.length}</strong> parça ayrıldı. Eklemek istediklerinizi seçin:
            </p>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 10, marginBottom: 14 }}>
              {multiSelect.choices.map((ch, idx) => (
                <button
                  key={ch.candidate.id}
                  type="button"
                  onClick={() =>
                    setMultiSelect((prev) =>
                      prev
                        ? {
                            ...prev,
                            choices: prev.choices.map((x, i) => (i === idx ? { ...x, selected: !x.selected } : x)),
                          }
                        : null
                    )
                  }
                  className="card"
                  style={{
                    padding: 10,
                    textAlign: 'left',
                    borderColor: ch.selected ? 'var(--primary)' : 'var(--border)',
                    background: ch.selected ? 'var(--primary-soft)' : 'var(--surface-elevated)',
                  }}
                >
                  <div className="checkerboard" style={{ height: 120, borderRadius: 10, display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', marginBottom: 8 }}>
                    <img src={ch.previewUrl} alt={ch.candidate.label} style={{ maxHeight: '100%', maxWidth: '100%', objectFit: 'contain' }} />
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontWeight: 700, fontSize: '0.88rem' }}>{ch.candidate.label}</span>
                    {ch.selected && <Check size={18} color="#65192F" />}
                  </div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>{ch.candidate.category}</div>
                </button>
              ))}
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <button type="button" className="touch-btn btn-secondary" onClick={() => setMultiSelect(null)}>
                İptal
              </button>
              <button type="button" className="touch-btn btn-primary" onClick={handleConfirmMultiSelect}>
                Seçilenleri ekle
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Ayıklama modu */}
            <div style={{ marginBottom: 14 }}>
              <div style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--text-muted)', marginBottom: 6 }}>
                Ayıklama modu
              </div>
              <div className="chip-row">
                {(
                  [
                    ['auto', 'Otomatik'],
                    ['product', 'Ürün'],
                    ['worn', 'Üzerimde'],
                    ['flat', 'Düz fon'],
                  ] as Array<[ExtractionMode, string]>
                ).map(([m, label]) => (
                  <button
                    key={m}
                    type="button"
                    className={`chip ${mode === m ? 'active' : ''}`}
                    onClick={() => setMode(m)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {/* Kamera / Galeri / Sürükle-Bırak */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragActive(false);
                void handleFiles(e.dataTransfer.files);
              }}
              style={{
                border: `2px dashed ${dragActive ? 'var(--primary)' : 'var(--border)'}`,
                background: dragActive ? 'var(--primary-soft)' : 'var(--surface)',
                borderRadius: 16,
                padding: 18,
                textAlign: 'center',
                marginBottom: 14,
              }}
            >
              <Upload size={26} color="#65192F" style={{ marginBottom: 6 }} />
              <p style={{ margin: '0 0 12px', fontSize: '0.9rem' }}>
                Tek seferde en fazla 20 fotoğraf seçin veya buraya sürükleyip bırakın (JPEG, PNG, WebP, HEIC).
              </p>
              <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 10 }}>
                <button
                  type="button"
                  className="touch-btn btn-primary"
                  onClick={() => cameraInputRef.current?.click()}
                >
                  <Camera size={18} /> Kamerayla çek
                </button>
                <button
                  type="button"
                  className="touch-btn btn-secondary"
                  onClick={() => galleryInputRef.current?.click()}
                >
                  <ImagePlus size={18} /> Galeriden / Dosyadan seç
                </button>
              </div>
              <input
                ref={cameraInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                style={{ display: 'none' }}
                onChange={(e) => void handleFiles(e.target.files)}
              />
              <input
                ref={galleryInputRef}
                type="file"
                accept="image/*,.heic,.heif"
                multiple
                style={{ display: 'none' }}
                onChange={(e) => void handleFiles(e.target.files)}
              />
            </div>

            {/* Kuyruk durumu */}
            {queueItems.length > 0 && (
              <div className="card" style={{ padding: 14, marginBottom: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                  <strong>
                    İşlem kuyruğu ({completedCount}/{queueItems.length})
                  </strong>
                  <div style={{ display: 'flex', gap: 6 }}>
                    {isRunning && (
                      <>
                        <button
                          type="button"
                          className="touch-btn btn-secondary"
                          onClick={() => {
                            pausedRef.current = !pausedRef.current;
                            setIsPaused(pausedRef.current);
                          }}
                        >
                          {isPaused ? <Play size={16} /> : <Pause size={16} />}
                          {isPaused ? 'Sürdür' : 'Duraklat'}
                        </button>
                        <button type="button" className="touch-btn btn-danger" onClick={handleStopAndKeepOriginals}>
                          Durdur (Kalanları Orijinal Kaydet)
                        </button>
                      </>
                    )}
                    {!isRunning && queueItems.some((q) => q.status === 'error') && (
                      <button type="button" className="touch-btn btn-soft" onClick={handleRetryFailed}>
                        <RotateCcw size={16} /> Hatalıları yeniden dene
                      </button>
                    )}
                  </div>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 200, overflowY: 'auto' }}>
                  {queueItems.map((q) => (
                    <div
                      key={q.id}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: '6px 10px',
                        borderRadius: 8,
                        background: 'var(--surface)',
                        fontSize: '0.84rem',
                      }}
                    >
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '55%' }}>
                        {q.fileName}
                      </span>
                      <span
                        style={{
                          fontWeight: 700,
                          color:
                            q.status === 'error'
                              ? 'var(--danger)'
                              : q.status === 'done'
                              ? 'var(--success)'
                              : 'var(--primary)',
                        }}
                      >
                        {q.errorMessage ? q.errorMessage : q.stage}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {rejected.length > 0 && (
              <div className="card" style={{ padding: 12, marginBottom: 12, borderColor: '#F3C4CC', background: '#FDECEF' }}>
                <strong style={{ fontSize: '0.86rem', color: 'var(--danger)' }}>Aktarılamayan dosyalar:</strong>
                <ul style={{ margin: '6px 0 0', paddingLeft: 18, fontSize: '0.82rem' }}>
                  {rejected.map((r, i) => (
                    <li key={i}>
                      <strong>{r.fileName}</strong>: {r.reason}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {summary && (
              <div className="card" style={{ padding: 12, background: 'var(--primary-soft)', borderColor: 'var(--primary)' }}>
                <strong>İşlem özeti:</strong> {summary.extracted} parça ayıklandı, {summary.original} orijinal kaldı,{' '}
                {summary.failed} aktarılamadı.
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};
