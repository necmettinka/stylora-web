import React, { useMemo, useRef, useState } from 'react';
import {
  Plus,
  Camera,
  Trash2,
  Edit3,
  MoveRight,
  Crosshair,
  ImageOff,
} from 'lucide-react';
import { db, saveMediaBlob } from '../db/database';
import { ZONE_TYPES } from '../domain/constants';
import type { Closet, ClosetZone, Garment, ZoneType } from '../domain/types';
import { useBlobUrl } from '../hooks/useBlobUrl';
import { prepareSourceAndThumb } from '../cv/imageUtils';
import { MoveGarmentsModal } from './MoveGarmentsModal';

interface Props {
  closets: Closet[];
  zones: ClosetZone[];
  garments: Garment[];
  highlightedClosetId: string | null;
  highlightedZoneId: string | null;
  onChanged: () => void;
  onSelectGarment: (g: Garment) => void;
}

export const ClosetsView: React.FC<Props> = ({
  closets,
  zones,
  garments,
  highlightedClosetId,
  highlightedZoneId,
  onChanged,
  onSelectGarment,
}) => {
  const [activeClosetId, setActiveClosetId] = useState<string | null>(
    highlightedClosetId ?? closets[0]?.id ?? null
  );
  const [selectedZoneId, setSelectedZoneId] = useState<string | null>(highlightedZoneId);
  const [newClosetName, setNewClosetName] = useState('');
  const [renamingClosetId, setRenamingClosetId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');

  const [newZoneName, setNewZoneName] = useState('');
  const [newZoneType, setNewZoneType] = useState<ZoneType>('Çekmece');
  const [drawingForZoneId, setDrawingForZoneId] = useState<string | null>(null);
  const [firstCorner, setFirstCorner] = useState<{ x: number; y: number } | null>(null);
  const [dragCurrent, setDragCurrent] = useState<{ x: number; y: number } | null>(null);

  const [confirmDeleteCloset, setConfirmDeleteCloset] = useState<Closet | null>(null);
  const [confirmDeleteZone, setConfirmDeleteZone] = useState<ClosetZone | null>(null);
  const [showMoveModal, setShowMoveModal] = useState(false);

  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);

  const effectiveClosetId =
    highlightedClosetId && closets.some((c) => c.id === highlightedClosetId)
      ? highlightedClosetId
      : activeClosetId && closets.some((c) => c.id === activeClosetId)
      ? activeClosetId
      : closets[0]?.id ?? null;

  const activeCloset = closets.find((c) => c.id === effectiveClosetId) ?? null;
  const activeZones = useMemo(
    () => zones.filter((z) => z.closetId === activeCloset?.id).sort((a, b) => a.orderNumber - b.orderNumber),
    [zones, activeCloset]
  );

  const effectiveZoneId =
    highlightedZoneId && activeZones.some((z) => z.id === highlightedZoneId)
      ? highlightedZoneId
      : selectedZoneId;

  const photoUrl = useBlobUrl(activeCloset?.photoBlobId);

  const filteredGarments = useMemo(() => {
    if (!activeCloset) return [];
    return garments.filter((g) => {
      if (g.closetId !== activeCloset.id) return false;
      if (effectiveZoneId && g.zoneId !== effectiveZoneId) return false;
      return true;
    });
  }, [garments, activeCloset, effectiveZoneId]);

  async function handleAddCloset(e: React.FormEvent) {
    e.preventDefault();
    const name = newClosetName.trim();
    if (!name) return;
    const now = Date.now();
    const closet: Closet = {
      id: `c_${crypto.randomUUID()}`,
      name,
      photoBlobId: null,
      createdAt: now,
      updatedAt: now,
    };
    await db.closets.put(closet);
    setNewClosetName('');
    setActiveClosetId(closet.id);
    setSelectedZoneId(null);
    onChanged();
  }

  async function handleUploadClosetPhoto(file: File | undefined) {
    if (!file || !activeCloset) return;
    const { sourceBlob, width, height } = await prepareSourceAndThumb(file, 1600, 360);
    const photoBlobId = await saveMediaBlob(sourceBlob);
    const hadPreviousPhoto = Boolean(activeCloset.photoBlobId);

    await db.transaction('rw', [db.closets, db.closetZones], async () => {
      await db.closets.update(activeCloset.id, {
        photoBlobId,
        photoWidth: width,
        photoHeight: height,
        updatedAt: Date.now(),
      });
      // Fotoğraf değişince bölüm adlarını ve atamaları koru, eski koordinatları temizle
      if (hadPreviousPhoto) {
        const cz = await db.closetZones.where('closetId').equals(activeCloset.id).toArray();
        for (const z of cz) {
          await db.closetZones.update(z.id, { rect: null });
        }
      }
    });
    onChanged();
  }

  async function handleRemoveClosetPhoto() {
    if (!activeCloset) return;
    await db.transaction('rw', [db.closets, db.closetZones], async () => {
      await db.closets.update(activeCloset.id, { photoBlobId: null, updatedAt: Date.now() });
      const cz = await db.closetZones.where('closetId').equals(activeCloset.id).toArray();
      for (const z of cz) {
        await db.closetZones.update(z.id, { rect: null });
      }
    });
    onChanged();
  }

  async function handleAddZone(e: React.FormEvent) {
    e.preventDefault();
    if (!activeCloset) return;
    const name = newZoneName.trim();
    if (!name) return;
    const nextNum = activeZones.length > 0 ? Math.max(...activeZones.map((z) => z.orderNumber)) + 1 : 1;
    const zone: ClosetZone = {
      id: `z_${crypto.randomUUID()}`,
      closetId: activeCloset.id,
      name,
      type: newZoneType,
      orderNumber: nextNum,
      rect: null,
      createdAt: Date.now(),
    };
    await db.closetZones.put(zone);
    setNewZoneName('');
    setSelectedZoneId(zone.id);
    if (activeCloset.photoBlobId) {
      setDrawingForZoneId(zone.id);
    }
    onChanged();
  }

  function clientToImageNorm(clientX: number, clientY: number): { x: number; y: number } | null {
    const img = imgRef.current;
    if (!img) return null;
    const rect = img.getBoundingClientRect();
    // Görsel dışındaki boşluklara dokunuşu yoksay
    if (clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) {
      return null;
    }
    const x = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    return { x: Number(x.toFixed(4)), y: Number(y.toFixed(4)) };
  }

  async function commitRect(zoneId: string, p1: { x: number; y: number }, p2: { x: number; y: number }) {
    const x1 = Math.min(p1.x, p2.x);
    const y1 = Math.min(p1.y, p2.y);
    const x2 = Math.max(p1.x, p2.x);
    const y2 = Math.max(p1.y, p2.y);
    if (x2 - x1 < 0.02 || y2 - y1 < 0.02) return;
    await db.closetZones.update(zoneId, { rect: { x1, y1, x2, y2 } });
    setDrawingForZoneId(null);
    setFirstCorner(null);
    setDragCurrent(null);
    setSelectedZoneId(zoneId);
    onChanged();
  }

  function handleImagePointerDown(e: React.PointerEvent<HTMLDivElement>) {
    const pt = clientToImageNorm(e.clientX, e.clientY);
    if (!pt) return;

    if (drawingForZoneId) {
      if (!firstCorner) {
        setFirstCorner(pt);
        setDragCurrent(pt);
      } else {
        void commitRect(drawingForZoneId, firstCorner, pt);
      }
      return;
    }

    // Seçim modu: kesişen alanlarda EN KÜÇÜK kapsayan alanı seç
    const hits = activeZones.filter(
      (z) => z.rect && pt.x >= z.rect.x1 && pt.x <= z.rect.x2 && pt.y >= z.rect.y1 && pt.y <= z.rect.y2
    );
    if (hits.length > 0) {
      hits.sort((a, b) => {
        const areaA = (a.rect!.x2 - a.rect!.x1) * (a.rect!.y2 - a.rect!.y1);
        const areaB = (b.rect!.x2 - b.rect!.x1) * (b.rect!.y2 - b.rect!.y1);
        return areaA - areaB;
      });
      setSelectedZoneId(hits[0].id);
    } else {
      setSelectedZoneId(null);
    }
  }

  function handleImagePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!drawingForZoneId || !firstCorner) return;
    const pt = clientToImageNorm(e.clientX, e.clientY);
    if (pt) setDragCurrent(pt);
  }

  function handleImagePointerUp(e: React.PointerEvent<HTMLDivElement>) {
    if (!drawingForZoneId || !firstCorner) return;
    const pt = clientToImageNorm(e.clientX, e.clientY);
    if (pt) {
      const dist = Math.hypot(pt.x - firstCorner.x, pt.y - firstCorner.y);
      // Sürükleyerek çizdiyse hemen tamamla; tek dokunuşsa ikinci köşeyi bekle
      if (dist > 0.05) {
        void commitRect(drawingForZoneId, firstCorner, pt);
      }
    }
  }

  async function deleteCloset(closet: Closet) {
    await db.transaction('rw', [db.closets, db.closetZones, db.garments], async () => {
      await db.closets.delete(closet.id);
      await db.closetZones.where('closetId').equals(closet.id).delete();
      const affected = await db.garments.where('closetId').equals(closet.id).toArray();
      for (const g of affected) {
        await db.garments.update(g.id, { closetId: null, zoneId: null });
      }
    });
    setConfirmDeleteCloset(null);
    setActiveClosetId(null);
    onChanged();
  }

  async function deleteZone(zone: ClosetZone) {
    await db.transaction('rw', [db.closetZones, db.garments], async () => {
      await db.closetZones.delete(zone.id);
      const affected = await db.garments.where('zoneId').equals(zone.id).toArray();
      for (const g of affected) {
        await db.garments.update(g.id, { zoneId: null });
      }
    });
    setConfirmDeleteZone(null);
    if (selectedZoneId === zone.id) setSelectedZoneId(null);
    onChanged();
  }

  return (
    <section style={{ display: 'grid', gap: 14 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
        <div>
          <h1 style={{ fontSize: '1.55rem' }}>Dolaplarım</h1>
          <div style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>
            {closets.length} dolap · {zones.length} bölüm
          </div>
        </div>
        <button type="button" className="touch-btn btn-soft" onClick={() => setShowMoveModal(true)}>
          <MoveRight size={17} /> Çoklu taşı
        </button>
      </div>

      {/* Yeni dolap ekle */}
      <form onSubmit={handleAddCloset} style={{ display: 'flex', gap: 8 }}>
        <input
          className="input-field"
          placeholder="Örn. Yatak odası › Sağ dolap"
          value={newClosetName}
          onChange={(e) => setNewClosetName(e.target.value)}
        />
        <button type="submit" className="touch-btn btn-primary">
          <Plus size={18} /> Dolap ekle
        </button>
      </form>

      {/* Dolap sekmeleri */}
      {closets.length > 0 && (
        <div className="chip-row">
          {closets.map((c) => {
            const count = garments.filter((g) => g.closetId === c.id).length;
            return (
              <button
                key={c.id}
                type="button"
                className={`chip ${activeCloset?.id === c.id ? 'active' : ''}`}
                onClick={() => {
                  setActiveClosetId(c.id);
                  setSelectedZoneId(null);
                }}
              >
                {c.name} ({count})
              </button>
            );
          })}
        </div>
      )}

      {activeCloset && (
        <div style={{ display: 'grid', gap: 14 }}>
          {/* Dolap üst çubuğu */}
          <div className="card" style={{ padding: 14, display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
            {renamingClosetId === activeCloset.id ? (
              <div style={{ display: 'flex', gap: 8, flex: 1 }}>
                <input className="input-field" value={renameText} onChange={(e) => setRenameText(e.target.value)} />
                <button
                  type="button"
                  className="touch-btn btn-primary"
                  onClick={async () => {
                    if (renameText.trim()) {
                      await db.closets.update(activeCloset.id, { name: renameText.trim(), updatedAt: Date.now() });
                      onChanged();
                    }
                    setRenamingClosetId(null);
                  }}
                >
                  Kaydet
                </button>
              </div>
            ) : (
              <strong style={{ fontSize: '1.05rem' }}>{activeCloset.name}</strong>
            )}

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <button
                type="button"
                className="touch-btn btn-secondary"
                onClick={() => {
                  setRenamingClosetId(activeCloset.id);
                  setRenameText(activeCloset.name);
                }}
              >
                <Edit3 size={16} /> Yeniden adlandır
              </button>
              <button type="button" className="touch-btn btn-secondary" onClick={() => photoInputRef.current?.click()}>
                <Camera size={16} /> {activeCloset.photoBlobId ? 'Fotoğrafı değiştir' : 'Fotoğraf ekle'}
              </button>
              {activeCloset.photoBlobId && (
                <button type="button" className="touch-btn btn-secondary" onClick={handleRemoveClosetPhoto}>
                  <ImageOff size={16} /> Fotoğrafı kaldır
                </button>
              )}
              <button type="button" className="touch-btn btn-danger" onClick={() => setConfirmDeleteCloset(activeCloset)}>
                <Trash2 size={16} /> Dolabı sil
              </button>
              <input
                ref={photoInputRef}
                type="file"
                accept="image/*"
                style={{ display: 'none' }}
                onChange={(e) => {
                  void handleUploadClosetPhoto(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
            </div>
          </div>

          {/* Dolap fotoğrafı ve 0..1 bölge çizimi */}
          {photoUrl && (
            <div className="card" style={{ padding: 12 }}>
              {drawingForZoneId && (
                <div
                  style={{
                    marginBottom: 8,
                    padding: '8px 12px',
                    borderRadius: 10,
                    background: 'var(--primary-soft)',
                    color: 'var(--primary)',
                    fontSize: '0.86rem',
                    fontWeight: 700,
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                  }}
                >
                  <span>
                    {firstCorner
                      ? 'Şimdi karşı köşeye dokunun veya sürüklemeyi bırakın.'
                      : 'Fotoğraf üzerinde bölümün ilk köşesine dokunun veya sürükleyin.'}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setDrawingForZoneId(null);
                      setFirstCorner(null);
                      setDragCurrent(null);
                    }}
                    style={{ textDecoration: 'underline', fontWeight: 700 }}
                  >
                    İptal
                  </button>
                </div>
              )}

              <div
                onPointerDown={handleImagePointerDown}
                onPointerMove={handleImagePointerMove}
                onPointerUp={handleImagePointerUp}
                style={{
                  position: 'relative',
                  display: 'inline-block',
                  maxWidth: '100%',
                  touchAction: drawingForZoneId ? 'none' : 'auto',
                  cursor: drawingForZoneId ? 'crosshair' : 'pointer',
                }}
              >
                <img
                  ref={imgRef}
                  src={photoUrl}
                  alt={activeCloset.name}
                  style={{ display: 'block', maxWidth: '100%', maxHeight: 440, borderRadius: 12, userSelect: 'none' }}
                  draggable={false}
                />

                {activeZones.map((z) => {
                  if (!z.rect) return null;
                  const isSel = effectiveZoneId === z.id;
                  return (
                    <div
                      key={z.id}
                      style={{
                        position: 'absolute',
                        left: `${z.rect.x1 * 100}%`,
                        top: `${z.rect.y1 * 100}%`,
                        width: `${(z.rect.x2 - z.rect.x1) * 100}%`,
                        height: `${(z.rect.y2 - z.rect.y1) * 100}%`,
                        border: isSel ? '3px solid #65192F' : '2px dashed rgba(101, 25, 47, 0.72)',
                        background: isSel ? 'rgba(101, 25, 47, 0.24)' : 'rgba(255, 247, 233, 0.18)',
                        borderRadius: 6,
                        pointerEvents: 'none',
                      }}
                    >
                      <span
                        style={{
                          position: 'absolute',
                          top: 4,
                          left: 4,
                          background: isSel ? '#65192F' : 'rgba(41,31,33,0.82)',
                          color: '#FFF7E9',
                          fontSize: '0.72rem',
                          fontWeight: 700,
                          padding: '2px 6px',
                          borderRadius: 6,
                        }}
                      >
                        {z.orderNumber}. {z.name}
                      </span>
                    </div>
                  );
                })}

                {firstCorner && dragCurrent && (
                  <div
                    style={{
                      position: 'absolute',
                      left: `${Math.min(firstCorner.x, dragCurrent.x) * 100}%`,
                      top: `${Math.min(firstCorner.y, dragCurrent.y) * 100}%`,
                      width: `${Math.abs(dragCurrent.x - firstCorner.x) * 100}%`,
                      height: `${Math.abs(dragCurrent.y - firstCorner.y) * 100}%`,
                      border: '2px solid #F2C790',
                      background: 'rgba(242, 199, 144, 0.25)',
                      pointerEvents: 'none',
                    }}
                  />
                )}
              </div>
            </div>
          )}

          {/* Bölüm ekleme ve bölüm listesi */}
          <div className="card" style={{ padding: 14, display: 'grid', gap: 10 }}>
            <form onSubmit={handleAddZone} style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <input
                className="input-field"
                style={{ flex: '1 1 180px' }}
                placeholder="Bölüm adı (ör. 2. çekmece)"
                value={newZoneName}
                onChange={(e) => setNewZoneName(e.target.value)}
              />
              <select
                className="input-field"
                style={{ width: 'auto', minWidth: 120 }}
                value={newZoneType}
                onChange={(e) => setNewZoneType(e.target.value as ZoneType)}
              >
                {ZONE_TYPES.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
              <button type="submit" className="touch-btn btn-primary">
                <Plus size={16} /> Bölüm ekle
              </button>
            </form>

            {activeZones.length > 0 && (
              <div style={{ display: 'grid', gap: 6 }}>
                <button
                  type="button"
                  className={`chip ${effectiveZoneId === null ? 'active' : ''}`}
                  style={{ width: 'fit-content' }}
                  onClick={() => setSelectedZoneId(null)}
                >
                  Tüm dolap ({garments.filter((g) => g.closetId === activeCloset.id).length})
                </button>
                {activeZones.map((z) => {
                  const zCount = garments.filter((g) => g.zoneId === z.id).length;
                  const isSel = effectiveZoneId === z.id;
                  return (
                    <div
                      key={z.id}
                      style={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 8,
                        padding: '8px 10px',
                        borderRadius: 10,
                        background: isSel ? 'var(--primary-soft)' : 'var(--surface)',
                        border: `1px solid ${isSel ? 'var(--primary)' : 'var(--border)'}`,
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedZoneId(isSel ? null : z.id)}
                        style={{ textAlign: 'left', flex: 1, minHeight: 36, fontWeight: 700, fontSize: '0.9rem' }}
                      >
                        {z.orderNumber}. {z.name} <span style={{ fontWeight: 500, color: 'var(--text-muted)' }}>({z.type} · {zCount} parça)</span>
                      </button>
                      <div style={{ display: 'flex', gap: 6 }}>
                        {activeCloset.photoBlobId && (
                          <button
                            type="button"
                            className="touch-btn btn-secondary"
                            style={{ padding: '6px 10px', fontSize: '0.8rem' }}
                            onClick={() => {
                              setDrawingForZoneId(z.id);
                              setFirstCorner(null);
                            }}
                          >
                            <Crosshair size={14} /> {z.rect ? 'Yeniden işaretle' : 'Fotoğrafta işaretle'}
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn-icon btn-danger"
                          aria-label={`${z.name} bölümünü sil`}
                          onClick={() => setConfirmDeleteZone(z)}
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Seçili dolap/bölümdeki parçalar */}
          <div>
            <h3 style={{ fontSize: '1.1rem', marginBottom: 8 }}>
              {effectiveZoneId
                ? `${activeCloset.name} › ${activeZones.find((z) => z.id === effectiveZoneId)?.name ?? ''} (${filteredGarments.length})`
                : `${activeCloset.name} içindeki parçalar (${filteredGarments.length})`}
            </h3>
            {filteredGarments.length === 0 ? (
              <div className="card" style={{ padding: 18, color: 'var(--text-muted)', fontSize: '0.9rem' }}>
                Bu bölümde henüz parça yok. "Çoklu taşı" ile parça ekleyebilirsiniz.
              </div>
            ) : (
              <div className="garment-grid-3">
                {filteredGarments.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    className="card"
                    style={{ padding: 10, textAlign: 'left' }}
                    onClick={() => onSelectGarment(g)}
                  >
                    <div style={{ fontWeight: 700, fontSize: '0.88rem' }}>{g.name}</div>
                    <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>{g.category} · {g.color}</div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Dolap silme onayı */}
      {confirmDeleteCloset && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-sheet">
            <h3 style={{ fontSize: '1.2rem', marginBottom: 8 }}>Dolabı sil</h3>
            <p>
              <strong>{confirmDeleteCloset.name}</strong> silinecek. İçindeki{' '}
              <strong>{garments.filter((g) => g.closetId === confirmDeleteCloset.id).length}</strong> parçanın yalnızca konum bağı kaldırılacak, parçalar dolapta kalacaktır.
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <button type="button" className="touch-btn btn-secondary" onClick={() => setConfirmDeleteCloset(null)}>Vazgeç</button>
              <button type="button" className="touch-btn btn-danger" onClick={() => void deleteCloset(confirmDeleteCloset)}>Sil</button>
            </div>
          </div>
        </div>
      )}

      {/* Bölüm silme onayı */}
      {confirmDeleteZone && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-sheet">
            <h3 style={{ fontSize: '1.2rem', marginBottom: 8 }}>Bölümü sil</h3>
            <p>
              <strong>{confirmDeleteZone.name}</strong> silinecek. Bu bölümdeki{' '}
              <strong>{garments.filter((g) => g.zoneId === confirmDeleteZone.id).length}</strong> parçanın yalnızca bölüm bağı kaldırılacak, parçalar silinmeyecektir.
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <button type="button" className="touch-btn btn-secondary" onClick={() => setConfirmDeleteZone(null)}>Vazgeç</button>
              <button type="button" className="touch-btn btn-danger" onClick={() => void deleteZone(confirmDeleteZone)}>Sil</button>
            </div>
          </div>
        </div>
      )}

      {showMoveModal && (
        <MoveGarmentsModal
          garments={garments}
          closets={closets}
          zones={zones}
          initialTargetClosetId={activeCloset?.id ?? null}
          initialTargetZoneId={effectiveZoneId}
          onClose={() => setShowMoveModal(false)}
          onMoved={onChanged}
        />
      )}
    </section>
  );
};
