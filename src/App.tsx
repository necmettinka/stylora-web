import React, { useCallback, useEffect, useState } from 'react';
import {
  Shirt,
  Sparkles,
  Plus,
  Wand2,
  Layers,
  FolderOpen,
  Settings,
} from 'lucide-react';
import { db, ensureInitialData, requestPersistentStorage } from './db/database';
import { DEFAULT_MANNEQUIN_PROFILE } from './domain/constants';
import type {
  AppPreferences,
  CabinMode,
  Closet,
  ClosetZone,
  Garment,
  ModelProfile,
  NavTab,
  Outfit,
  OutfitLayer,
  SortOrder,
  StyleName,
} from './domain/types';
import { applyLayerWithCategoryRules, computeAutoFitLayer, computeFlatBoardLayer } from './fit/autoFit';
import { WardrobeView } from './components/WardrobeView';
import { CabinView } from './components/CabinView';
import { StylistView } from './components/StylistView';
import { OutfitsView } from './components/OutfitsView';
import { ClosetsView } from './components/ClosetsView';
import { SettingsView } from './components/SettingsView';
import { AddGarmentModal } from './components/AddGarmentModal';
import { GarmentDetailModal } from './components/GarmentDetailModal';
import { MoveGarmentsModal } from './components/MoveGarmentsModal';

export const App: React.FC = () => {
  const [ready, setReady] = useState(false);
  const [tab, setTab] = useState<NavTab>('wardrobe');
  const [prefs, setPrefs] = useState<AppPreferences | null>(null);

  const [garments, setGarments] = useState<Garment[]>([]);
  const [closets, setClosets] = useState<Closet[]>([]);
  const [zones, setZones] = useState<ClosetZone[]>([]);
  const [outfits, setOutfits] = useState<Outfit[]>([]);
  const [mannequin, setMannequin] = useState<ModelProfile>(DEFAULT_MANNEQUIN_PROFILE);
  const [userModel, setUserModel] = useState<ModelProfile | null>(null);

  // Kabin durumu (Kabin & Pano ayrı saklanır)
  const [cabinMode, setCabinMode] = useState<CabinMode>('cabin');
  const [cabinLayers, setCabinLayers] = useState<OutfitLayer[]>([]);
  const [boardLayers, setBoardLayers] = useState<OutfitLayer[]>([]);
  const [editingOutfit, setEditingOutfit] = useState<Outfit | null>(null);

  // Modallar ve vurgular
  const [showAddModal, setShowAddModal] = useState(false);
  const [detailGarment, setDetailGarment] = useState<Garment | null>(null);
  const [quickMoveGarment, setQuickMoveGarment] = useState<Garment | null>(null);
  const [highlightLoc, setHighlightLoc] = useState<{ closetId: string | null; zoneId: string | null }>({
    closetId: null,
    zoneId: null,
  });

  const reloadAll = useCallback(async () => {
    const [p, gs, cs, zs, os, mq, um] = await Promise.all([
      ensureInitialData(),
      db.garments.toArray(),
      db.closets.toArray(),
      db.closetZones.toArray(),
      db.outfits.toArray(),
      db.models.get('mannequin'),
      db.models.get('user'),
    ]);
    setPrefs(p);
    setGarments(gs);
    setClosets(cs);
    setZones(zs);
    setOutfits(os);
    if (mq) setMannequin(mq);
    setUserModel(um ?? null);
    setReady(true);
  }, []);

  useEffect(() => {
    void reloadAll();
    void requestPersistentStorage();
  }, [reloadAll]);

  // Escape tuşu önce açık modalı kapatır
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (quickMoveGarment) setQuickMoveGarment(null);
        else if (detailGarment) setDetailGarment(null);
        else if (showAddModal) setShowAddModal(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [quickMoveGarment, detailGarment, showAddModal]);

  const activeModelId = prefs?.activeModel ?? 'mannequin';
  const activeModel = activeModelId === 'user' && userModel ? userModel : mannequin;

  function handleTryGarment(g: Garment) {
    const gMap = new Map(garments.map((x) => [x.id, x]));
    gMap.set(g.id, g);
    setCabinLayers((prev) => applyLayerWithCategoryRules(prev, g, gMap, activeModel, 'cabin'));
    setBoardLayers((prev) => applyLayerWithCategoryRules(prev, g, gMap, activeModel, 'board'));
    setDetailGarment(null);
    setTab('cabin');
  }

  function handleTrySuggestion(items: Garment[], _style: StyleName) {
    const nextCabin = items.map((g, i) => computeAutoFitLayer(g, activeModel, [], (i + 1) * 10));
    const nextBoard = items.map((g, i) => computeFlatBoardLayer(g, i));
    setEditingOutfit(null);
    setCabinLayers(nextCabin);
    setBoardLayers(nextBoard);
    setTab('cabin');
  }

  function handleOpenLocation(closetId: string, zoneId: string | null) {
    setHighlightLoc({ closetId, zoneId });
    setDetailGarment(null);
    setTab('closets');
  }

  if (!ready || !prefs) {
    return (
      <div style={{ minHeight: '100dvh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 14, background: 'var(--bg)' }}>
        <img src="/icons/logo.svg" alt="STYLORA" style={{ width: 64, height: 64, borderRadius: 16 }} />
        <div className="brand-name" style={{ fontSize: '1.5rem' }}>STYLORA</div>
      </div>
    );
  }

  return (
    <div className="app-shell">
      {/* Masaüstü Sol Gezinme */}
      <aside className="desktop-sidebar" aria-label="Ana gezinme">
        <div className="brand-lockup" style={{ padding: '4px 8px 14px' }}>
          <img src="/icons/logo.svg" alt="STYLORA" />
          <span className="brand-name">STYLORA</span>
        </div>

        <button type="button" className="touch-btn btn-primary" style={{ marginBottom: 8 }} onClick={() => setShowAddModal(true)}>
          <Plus size={18} /> Kıyafet ekle
        </button>

        <button type="button" className={`sidebar-nav-btn ${tab === 'wardrobe' ? 'active' : ''}`} onClick={() => setTab('wardrobe')}>
          <Shirt size={19} /> Dolap
        </button>
        <button type="button" className={`sidebar-nav-btn ${tab === 'cabin' ? 'active' : ''}`} onClick={() => setTab('cabin')}>
          <Sparkles size={19} /> Kabin
        </button>
        <button type="button" className={`sidebar-nav-btn ${tab === 'stylist' ? 'active' : ''}`} onClick={() => setTab('stylist')}>
          <Wand2 size={19} /> Stilist
        </button>
        <button type="button" className={`sidebar-nav-btn ${tab === 'outfits' ? 'active' : ''}`} onClick={() => setTab('outfits')}>
          <Layers size={19} /> Kombinler
        </button>
        <button type="button" className={`sidebar-nav-btn ${tab === 'closets' ? 'active' : ''}`} onClick={() => setTab('closets')}>
          <FolderOpen size={19} /> Dolaplarım
        </button>
        <button
          type="button"
          className={`sidebar-nav-btn ${tab === 'settings' ? 'active' : ''}`}
          style={{ marginTop: 'auto' }}
          onClick={() => setTab('settings')}
        >
          <Settings size={19} /> Çevrimdışı ve Yedek
        </button>
      </aside>

      {/* Mobil Üst Başlık */}
      <header className="mobile-header">
        <div className="brand-lockup">
          <img src="/icons/logo.svg" alt="STYLORA" />
          <span className="brand-name">STYLORA</span>
        </div>
        <div style={{ display: 'flex', gap: 4 }}>
          <button
            type="button"
            className="btn-icon btn-secondary"
            onClick={() => setTab('closets')}
            aria-label="Dolaplarım"
          >
            <FolderOpen size={18} />
          </button>
          <button
            type="button"
            className="btn-icon btn-secondary"
            onClick={() => setTab('settings')}
            aria-label="Çevrimdışı ve yedekleme"
          >
            <Settings size={18} />
          </button>
        </div>
      </header>

      {/* Ana İçerik */}
      <main className="main-content">
        {tab === 'wardrobe' && (
          <WardrobeView
            garments={garments}
            outfitCount={outfits.length}
            closets={closets}
            zones={zones}
            columns={prefs.columns}
            sortOrder={prefs.sortOrder}
            onChangeColumns={async (cols) => {
              await db.preferences.update('prefs', { columns: cols });
              setPrefs({ ...prefs, columns: cols });
            }}
            onChangeSortOrder={async (order: SortOrder) => {
              await db.preferences.update('prefs', { sortOrder: order });
              setPrefs({ ...prefs, sortOrder: order });
            }}
            onOpenAdd={() => setShowAddModal(true)}
            onOpenClosets={() => setTab('closets')}
            onOpenCabin={() => setTab('cabin')}
            onSelectGarment={(g) => setDetailGarment(g)}
            onTryOn={handleTryGarment}
            onToggleFavorite={async (g) => {
              await db.garments.update(g.id, { favorite: !g.favorite, updatedAt: Date.now() });
              void reloadAll();
            }}
            onOpenLocation={handleOpenLocation}
            onQuickMoveGarment={(g) => setQuickMoveGarment(g)}
          />
        )}

        {tab === 'cabin' && (
          <CabinView
            garments={garments}
            activeModelId={activeModelId}
            userModel={userModel}
            mannequinModel={mannequin}
            mode={cabinMode}
            cabinLayers={cabinLayers}
            boardLayers={boardLayers}
            editingOutfit={editingOutfit}
            onChangeMode={setCabinMode}
            onChangeActiveModel={async (id) => {
              await db.preferences.update('prefs', { activeModel: id });
              setPrefs({ ...prefs, activeModel: id });
            }}
            onUserModelSaved={() => void reloadAll()}
            onUpdateCabinLayers={setCabinLayers}
            onUpdateBoardLayers={setBoardLayers}
            onOpenGarmentDetail={(g) => setDetailGarment(g)}
            onOutfitSaved={(saved) => {
              setEditingOutfit(saved);
              void reloadAll();
            }}
          />
        )}

        {tab === 'stylist' && (
          <StylistView garments={garments} onTrySuggestion={handleTrySuggestion} />
        )}

        {tab === 'outfits' && (
          <OutfitsView
            outfits={outfits}
            garments={garments}
            closets={closets}
            zones={zones}
            onOpenCabinNew={() => {
              setEditingOutfit(null);
              setCabinLayers([]);
              setBoardLayers([]);
              setTab('cabin');
            }}
            onEditOutfit={(o) => {
              setEditingOutfit(o);
              setCabinMode(o.mode);
              setCabinLayers(o.layers);
              setBoardLayers(o.boardLayers ?? o.layers);
              setTab('cabin');
            }}
            onOpenLocation={handleOpenLocation}
            onChanged={() => void reloadAll()}
          />
        )}

        {tab === 'closets' && (
          <ClosetsView
            closets={closets}
            zones={zones}
            garments={garments}
            highlightedClosetId={highlightLoc.closetId}
            highlightedZoneId={highlightLoc.zoneId}
            onChanged={() => {
              setHighlightLoc({ closetId: null, zoneId: null });
              void reloadAll();
            }}
            onSelectGarment={(g) => setDetailGarment(g)}
          />
        )}

        {tab === 'settings' && <SettingsView onRestored={() => void reloadAll()} />}
      </main>

      {/* Mobil Alt Sabit Menü: Dolap · Kabin · + · Stilist · Kombinler */}
      <nav className="mobile-bottom-nav" aria-label="Alt menü">
        <button
          type="button"
          className={`nav-item ${tab === 'wardrobe' ? 'active' : ''}`}
          onClick={() => setTab('wardrobe')}
        >
          <Shirt size={20} />
          <span>Dolap</span>
        </button>
        <button
          type="button"
          className={`nav-item ${tab === 'cabin' ? 'active' : ''}`}
          onClick={() => setTab('cabin')}
        >
          <Sparkles size={20} />
          <span>Kabin</span>
        </button>
        <button
          type="button"
          className="nav-add-btn"
          aria-label="Kıyafet ekle"
          onClick={() => setShowAddModal(true)}
        >
          <Plus size={26} />
        </button>
        <button
          type="button"
          className={`nav-item ${tab === 'stylist' ? 'active' : ''}`}
          onClick={() => setTab('stylist')}
        >
          <Wand2 size={20} />
          <span>Stilist</span>
        </button>
        <button
          type="button"
          className={`nav-item ${tab === 'outfits' ? 'active' : ''}`}
          onClick={() => setTab('outfits')}
        >
          <Layers size={20} />
          <span>Kombinler</span>
        </button>
      </nav>

      {showAddModal && (
        <AddGarmentModal
          onClose={() => setShowAddModal(false)}
          onAdded={() => {
            void reloadAll();
          }}
        />
      )}

      {detailGarment && (
        <GarmentDetailModal
          garment={detailGarment}
          closets={closets}
          zones={zones}
          outfits={outfits}
          onClose={() => setDetailGarment(null)}
          onUpdated={(updated) => {
            setDetailGarment(updated);
            void reloadAll();
          }}
          onTryOn={handleTryGarment}
          onOpenLocation={handleOpenLocation}
          onDeleted={() => void reloadAll()}
        />
      )}

      {quickMoveGarment && (
        <MoveGarmentsModal
          garments={garments}
          closets={closets}
          zones={zones}
          initialSelectedIds={[quickMoveGarment.id]}
          initialTargetClosetId={quickMoveGarment.closetId}
          initialTargetZoneId={quickMoveGarment.zoneId}
          onClose={() => setQuickMoveGarment(null)}
          onMoved={() => void reloadAll()}
        />
      )}
    </div>
  );
};
