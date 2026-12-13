import React, { useMemo, useState } from 'react';
import { Sparkles, CheckCircle2 } from 'lucide-react';
import { SEASONS, STYLES } from '../domain/constants';
import type { Garment, SeasonName, StyleName } from '../domain/types';
import { generateOutfitSuggestions, type OutfitSuggestion } from '../stylist/scoring';
import { useBlobUrl } from '../hooks/useBlobUrl';

interface Props {
  garments: Garment[];
  onTrySuggestion: (items: Garment[], style: StyleName) => void;
}

const SuggestionThumb: React.FC<{ garment: Garment }> = ({ garment }) => {
  const url = useBlobUrl(garment.thumbBlobId);
  return (
    <div
      className="checkerboard"
      style={{
        width: 64,
        height: 74,
        borderRadius: 10,
        border: '1px solid var(--border)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 4,
        flexShrink: 0,
      }}
    >
      {url && <img src={url} alt={garment.name} style={{ maxHeight: '100%', maxWidth: '100%', objectFit: 'contain' }} />}
    </div>
  );
};

export const StylistView: React.FC<Props> = ({ garments, onTrySuggestion }) => {
  const [style, setStyle] = useState<StyleName>('Günlük');
  const [season, setSeason] = useState<SeasonName>('Tümü');
  const [includeAccessories, setIncludeAccessories] = useState(true);
  const [pinnedId, setPinnedId] = useState<string>('');
  const [submitted, setSubmitted] = useState(false);

  const result = useMemo(() => {
    if (!submitted) return null;
    return generateOutfitSuggestions(garments, {
      style,
      season,
      includeAccessories,
      pinnedGarmentId: pinnedId || null,
    });
  }, [submitted, garments, style, season, includeAccessories, pinnedId]);

  return (
    <section style={{ display: 'grid', gap: 14, maxWidth: 960, margin: '0 auto' }}>
      {/* Stilist Kapağı: Özgün yerel aksesuar fotoğrafı */}
      <div className="card" style={{ position: 'relative', overflow: 'hidden', minHeight: 170, display: 'flex', alignItems: 'flex-end' }}>
        <img
          src="/assets/brand/stylist-cover.webp"
          onError={(e) => {
            const img = e.currentTarget;
            if (img.dataset.retried) return;
            img.dataset.retried = "1";
            caches?.match("/assets/brand/stylist-cover.webp", { ignoreVary: true }).then((hit) => hit?.blob()).then((b) => {
              if (b) img.src = URL.createObjectURL(b);
            }).catch(() => {});
          }}
          alt="Stilist aksesuar seçkisi"
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }}
        />
        <div
          style={{
            position: 'relative',
            zIndex: 1,
            width: '100%',
            padding: 18,
            background: 'linear-gradient(180deg, rgba(41,31,33,0.12) 0%, rgba(41,31,33,0.78) 100%)',
            color: '#FFF7E9',
          }}
        >
          <h1 style={{ fontSize: '1.6rem' }}>Bugün ne giysem?</h1>
          <p style={{ margin: '4px 0 0', fontSize: '0.88rem', opacity: 0.92 }}>
            Öneriler yalnızca kendi dolabınızdaki giyilebilir parçalardan cihaz içinde hesaplanır.
          </p>
        </div>
      </div>

      {/* Form */}
      <div className="card" style={{ padding: 14, display: 'grid', gap: 12 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
          <label style={{ display: 'grid', gap: 4, fontSize: '0.84rem', fontWeight: 700 }}>
            Tarz
            <select className="input-field" value={style} onChange={(e) => setStyle(e.target.value as StyleName)}>
              {STYLES.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </label>

          <label style={{ display: 'grid', gap: 4, fontSize: '0.84rem', fontWeight: 700 }}>
            Mevsim
            <select className="input-field" value={season} onChange={(e) => setSeason(e.target.value as SeasonName)}>
              {SEASONS.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </label>

          <label style={{ display: 'grid', gap: 4, fontSize: '0.84rem', fontWeight: 700 }}>
            Mutlaka olsun
            <select className="input-field" value={pinnedId} onChange={(e) => setPinnedId(e.target.value)}>
              <option value="">Fark etmez</option>
              {garments.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name} {g.status === 'laundry' ? '(Çamaşırda)' : ''}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
          <button
            type="button"
            className={`chip ${includeAccessories ? 'active' : ''}`}
            onClick={() => setIncludeAccessories((a) => !a)}
          >
            <CheckCircle2 size={16} /> Aksesuarları dahil et
          </button>

          <button type="button" className="touch-btn btn-primary" onClick={() => setSubmitted(true)}>
            <Sparkles size={18} /> Kombin öner
          </button>
        </div>
      </div>

      {/* Sonuçlar */}
      {result && (
        <div style={{ display: 'grid', gap: 12 }}>
          {result.message && (
            <div className="card" style={{ padding: 14, background: '#FFF4E0', borderColor: '#F2C790' }}>
              <strong>{result.message}</strong>
              {result.missingHints.length > 0 && (
                <ul style={{ margin: '6px 0 0', paddingLeft: 18, fontSize: '0.86rem' }}>
                  {result.missingHints.map((h, i) => (
                    <li key={i}>{h}</li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {result.suggestions.length > 0 && (
            <>
              <div style={{ fontSize: '0.88rem', color: 'var(--text-muted)', fontWeight: 700 }}>
                {result.suggestions.length} kombin önerisi bulundu
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', gap: 12 }}>
                {result.suggestions.map((sug: OutfitSuggestion, idx: number) => (
                  <article key={sug.id} className="card" style={{ padding: 14, display: 'grid', gap: 10 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <strong style={{ fontSize: '1rem' }}>Öneri #{idx + 1}</strong>
                      <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--primary)', background: 'var(--primary-soft)', padding: '3px 9px', borderRadius: 999 }}>
                        Uyum {sug.score.toFixed(1)}
                      </span>
                    </div>

                    <div style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 2 }}>
                      {sug.items.map((item) => (
                        <SuggestionThumb key={item.id} garment={item} />
                      ))}
                    </div>

                    <div style={{ fontSize: '0.84rem', fontWeight: 700 }}>
                      {sug.items.map((i) => i.name).join(' + ')}
                    </div>
                    <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-muted)' }}>{sug.reason}</p>

                    <button
                      type="button"
                      className="touch-btn btn-primary"
                      onClick={() => onTrySuggestion(sug.items, style)}
                    >
                      Kabinde dene
                    </button>
                  </article>
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
};
