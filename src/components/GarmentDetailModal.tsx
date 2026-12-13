import React, { useState } from 'react';
import {
  Heart,
  MapPin,
  Download,
  Trash2,
  Paintbrush,
  RotateCcw,
  Sparkles,
  ChevronDown,
  ChevronUp,
  Eye,
  X,
} from 'lucide-react';
import { db, deleteGarmentSafely, getMediaBlob, saveMediaBlob } from '../db/database';
import { CATEGORIES, COLORS, PATTERNS, SEASONS, STYLES } from '../domain/constants';
import type {
  Closet,
  ClosetZone,
  ExtractionMode,
  Garment,
  Outfit,
} from '../domain/types';
import { useBlobUrl } from '../hooks/useBlobUrl';
import { extractCandidatesFromSource } from '../cv/processingQueue';
import { BrushEditorModal } from './BrushEditorModal';

interface Props {
  garment: Garment;
  closets: Closet[];
  zones: ClosetZone[];
  outfits: Outfit[];
  onClose: () => void;
  onUpdated: (g: Garment) => void;
  onTryOn: (g: Garment) => void;
  onOpenLocation: (closetId: string, zoneId: string | null) => void;
  onDeleted: () => void;
}

export const GarmentDetailModal: React.FC<Props> = ({
  garment: initialGarment,
  closets,
  zones,
  outfits,
  onClose,
  onUpdated,
  onTryOn,
  onOpenLocation,
  onDeleted,
}) => {
  const [g, setG] = useState<Garment>(initialGarment);
  const [showOriginal, setShowOriginal] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const [showBrush, setShowBrush] = useState(false);
  const [busyMsg, setBusyMsg] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const cutoutUrl = useBlobUrl(g.isOriginalOnly ? g.sourceBlobId : g.cutoutBlobId || g.sourceBlobId);
  const sourceUrl = useBlobUrl(g.sourceBlobId);

  const closetZones = zones.filter((z) => z.closetId === g.closetId);
  const affectedOutfits = outfits.filter((o) => o.layers.some((l) => l.garmentId === g.id));

  async function saveChanges(tryAfter = false) {
    const updated: Garment = {
      ...g,
      categoryUncertain: false,
      updatedAt: Date.now(),
    };
    await db.garments.put(updated);
    onUpdated(updated);
    if (tryAfter) {
      onTryOn(updated);
    } else {
      onClose();
    }
  }

  async function handleReExtract(mode: ExtractionMode) {
    setBusyMsg('Yeniden ayıklanıyor...');
    try {
      const srcBlob = await getMediaBlob(g.sourceBlobId);
      if (!srcBlob) throw new Error('Kaynak görsel bulunamadı.');
      const candidates = await extractCandidatesFromSource(srcBlob, mode);
      if (candidates.length === 0) throw new Error('Parça bulunamadı.');
      const first = candidates[0];
      const cutoutBlobId = await saveMediaBlob(first.cutoutBlob);
      const maskBlobId = await saveMediaBlob(first.maskBlob);
      const thumbBlobId = await saveMediaBlob(first.thumbBlob);
      const next: Garment = {
        ...g,
        isOriginalOnly: false,
        cutoutBlobId,
        maskBlobId,
        thumbBlobId,
        cropOffset: first.cropOffset,
        silhouette: first.silhouette,
        extractionMode: mode,
        updatedAt: Date.now(),
      };
      await db.garments.put(next);
      setG(next);
      onUpdated(next);
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Yeniden ayıklama başarısız.');
    } finally {
      setBusyMsg(null);
    }
  }

  async function handleRevertToOriginal() {
    const next: Garment = {
      ...g,
      isOriginalOnly: true,
      updatedAt: Date.now(),
    };
    await db.garments.put(next);
    setG(next);
    onUpdated(next);
  }

  async function handleDownloadPng() {
    const blob = await getMediaBlob(g.cutoutBlobId || g.sourceBlobId);
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${g.name.replace(/\s+/g, '_')}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function handleDeleteConfirmed() {
    await deleteGarmentSafely(g.id);
    onDeleted();
    onClose();
  }

  return (
    <>
      <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Parça detayı">
        <div className="modal-sheet">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <h2 style={{ fontSize: '1.3rem' }}>{g.name}</h2>
            <button type="button" className="btn-icon btn-secondary" onClick={onClose} aria-label="Kapat">
              <X size={20} />
            </button>
          </div>

          {/* Önizleme ve basılı tutarak orijinal karşılaştırma */}
          <div
            className="checkerboard"
            style={{
              position: 'relative',
              height: 250,
              borderRadius: 16,
              border: '1px solid var(--border)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              overflow: 'hidden',
              marginBottom: 10,
            }}
            onPointerDown={() => setShowOriginal(true)}
            onPointerUp={() => setShowOriginal(false)}
            onPointerLeave={() => setShowOriginal(false)}
          >
            {(showOriginal ? sourceUrl : cutoutUrl) && (
              <img
                src={(showOriginal ? sourceUrl : cutoutUrl)!}
                alt={g.name}
                style={{ maxHeight: '100%', maxWidth: '100%', objectFit: 'contain' }}
              />
            )}
            <span
              style={{
                position: 'absolute',
                top: 10,
                left: 10,
                background: 'rgba(41, 31, 33, 0.78)',
                color: '#FFF7E9',
                padding: '4px 10px',
                borderRadius: 999,
                fontSize: '0.75rem',
                fontWeight: 700,
              }}
            >
              {showOriginal ? 'Orijinal' : g.isOriginalOnly ? 'Orijinal' : 'Ayıklanmış'}
            </span>
          </div>

          {/* Ayıklama ve fırça eylemleri */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 14 }}>
            <button
              type="button"
              className="touch-btn btn-secondary"
              onClick={() => setShowOriginal((s) => !s)}
            >
              <Eye size={16} /> {showOriginal ? 'Ayıklanmışı göster' : 'Orijinali göster'}
            </button>
            <button type="button" className="touch-btn btn-soft" onClick={() => setShowBrush(true)}>
              <Paintbrush size={16} /> Fırçayla düzelt
            </button>
            <select
              aria-label="Yeniden ayır"
              className="input-field"
              style={{ width: 'auto', minWidth: 140 }}
              value=""
              disabled={Boolean(busyMsg)}
              onChange={(e) => {
                const v = e.target.value as ExtractionMode;
                if (v === 'original') void handleRevertToOriginal();
                else if (v) void handleReExtract(v);
              }}
            >
              <option value="">{busyMsg || 'Yeniden ayır...'}</option>
              <option value="auto">Otomatik</option>
              <option value="product">Ürün</option>
              <option value="worn">Üzerimde</option>
              <option value="flat">Düz fon</option>
              <option value="person">Modeli ayır (kişiyi koru)</option>
              <option value="original">Orijinale dön</option>
            </select>
          </div>

          {g.categoryUncertain && (
            <div
              style={{
                padding: '10px 12px',
                borderRadius: 10,
                background: '#FFF4E0',
                border: '1px solid #F2C790',
                fontSize: '0.84rem',
                marginBottom: 12,
              }}
            >
              Kategori belirsiz görünüyor. Kabinde doğru hizalama için aşağıdaki kategoriyi kontrol edin.
            </div>
          )}

          {/* Temel bilgiler */}
          <div style={{ display: 'grid', gap: 10, marginBottom: 12 }}>
            <label style={{ display: 'grid', gap: 4, fontSize: '0.84rem', fontWeight: 700 }}>
              Parça adı
              <input
                className="input-field"
                value={g.name}
                onChange={(e) => setG({ ...g, name: e.target.value })}
              />
            </label>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <label style={{ display: 'grid', gap: 4, fontSize: '0.84rem', fontWeight: 700 }}>
                Kategori
                <select
                  className="input-field"
                  value={g.category}
                  onChange={(e) => setG({ ...g, category: e.target.value as Garment['category'], categoryUncertain: false })}
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>

              <label style={{ display: 'grid', gap: 4, fontSize: '0.84rem', fontWeight: 700 }}>
                Renk
                <select
                  className="input-field"
                  value={g.color}
                  onChange={(e) => setG({ ...g, color: e.target.value as Garment['color'] })}
                >
                  {COLORS.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {/* Fiziksel konum */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: 8, alignItems: 'end' }}>
              <label style={{ display: 'grid', gap: 4, fontSize: '0.84rem', fontWeight: 700 }}>
                Dolap
                <select
                  className="input-field"
                  value={g.closetId ?? ''}
                  onChange={(e) => setG({ ...g, closetId: e.target.value || null, zoneId: null })}
                >
                  <option value="">Konumsuz</option>
                  {closets.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>

              <label style={{ display: 'grid', gap: 4, fontSize: '0.84rem', fontWeight: 700 }}>
                Bölüm
                <select
                  className="input-field"
                  value={g.zoneId ?? ''}
                  disabled={!g.closetId}
                  onChange={(e) => setG({ ...g, zoneId: e.target.value || null })}
                >
                  <option value="">Dolap geneli</option>
                  {closetZones.map((z) => (
                    <option key={z.id} value={z.id}>
                      {z.name} ({z.type})
                    </option>
                  ))}
                </select>
              </label>

              {g.closetId && (
                <button
                  type="button"
                  className="touch-btn btn-soft"
                  onClick={() => onOpenLocation(g.closetId!, g.zoneId)}
                >
                  <MapPin size={16} /> Nerede?
                </button>
              )}
            </div>

            {/* Favori ve Giyilebilir / Çamaşırda */}
            <div style={{ display: 'flex', gap: 10 }}>
              <button
                type="button"
                className={`touch-btn ${g.favorite ? 'btn-soft' : 'btn-secondary'}`}
                onClick={() => setG({ ...g, favorite: !g.favorite })}
                style={{ flex: 1 }}
              >
                <Heart size={18} fill={g.favorite ? '#65192F' : 'none'} color="#65192F" />
                {g.favorite ? 'Favoride' : 'Favoriye ekle'}
              </button>
              <button
                type="button"
                className={`touch-btn ${g.status === 'laundry' ? 'btn-danger' : 'btn-secondary'}`}
                onClick={() => setG({ ...g, status: g.status === 'wearable' ? 'laundry' : 'wearable' })}
                style={{ flex: 1 }}
              >
                <RotateCcw size={16} />
                {g.status === 'wearable' ? 'Giyilebilir' : 'Çamaşırda'}
              </button>
            </div>
          </div>

          {/* Açılır diğer özellikler */}
          <button
            type="button"
            className="touch-btn btn-secondary"
            style={{ width: '100%', justifyContent: 'space-between', marginBottom: 10 }}
            onClick={() => setShowMore((s) => !s)}
          >
            <span>Diğer özellikler (alt kategori, mevsim, tarz, desen)</span>
            {showMore ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
          </button>

          {showMore && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 14 }}>
              <label style={{ display: 'grid', gap: 4, fontSize: '0.84rem', fontWeight: 700 }}>
                Alt kategori (crop, şort, pantolon...)
                <input
                  className="input-field"
                  placeholder="ör. crop, mini etek, kemer"
                  value={g.subCategory}
                  onChange={(e) => setG({ ...g, subCategory: e.target.value })}
                />
              </label>

              <label style={{ display: 'grid', gap: 4, fontSize: '0.84rem', fontWeight: 700 }}>
                Mevsim
                <select
                  className="input-field"
                  value={g.season}
                  onChange={(e) => setG({ ...g, season: e.target.value as Garment['season'] })}
                >
                  {SEASONS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </label>

              <label style={{ display: 'grid', gap: 4, fontSize: '0.84rem', fontWeight: 700 }}>
                Tarz
                <select
                  className="input-field"
                  value={g.style}
                  onChange={(e) => setG({ ...g, style: e.target.value as Garment['style'] })}
                >
                  {STYLES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </label>

              <label style={{ display: 'grid', gap: 4, fontSize: '0.84rem', fontWeight: 700 }}>
                Desen
                <select
                  className="input-field"
                  value={g.pattern}
                  onChange={(e) => setG({ ...g, pattern: e.target.value as Garment['pattern'] })}
                >
                  {PATTERNS.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}

          {/* Alt işlem düğmeleri */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, justifyContent: 'space-between', marginTop: 12 }}>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="touch-btn btn-secondary" onClick={handleDownloadPng}>
                <Download size={16} /> Şeffaf PNG indir
              </button>
              <button type="button" className="touch-btn btn-danger" onClick={() => setConfirmDelete(true)}>
                <Trash2 size={16} /> Sil
              </button>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="touch-btn btn-secondary" onClick={() => void saveChanges(false)}>
                Kaydet
              </button>
              <button type="button" className="touch-btn btn-primary" onClick={() => void saveChanges(true)}>
                <Sparkles size={16} /> Kaydet ve dene
              </button>
            </div>
          </div>

          {confirmDelete && (
            <div className="card" style={{ padding: 14, marginTop: 12, borderColor: 'var(--danger)', background: '#FDECEF' }}>
              <p style={{ margin: '0 0 10px', fontSize: '0.88rem' }}>
                <strong>{g.name}</strong> silinecek.
                {affectedOutfits.length > 0
                  ? ` Bu parça ${affectedOutfits.length} kayıtlı kombinde yer alıyor; silinince yalnızca bu katman çıkarılacak (boş kalan kombinler temizlenir).`
                  : ' Bu işlem geri alınamaz.'}
              </p>
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                <button type="button" className="touch-btn btn-secondary" onClick={() => setConfirmDelete(false)}>
                  Vazgeç
                </button>
                <button type="button" className="touch-btn btn-danger" onClick={handleDeleteConfirmed}>
                  Evet, sil
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {showBrush && (
        <BrushEditorModal
          garment={g}
          onClose={() => setShowBrush(false)}
          onApplied={async (updated) => {
            await db.garments.put(updated);
            setG(updated);
            onUpdated(updated);
            setShowBrush(false);
          }}
        />
      )}
    </>
  );
};
