import React, { useMemo, useState } from 'react';
import { Search, X, Check } from 'lucide-react';
import { db } from '../db/database';
import { matchesTurkishQuery } from '../domain/turkish';
import type { Closet, ClosetZone, Garment } from '../domain/types';

interface Props {
  garments: Garment[];
  closets: Closet[];
  zones: ClosetZone[];
  initialSelectedIds?: string[];
  initialTargetClosetId?: string | null;
  initialTargetZoneId?: string | null;
  onClose: () => void;
  onMoved: () => void;
}

export const MoveGarmentsModal: React.FC<Props> = ({
  garments,
  closets,
  zones,
  initialSelectedIds = [],
  initialTargetClosetId = null,
  initialTargetZoneId = null,
  onClose,
  onMoved,
}) => {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set(initialSelectedIds));
  const [search, setSearch] = useState('');
  const [targetClosetId, setTargetClosetId] = useState<string>(initialTargetClosetId ?? '');
  const [targetZoneId, setTargetZoneId] = useState<string>(initialTargetZoneId ?? '');

  const closetMap = useMemo(() => new Map(closets.map((c) => [c.id, c])), [closets]);
  const zoneMap = useMemo(() => new Map(zones.map((z) => [z.id, z])), [zones]);

  const filtered = useMemo(() => {
    return garments.filter((g) => matchesTurkishQuery(search, g, closetMap, zoneMap));
  }, [garments, search, closetMap, zoneMap]);

  function toggle(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function handleMove(clearLocation = false) {
    if (selectedIds.size === 0) return;
    const cid = clearLocation ? null : targetClosetId || null;
    const zid = clearLocation ? null : targetZoneId || null;
    const now = Date.now();
    await db.transaction('rw', db.garments, async () => {
      for (const id of selectedIds) {
        await db.garments.update(id, { closetId: cid, zoneId: zid, updatedAt: now });
      }
    });
    onMoved();
    onClose();
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Parçaları taşı">
      <div className="modal-sheet">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <h2 style={{ fontSize: '1.25rem' }}>Parçaları taşı ({selectedIds.size} seçili)</h2>
          <button type="button" className="btn-icon btn-secondary" onClick={onClose} aria-label="Kapat">
            <X size={20} />
          </button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 12 }}>
          <label style={{ display: 'grid', gap: 4, fontSize: '0.82rem', fontWeight: 700 }}>
            Hedef dolap
            <select
              className="input-field"
              value={targetClosetId}
              onChange={(e) => {
                setTargetClosetId(e.target.value);
                setTargetZoneId('');
              }}
            >
              <option value="">Dolap seçin...</option>
              {closets.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </label>
          <label style={{ display: 'grid', gap: 4, fontSize: '0.82rem', fontWeight: 700 }}>
            Hedef bölüm
            <select
              className="input-field"
              value={targetZoneId}
              disabled={!targetClosetId}
              onChange={(e) => setTargetZoneId(e.target.value)}
            >
              <option value="">Dolap geneli</option>
              {zones
                .filter((z) => z.closetId === targetClosetId)
                .map((z) => (
                  <option key={z.id} value={z.id}>
                    {z.orderNumber}. {z.name} ({z.type})
                  </option>
                ))}
            </select>
          </label>
        </div>

        <div style={{ position: 'relative', marginBottom: 10 }}>
          <Search size={16} color="#6A5D60" style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)' }} />
          <input
            type="search"
            className="input-field"
            style={{ paddingLeft: 36 }}
            placeholder="Taşınacak parçayı ara..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        <div style={{ maxHeight: 260, overflowY: 'auto', display: 'grid', gap: 6, marginBottom: 14 }}>
          {filtered.map((g) => {
            const checked = selectedIds.has(g.id);
            return (
              <button
                key={g.id}
                type="button"
                onClick={() => toggle(g.id)}
                className="card"
                style={{
                  padding: '10px 12px',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  borderColor: checked ? 'var(--primary)' : 'var(--border)',
                  background: checked ? 'var(--primary-soft)' : 'var(--surface-elevated)',
                  textAlign: 'left',
                }}
              >
                <div>
                  <div style={{ fontWeight: 700, fontSize: '0.88rem' }}>{g.name}</div>
                  <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>{g.category} · {g.color}</div>
                </div>
                {checked && <Check size={18} color="#65192F" />}
              </button>
            );
          })}
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, justifyContent: 'space-between' }}>
          <button
            type="button"
            className="touch-btn btn-secondary"
            disabled={selectedIds.size === 0}
            onClick={() => void handleMove(true)}
          >
            Konumu kaldır
          </button>
          <button
            type="button"
            className="touch-btn btn-primary"
            disabled={selectedIds.size === 0 || !targetClosetId}
            onClick={() => void handleMove(false)}
          >
            Seçilenleri taşı
          </button>
        </div>
      </div>
    </div>
  );
};
