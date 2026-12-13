import React, { useMemo, useRef, useState } from 'react';
import {
  Search,
  Heart,
  SlidersHorizontal,
  Grid2x2,
  Grid3x3,
  FolderOpen,
  Sparkles,
  MapPin,
  Plus,
  X,
  MoveRight,
} from 'lucide-react';
import { CATEGORIES, COLORS, COLOR_SWATCHES, SEASONS } from '../domain/constants';
import { compareTurkishAlpha, formatLocationPath, matchesTurkishQuery } from '../domain/turkish';
import type {
  Closet,
  ClosetZone,
  ColorName,
  Garment,
  SeasonName,
  SortOrder,
  WardrobeCategory,
} from '../domain/types';
import { useBlobUrl } from '../hooks/useBlobUrl';

interface Props {
  garments: Garment[];
  outfitCount: number;
  closets: Closet[];
  zones: ClosetZone[];
  columns: 2 | 3;
  sortOrder: SortOrder;
  onChangeColumns: (cols: 2 | 3) => void;
  onChangeSortOrder: (order: SortOrder) => void;
  onOpenAdd: () => void;
  onOpenClosets: () => void;
  onOpenCabin: () => void;
  onSelectGarment: (g: Garment) => void;
  onTryOn: (g: Garment) => void;
  onToggleFavorite: (g: Garment) => void;
  onOpenLocation: (closetId: string, zoneId: string | null) => void;
  onQuickMoveGarment: (g: Garment) => void;
}

const GarmentCard: React.FC<{
  garment: Garment;
  locationLabel: string;
  onOpenDetail: () => void;
  onTryOn: () => void;
  onToggleFav: () => void;
  onOpenLocation: () => void;
  onQuickMove: () => void;
}> = ({ garment, locationLabel, onOpenDetail, onTryOn, onToggleFav, onOpenLocation, onQuickMove }) => {
  const thumbUrl = useBlobUrl(garment.thumbBlobId);
  const longPressRef = useRef<number | null>(null);

  return (
    <article
      className="card"
      style={{
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
      }}
      onPointerDown={() => {
        longPressRef.current = window.setTimeout(() => {
          onQuickMove();
        }, 550);
      }}
      onPointerUp={() => {
        if (longPressRef.current) clearTimeout(longPressRef.current);
      }}
      onPointerLeave={() => {
        if (longPressRef.current) clearTimeout(longPressRef.current);
      }}
    >
      <div style={{ position: 'relative' }}>
        <button
          type="button"
          onClick={onOpenDetail}
          aria-label={`${garment.name} ayrıntılarını aç`}
          className="checkerboard"
          style={{
            width: '100%',
            aspectRatio: '1 / 1.1',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 8,
          }}
        >
          {thumbUrl && (
            <img
              src={thumbUrl}
              alt={garment.name}
              loading="lazy"
              style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }}
            />
          )}
        </button>

        <button
          type="button"
          className="btn-icon"
          onClick={onToggleFav}
          aria-label={garment.favorite ? 'Favoriden çıkar' : 'Favoriye ekle'}
          style={{
            position: 'absolute',
            top: 4,
            right: 4,
            background: 'rgba(255, 252, 250, 0.88)',
          }}
        >
          <Heart size={18} fill={garment.favorite ? '#65192F' : 'none'} color="#65192F" />
        </button>

        {(garment.isOriginalOnly || garment.status === 'laundry') && (
          <div style={{ position: 'absolute', top: 8, left: 8, display: 'flex', flexDirection: 'column', gap: 4 }}>
            {garment.isOriginalOnly && (
              <span style={{ background: '#291F21', color: '#FFF7E9', fontSize: '0.68rem', fontWeight: 700, padding: '2px 7px', borderRadius: 999 }}>
                Orijinal
              </span>
            )}
            {garment.status === 'laundry' && (
              <span style={{ background: '#A62639', color: '#FFF7E9', fontSize: '0.68rem', fontWeight: 700, padding: '2px 7px', borderRadius: 999 }}>
                Çamaşırda
              </span>
            )}
          </div>
        )}
      </div>

      <div style={{ padding: '10px 10px 8px', display: 'flex', flexDirection: 'column', gap: 6, flex: 1 }}>
        <div style={{ fontWeight: 700, fontSize: '0.9rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {garment.name}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.78rem', color: 'var(--text-muted)' }}>
          <span
            style={{
              width: 11,
              height: 11,
              borderRadius: 999,
              background: COLOR_SWATCHES[garment.color],
              border: '1px solid rgba(0,0,0,0.18)',
              flexShrink: 0,
            }}
          />
          <span>{garment.color}</span>
        </div>

        <button
          type="button"
          onClick={onOpenLocation}
          style={{
            minHeight: 32,
            display: 'flex',
            alignItems: 'center',
            gap: 4,
            fontSize: '0.76rem',
            color: garment.closetId ? 'var(--primary)' : 'var(--text-muted)',
            textAlign: 'left',
          }}
        >
          <MapPin size={13} style={{ flexShrink: 0 }} />
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{locationLabel}</span>
        </button>

        <div style={{ display: 'flex', gap: 6, marginTop: 'auto' }}>
          <button
            type="button"
            className="touch-btn btn-soft"
            style={{ flex: 1, minHeight: 44, padding: '6px 10px', fontSize: '0.84rem' }}
            onClick={onTryOn}
          >
            Dene
          </button>
          <button
            type="button"
            className="btn-icon btn-secondary"
            onClick={onQuickMove}
            aria-label="Konumunu taşı"
            title="Dolaba taşı"
          >
            <MoveRight size={16} />
          </button>
        </div>
      </div>
    </article>
  );
};

export const WardrobeView: React.FC<Props> = ({
  garments,
  outfitCount,
  closets,
  zones,
  columns,
  sortOrder,
  onChangeColumns,
  onChangeSortOrder,
  onOpenAdd,
  onOpenClosets,
  onOpenCabin,
  onSelectGarment,
  onTryOn,
  onToggleFavorite,
  onOpenLocation,
  onQuickMoveGarment,
}) => {
  const [query, setQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<WardrobeCategory | 'Tümü'>('Tümü');
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [onlyWearable, setOnlyWearable] = useState(false);
  const [filterColor, setFilterColor] = useState<ColorName | 'Tümü'>('Tümü');
  const [filterSeason, setFilterSeason] = useState<SeasonName>('Tümü');
  const [filterClosetId, setFilterClosetId] = useState<string>('ALL'); // ALL | UNASSIGNED | closetId
  const [filterZoneId, setFilterZoneId] = useState<string>('ALL');
  const [showFilters, setShowFilters] = useState(false);
  const [showGuide, setShowGuide] = useState(false);

  const closetMap = useMemo(() => new Map(closets.map((c) => [c.id, c])), [closets]);
  const zoneMap = useMemo(() => new Map(zones.map((z) => [z.id, z])), [zones]);

  const filtered = useMemo(() => {
    const list = garments.filter((g) => {
      if (selectedCategory !== 'Tümü' && g.category !== selectedCategory) return false;
      if (onlyFavorites && !g.favorite) return false;
      if (onlyWearable && g.status !== 'wearable') return false;
      if (filterColor !== 'Tümü' && g.color !== filterColor) return false;
      if (filterSeason !== 'Tümü' && g.season !== 'Tümü' && g.season !== filterSeason) return false;
      if (filterClosetId === 'UNASSIGNED' && g.closetId !== null) return false;
      if (filterClosetId !== 'ALL' && filterClosetId !== 'UNASSIGNED' && g.closetId !== filterClosetId) return false;
      if (filterZoneId !== 'ALL' && g.zoneId !== filterZoneId) return false;
      if (!matchesTurkishQuery(query, g, closetMap, zoneMap)) return false;
      return true;
    });

    list.sort((a, b) => {
      if (sortOrder === 'newest') return b.createdAt - a.createdAt;
      if (sortOrder === 'oldest') return a.createdAt - b.createdAt;
      return compareTurkishAlpha(a.name, b.name);
    });
    return list;
  }, [
    garments,
    selectedCategory,
    onlyFavorites,
    onlyWearable,
    filterColor,
    filterSeason,
    filterClosetId,
    filterZoneId,
    query,
    sortOrder,
    closetMap,
    zoneMap,
  ]);

  const hasActiveFilters =
    query.trim() !== '' ||
    selectedCategory !== 'Tümü' ||
    onlyFavorites ||
    onlyWearable ||
    filterColor !== 'Tümü' ||
    filterSeason !== 'Tümü' ||
    filterClosetId !== 'ALL' ||
    filterZoneId !== 'ALL';

  function resetFilters() {
    setQuery('');
    setSelectedCategory('Tümü');
    setOnlyFavorites(false);
    setOnlyWearable(false);
    setFilterColor('Tümü');
    setFilterSeason('Tümü');
    setFilterClosetId('ALL');
    setFilterZoneId('ALL');
  }

  // İlk açılış ekranı (dolap boşken)
  if (garments.length === 0) {
    return (
      <section style={{ display: 'grid', gap: 16, maxWidth: 820, margin: '0 auto' }}>
        <div
          className="card"
          style={{
            position: 'relative',
            overflow: 'hidden',
            minHeight: 360,
            display: 'flex',
            alignItems: 'flex-end',
          }}
        >
          <img
            src="/assets/brand/rack-hero.webp"
            alt="Özenle düzenlenmiş giysi askılığı"
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              objectFit: 'cover',
            }}
          />
          <div
            style={{
              position: 'relative',
              zIndex: 1,
              width: '100%',
              padding: 24,
              background: 'linear-gradient(180deg, rgba(41,31,33,0.05) 0%, rgba(41,31,33,0.82) 100%)',
              color: '#FFF7E9',
            }}
          >
            <h1 style={{ fontSize: '1.85rem', marginBottom: 8 }}>İlk parçanı ekle</h1>
            <p style={{ margin: '0 0 16px', fontSize: '0.94rem', opacity: 0.94 }}>
              Fotoğrafların cihazından dışarı çıkmaz; tüm ayıklama ve denemeler internet olmadan çalışır.
            </p>
            <button type="button" className="touch-btn btn-primary" onClick={onOpenAdd}>
              <Plus size={18} /> Fotoğraf ekle
            </button>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <button type="button" className="card touch-btn" style={{ padding: 16, justifyContent: 'flex-start' }} onClick={onOpenClosets}>
            <FolderOpen size={20} color="#65192F" />
            <span>Dolaplarım</span>
          </button>
          <button type="button" className="card touch-btn" style={{ padding: 16, justifyContent: 'flex-start' }} onClick={onOpenCabin}>
            <Sparkles size={20} color="#65192F" />
            <span>Sanal kabin</span>
          </button>
        </div>

        <div className="card" style={{ padding: 16 }}>
          <button
            type="button"
            onClick={() => setShowGuide((s) => !s)}
            style={{ fontWeight: 700, color: 'var(--primary)', fontSize: '0.92rem' }}
          >
            {showGuide ? 'Kullanım rehberini gizle' : 'Kullanım rehberi ve gizlilik bilgisi'}
          </button>
          {showGuide && (
            <ul style={{ margin: '10px 0 0', paddingLeft: 18, fontSize: '0.88rem', display: 'grid', gap: 6 }}>
              <li>1. Fotoğraf ekleyin: Tek ürün, üzerinizdeki kombin veya toplu 20 fotoğrafa kadar cihazda ayrıştırılır.</li>
              <li>2. Sanal kabinde deneyin: Kıyafetler model veya kendi fotoğrafınıza otomatik oranlanır.</li>
              <li>3. Dolap haritası: Parçaların hangi raf veya çekmecede olduğunu fotoğraf üzerinde işaretleyin.</li>
              <li>4. Tam gizlilik: Üyelik, sunucu veya takip yoktur. Yedeklerinizi ZIP olarak saklayabilirsiniz.</li>
            </ul>
          )}
        </div>
      </section>
    );
  }

  return (
    <section style={{ display: 'grid', gap: 12 }}>
      {/* Üst istatistik ve hızlı eylemler */}
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
        <div>
          <h1 style={{ fontSize: '1.55rem' }}>Dolap</h1>
          <div style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>
            {garments.length} parça · {outfitCount} kombin
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <button type="button" className="touch-btn btn-secondary" onClick={onOpenClosets}>
            <FolderOpen size={17} /> Dolaplarım
          </button>
          <button
            type="button"
            className="btn-icon btn-secondary"
            onClick={() => onChangeColumns(columns === 2 ? 3 : 2)}
            aria-label={columns === 2 ? 'Üç sütuna geç' : 'İki sütuna geç'}
          >
            {columns === 2 ? <Grid3x3 size={18} /> : <Grid2x2 size={18} />}
          </button>
        </div>
      </div>

      {/* Arama + Sıralama + Filtre */}
      <div style={{ display: 'flex', gap: 8 }}>
        <div style={{ position: 'relative', flex: 1 }}>
          <Search
            size={18}
            color="#6A5D60"
            style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }}
          />
          <input
            type="search"
            className="input-field"
            style={{ paddingLeft: 38 }}
            placeholder="Ara: ipek gömlek, çekmece, lacivert..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Gardıropta ara"
          />
        </div>
        <button
          type="button"
          className={`touch-btn ${showFilters ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => setShowFilters((s) => !s)}
          aria-label="Filtreler"
        >
          <SlidersHorizontal size={18} /> Filtre
        </button>
      </div>

      {/* Kategori sekmeleri + Favoriler */}
      <div className="chip-row">
        <button
          type="button"
          className={`chip ${selectedCategory === 'Tümü' ? 'active' : ''}`}
          onClick={() => setSelectedCategory('Tümü')}
        >
          Tümü
        </button>
        <button
          type="button"
          className={`chip ${onlyFavorites ? 'active' : ''}`}
          onClick={() => setOnlyFavorites((f) => !f)}
        >
          <Heart size={14} fill={onlyFavorites ? '#65192F' : 'none'} /> Favoriler
        </button>
        {CATEGORIES.map((c) => (
          <button
            key={c}
            type="button"
            className={`chip ${selectedCategory === c ? 'active' : ''}`}
            onClick={() => setSelectedCategory(c)}
          >
            {c}
          </button>
        ))}
      </div>

      {/* Gelişmiş filtreler */}
      {showFilters && (
        <div className="card" style={{ padding: 12, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
          <label style={{ display: 'grid', gap: 4, fontSize: '0.8rem', fontWeight: 700 }}>
            Renk
            <select className="input-field" value={filterColor} onChange={(e) => setFilterColor(e.target.value as ColorName | 'Tümü')}>
              <option value="Tümü">Tümü</option>
              {COLORS.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </label>
          <label style={{ display: 'grid', gap: 4, fontSize: '0.8rem', fontWeight: 700 }}>
            Mevsim
            <select className="input-field" value={filterSeason} onChange={(e) => setFilterSeason(e.target.value as SeasonName)}>
              {SEASONS.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </label>
          <label style={{ display: 'grid', gap: 4, fontSize: '0.8rem', fontWeight: 700 }}>
            Dolap
            <select
              className="input-field"
              value={filterClosetId}
              onChange={(e) => {
                setFilterClosetId(e.target.value);
                setFilterZoneId('ALL');
              }}
            >
              <option value="ALL">Tüm dolaplar</option>
              <option value="UNASSIGNED">Konumsuz</option>
              {closets.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </label>
          {filterClosetId !== 'ALL' && filterClosetId !== 'UNASSIGNED' && (
            <label style={{ display: 'grid', gap: 4, fontSize: '0.8rem', fontWeight: 700 }}>
              Bölüm
              <select className="input-field" value={filterZoneId} onChange={(e) => setFilterZoneId(e.target.value)}>
                <option value="ALL">Tüm bölümler</option>
                {zones.filter((z) => z.closetId === filterClosetId).map((z) => (
                  <option key={z.id} value={z.id}>{z.name}</option>
                ))}
              </select>
            </label>
          )}
          <label style={{ display: 'grid', gap: 4, fontSize: '0.8rem', fontWeight: 700 }}>
            Sıralama
            <select className="input-field" value={sortOrder} onChange={(e) => onChangeSortOrder(e.target.value as SortOrder)}>
              <option value="newest">En yeni</option>
              <option value="oldest">En eski</option>
              <option value="alpha-tr">A’dan Z’ye (Türkçe)</option>
            </select>
          </label>
          <div style={{ display: 'flex', alignItems: 'end' }}>
            <button
              type="button"
              className={`touch-btn ${onlyWearable ? 'btn-soft' : 'btn-secondary'}`}
              style={{ width: '100%' }}
              onClick={() => setOnlyWearable((w) => !w)}
            >
              {onlyWearable ? 'Sadece giyilebilir ✓' : 'Sadece giyilebilir'}
            </button>
          </div>
        </div>
      )}

      {/* Sonuç sayısı ve etkin filtre sıfırlama */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.84rem', color: 'var(--text-muted)' }}>
        <span>{filtered.length} sonuç gösteriliyor</span>
        {hasActiveFilters && (
          <button
            type="button"
            onClick={resetFilters}
            style={{ color: 'var(--primary)', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 4, minHeight: 36 }}
          >
            <X size={14} /> Filtreleri sıfırla
          </button>
        )}
      </div>

      {/* Ürün listesi veya boş sonuç */}
      {filtered.length === 0 ? (
        <div className="card" style={{ padding: 28, textAlign: 'center' }}>
          <p style={{ margin: '0 0 12px' }}>Arama ve filtrelerinize uyan parça bulunamadı.</p>
          <button type="button" className="touch-btn btn-secondary" onClick={resetFilters}>
            Filtreleri sıfırla
          </button>
        </div>
      ) : (
        <div className={columns === 3 ? 'garment-grid-3' : 'garment-grid-2'}>
          {filtered.map((g) => (
            <GarmentCard
              key={g.id}
              garment={g}
              locationLabel={formatLocationPath(g.closetId, g.zoneId, closetMap, zoneMap)}
              onOpenDetail={() => onSelectGarment(g)}
              onTryOn={() => onTryOn(g)}
              onToggleFav={() => onToggleFavorite(g)}
              onOpenLocation={() => {
                if (g.closetId) onOpenLocation(g.closetId, g.zoneId);
                else onQuickMoveGarment(g);
              }}
              onQuickMove={() => onQuickMoveGarment(g)}
            />
          ))}
        </div>
      )}
    </section>
  );
};
