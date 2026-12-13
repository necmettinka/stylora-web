import React, { useMemo, useState } from 'react';
import { Heart, MapPin, Search, Trash2, Download, Share2, Edit3, Plus } from 'lucide-react';
import { cleanOrphanBlobs, db, getMediaBlob } from '../db/database';
import { formatLocationPath, normalizeTurkishSearch } from '../domain/turkish';
import type { Closet, ClosetZone, Garment, Outfit } from '../domain/types';
import { useBlobUrl } from '../hooks/useBlobUrl';

interface Props {
  outfits: Outfit[];
  garments: Garment[];
  closets: Closet[];
  zones: ClosetZone[];
  onOpenCabinNew: () => void;
  onEditOutfit: (o: Outfit) => void;
  onOpenLocation: (closetId: string, zoneId: string | null) => void;
  onChanged: () => void;
}

const OutfitPreviewImg: React.FC<{ blobId: string | null; alt: string }> = ({ blobId, alt }) => {
  const url = useBlobUrl(blobId);
  if (!url) {
    return (
      <div style={{ height: 180, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)', fontSize: '0.84rem' }}>
        Önizleme yok
      </div>
    );
  }
  return <img src={url} alt={alt} style={{ width: '100%', height: 210, objectFit: 'contain' }} />;
};

export const OutfitsView: React.FC<Props> = ({
  outfits,
  garments,
  closets,
  zones,
  onOpenCabinNew,
  onEditOutfit,
  onOpenLocation,
  onChanged,
}) => {
  const [query, setQuery] = useState('');
  const [onlyFavorites, setOnlyFavorites] = useState(false);

  const garmentMap = useMemo(() => new Map(garments.map((g) => [g.id, g])), [garments]);
  const closetMap = useMemo(() => new Map(closets.map((c) => [c.id, c])), [closets]);
  const zoneMap = useMemo(() => new Map(zones.map((z) => [z.id, z])), [zones]);

  const filtered = useMemo(() => {
    const nq = normalizeTurkishSearch(query);
    return outfits
      .filter((o) => {
        if (onlyFavorites && !o.favorite) return false;
        if (!nq) return true;
        const itemNames = o.layers.map((l) => garmentMap.get(l.garmentId)?.name ?? '').join(' ');
        const hay = normalizeTurkishSearch(`${o.name} ${o.style} ${itemNames}`);
        return nq.split(' ').every((t) => hay.includes(t));
      })
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }, [outfits, query, onlyFavorites, garmentMap]);

  async function toggleFavorite(o: Outfit) {
    await db.outfits.update(o.id, { favorite: !o.favorite, updatedAt: Date.now() });
    onChanged();
  }

  async function deleteOutfit(o: Outfit) {
    await db.outfits.delete(o.id);
    await cleanOrphanBlobs();
    onChanged();
  }

  async function downloadOutfit(o: Outfit) {
    const blob = await getMediaBlob(o.previewBlobId);
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${o.name.replace(/\s+/g, '_')}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function shareOutfit(o: Outfit) {
    const blob = await getMediaBlob(o.previewBlobId);
    if (!blob) return;
    const file = new File([blob], `${o.name}.png`, { type: 'image/png' });
    if (navigator.share && navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ title: o.name, files: [file] });
        return;
      } catch {
        // fallback
      }
    }
    const url = URL.createObjectURL(blob);
    window.open(url, '_blank');
  }

  return (
    <section style={{ display: 'grid', gap: 12 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
        <div>
          <h1 style={{ fontSize: '1.55rem' }}>Kombinler</h1>
          <div style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>{outfits.length} kayıtlı kombin</div>
        </div>
        <button type="button" className="touch-btn btn-primary" onClick={onOpenCabinNew}>
          <Plus size={18} /> Yeni kombin
        </button>
      </div>

      <div style={{ display: 'flex', gap: 8 }}>
        <div style={{ position: 'relative', flex: 1 }}>
          <Search size={17} color="#6A5D60" style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)' }} />
          <input
            type="search"
            className="input-field"
            style={{ paddingLeft: 36 }}
            placeholder="Kombin veya parça adına göre ara..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <button
          type="button"
          className={`chip ${onlyFavorites ? 'active' : ''}`}
          onClick={() => setOnlyFavorites((f) => !f)}
        >
          <Heart size={15} fill={onlyFavorites ? '#65192F' : 'none'} /> Favoriler
        </button>
      </div>

      {filtered.length === 0 ? (
        <div className="card" style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)' }}>
          {outfits.length === 0
            ? 'Henüz kayıtlı kombin yok. Kabin veya Stilist üzerinden ilk kombininizi kaydedebilirsiniz.'
            : 'Aramaya uyan kombin bulunamadı.'}
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', gap: 14 }}>
          {filtered.map((o) => (
            <article key={o.id} className="card" style={{ overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
              <div style={{ position: 'relative', background: '#FAF6F2', borderBottom: '1px solid var(--border)' }}>
                <OutfitPreviewImg blobId={o.previewBlobId} alt={o.name} />
                <button
                  type="button"
                  className="btn-icon"
                  onClick={() => void toggleFavorite(o)}
                  aria-label={o.favorite ? 'Favoriden çıkar' : 'Favoriye ekle'}
                  style={{ position: 'absolute', top: 6, right: 6, background: 'rgba(255,252,250,0.9)' }}
                >
                  <Heart size={18} fill={o.favorite ? '#65192F' : 'none'} color="#65192F" />
                </button>
              </div>

              <div style={{ padding: 12, display: 'grid', gap: 8, flex: 1 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong style={{ fontSize: '1.02rem' }}>{o.name}</strong>
                  <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                    {o.style} · {new Date(o.createdAt).toLocaleDateString('tr-TR')}
                  </span>
                </div>

                {/* Her parçanın güncel fiziksel konumu + doğrudan dolapta vurgulama */}
                <div style={{ display: 'grid', gap: 4 }}>
                  {o.layers.map((l) => {
                    const g = garmentMap.get(l.garmentId);
                    if (!g) return null;
                    const loc = formatLocationPath(g.closetId, g.zoneId, closetMap, zoneMap);
                    return (
                      <button
                        key={l.garmentId}
                        type="button"
                        onClick={() => {
                          if (g.closetId) onOpenLocation(g.closetId, g.zoneId);
                        }}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: 8,
                          padding: '6px 8px',
                          borderRadius: 8,
                          background: 'var(--surface)',
                          textAlign: 'left',
                          fontSize: '0.8rem',
                          minHeight: 36,
                        }}
                      >
                        <span style={{ fontWeight: 700 }}>{g.name}</span>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: g.closetId ? 'var(--primary)' : 'var(--text-muted)' }}>
                          <MapPin size={13} /> {loc}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 'auto', paddingTop: 4 }}>
                  <button type="button" className="touch-btn btn-soft" style={{ flex: 1 }} onClick={() => onEditOutfit(o)}>
                    <Edit3 size={15} /> Kabinde aç
                  </button>
                  <button type="button" className="btn-icon btn-secondary" onClick={() => void downloadOutfit(o)} aria-label="Görseli indir">
                    <Download size={16} />
                  </button>
                  <button type="button" className="btn-icon btn-secondary" onClick={() => void shareOutfit(o)} aria-label="Paylaş">
                    <Share2 size={16} />
                  </button>
                  <button type="button" className="btn-icon btn-danger" onClick={() => void deleteOutfit(o)} aria-label="Kombini sil">
                    <Trash2 size={16} />
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
};
