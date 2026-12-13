import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  User,
  Maximize2,
  Download,
  Share2,
  Save,
  Copy,
  RotateCw,
  RotateCcw,
  ArrowUp,
  ArrowDown,
  Trash2,
  Wand2,
  RefreshCw,
  ExternalLink,
  X,
  Plus,
  Minus,
} from 'lucide-react';
import { db, getMediaBlob, saveMediaBlob } from '../db/database';
import { CATEGORIES, DEFAULT_MANNEQUIN_PROFILE, STYLES } from '../domain/constants';
import type {
  CabinMode,
  Garment,
  ModelProfile,
  Outfit,
  OutfitLayer,
  StyleName,
  WardrobeCategory,
} from '../domain/types';
import { applyLayerWithCategoryRules, computeAutoFitLayer, computeFlatBoardLayer } from '../fit/autoFit';
import { renderOutfitToCanvas, type RenderedSceneAssets } from '../fit/meshDeform';
import { UserModelModal } from './UserModelModal';

interface Props {
  garments: Garment[];
  activeModelId: 'mannequin' | 'user';
  userModel: ModelProfile | null;
  mannequinModel: ModelProfile;
  mode: CabinMode;
  cabinLayers: OutfitLayer[];
  boardLayers: OutfitLayer[];
  editingOutfit: Outfit | null;
  onChangeMode: (m: CabinMode) => void;
  onChangeActiveModel: (id: 'mannequin' | 'user') => void;
  onUserModelSaved: (m: ModelProfile | null) => void;
  onUpdateCabinLayers: (layers: OutfitLayer[]) => void;
  onUpdateBoardLayers: (layers: OutfitLayer[]) => void;
  onOpenGarmentDetail: (g: Garment) => void;
  onOutfitSaved: (o: Outfit) => void;
}

const STAGE_W = 540;
const STAGE_H = 810;

export const CabinView: React.FC<Props> = ({
  garments,
  activeModelId,
  userModel,
  mannequinModel,
  mode,
  cabinLayers,
  boardLayers,
  editingOutfit,
  onChangeMode,
  onChangeActiveModel,
  onUserModelSaved,
  onUpdateCabinLayers,
  onUpdateBoardLayers,
  onOpenGarmentDetail,
  onOutfitSaved,
}) => {
  const [filterCat, setFilterCat] = useState<WardrobeCategory | 'Tümü'>('Tümü');
  const [selectedGarmentId, setSelectedGarmentId] = useState<string | null>(null);
  const [showUserModelModal, setShowUserModelModal] = useState(false);
  const [zoomModal, setZoomModal] = useState(false);

  const [outfitName, setOutfitName] = useState(editingOutfit?.name ?? '');
  const [outfitStyle, setOutfitStyle] = useState<StyleName>(editingOutfit?.style ?? 'Günlük');
  const [saveMessage, setSaveMessage] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const zoomCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const assetsRef = useRef<RenderedSceneAssets>({ modelImg: null, garmentImgs: new Map() });
  const [assetsVersion, setAssetsVersion] = useState(0);

  // Sürükleme & iki parmak pinch durumu
  const dragStateRef = useRef<{
    garmentId: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStartRef = useRef<{ dist: number; origScale: number; garmentId: string } | null>(null);

  useEffect(() => {
    if (editingOutfit) {
      setOutfitName(editingOutfit.name);
      setOutfitStyle(editingOutfit.style);
    }
  }, [editingOutfit?.id]);

  const activeModel: ModelProfile =
    activeModelId === 'user' && userModel ? userModel : mannequinModel ?? DEFAULT_MANNEQUIN_PROFILE;

  const layers = mode === 'cabin' ? cabinLayers : boardLayers;
  const setLayers = mode === 'cabin' ? onUpdateCabinLayers : onUpdateBoardLayers;

  const garmentMap = useMemo(() => new Map(garments.map((g) => [g.id, g])), [garments]);

  const selectedLayer = useMemo(
    () => layers.find((l) => l.garmentId === selectedGarmentId) ?? layers[layers.length - 1] ?? null,
    [layers, selectedGarmentId]
  );

  // Görselleri belleğe yükle ve değişince sahneyi çiz
  useEffect(() => {
    let active = true;
    (async () => {
      // Model görseli
      let mImg: HTMLImageElement | null = null;
      if (activeModel.id === 'user' && (activeModel.useCutout ? activeModel.cutoutBlobId : activeModel.sourceBlobId)) {
        const b = await getMediaBlob(activeModel.useCutout ? activeModel.cutoutBlobId : activeModel.sourceBlobId);
        if (b && active) {
          mImg = await loadImgFromUrl(URL.createObjectURL(b), true);
        }
      } else {
        mImg = await loadBrandImg('/assets/brand/mannequin.png');
      }

      const gImgs = new Map<string, HTMLImageElement>();
      for (const l of layers) {
        const g = garmentMap.get(l.garmentId);
        if (!g) continue;
        const b = await getMediaBlob(g.isOriginalOnly ? g.sourceBlobId : g.cutoutBlobId || g.sourceBlobId);
        if (b && active) {
          const im = await loadImgFromUrl(URL.createObjectURL(b), true);
          if (im) gImgs.set(g.id, im);
        }
      }

      if (!active) return;
      assetsRef.current = { modelImg: mImg, garmentImgs: gImgs };
      setAssetsVersion((v) => v + 1);
    })();
    return () => {
      active = false;
    };
  }, [activeModel.id, activeModel.useCutout, activeModel.cutoutBlobId, activeModel.sourceBlobId, layers, garmentMap]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d')!;
    renderOutfitToCanvas(ctx, STAGE_W, STAGE_H, mode, activeModel, layers, garmentMap, assetsRef.current, {
      selectedGarmentId: selectedLayer?.garmentId ?? null,
      forExport: false,
    });
    if (zoomModal && zoomCanvasRef.current) {
      const zCtx = zoomCanvasRef.current.getContext('2d')!;
      renderOutfitToCanvas(zCtx, STAGE_W, STAGE_H, mode, activeModel, layers, garmentMap, assetsRef.current, {
        forExport: true,
        backgroundColor: '#FFFCFA',
      });
    }
  }, [assetsVersion, mode, activeModel, layers, garmentMap, selectedLayer?.garmentId, zoomModal]);

  function handleSelectGarmentToStage(g: Garment) {
    const next = applyLayerWithCategoryRules(layers, g, garmentMap, activeModel, mode);
    setLayers(next);
    setSelectedGarmentId(g.id);
  }

  function updateSelectedLayer(patch: Partial<OutfitLayer>) {
    if (!selectedLayer) return;
    setLayers(
      layers.map((l) =>
        l.garmentId === selectedLayer.garmentId ? { ...l, ...patch, manualAdjusted: true } : l
      )
    );
  }

  function handleAutoFitSingle() {
    if (!selectedLayer) return;
    const g = garmentMap.get(selectedLayer.garmentId);
    if (!g) return;
    const fitted =
      mode === 'cabin'
        ? computeAutoFitLayer(g, activeModel, layers, selectedLayer.zIndex)
        : computeFlatBoardLayer(g, layers.indexOf(selectedLayer));
    setLayers(layers.map((l) => (l.garmentId === g.id ? fitted : l)));
  }

  function handleRealignAll() {
    const next = layers.map((l, idx) => {
      const g = garmentMap.get(l.garmentId);
      if (!g) return l;
      return mode === 'cabin'
        ? computeAutoFitLayer(g, activeModel, layers, l.zIndex)
        : computeFlatBoardLayer(g, idx);
    });
    setLayers(next);
  }

  async function renderExportBlob(): Promise<Blob> {
    const off = document.createElement('canvas');
    off.width = STAGE_W * 2;
    off.height = STAGE_H * 2;
    const ctx = off.getContext('2d')!;
    ctx.scale(2, 2);
    renderOutfitToCanvas(ctx, STAGE_W, STAGE_H, mode, activeModel, layers, garmentMap, assetsRef.current, {
      forExport: true,
      backgroundColor: '#FFFCFA',
    });
    return new Promise((res, rej) =>
      off.toBlob((b) => (b ? res(b) : rej(new Error('PNG oluşturulamadı'))), 'image/png')
    );
  }

  async function handleSaveOutfit(asCopy = false) {
    if (layers.length === 0) return;
    const previewBlob = await renderExportBlob();
    const previewBlobId = await saveMediaBlob(previewBlob);
    const now = Date.now();
    const isUpdate = Boolean(editingOutfit && !asCopy);

    const outfit: Outfit = {
      id: isUpdate ? editingOutfit!.id : `o_${crypto.randomUUID()}`,
      name: outfitName.trim() || `Kombin ${new Date().toLocaleDateString('tr-TR')}`,
      style: outfitStyle,
      mode,
      modelPreference: activeModel.id,
      layers: mode === 'cabin' ? cabinLayers : editingOutfit?.layers ?? cabinLayers,
      boardLayers: mode === 'board' ? boardLayers : editingOutfit?.boardLayers ?? boardLayers,
      favorite: isUpdate ? editingOutfit!.favorite : false,
      previewBlobId,
      createdAt: isUpdate ? editingOutfit!.createdAt : now,
      updatedAt: now,
    };
    await db.outfits.put(outfit);
    onOutfitSaved(outfit);
    setSaveMessage(isUpdate ? 'Değişiklikler kaydedildi.' : 'Kombin kaydedildi.');
    setTimeout(() => setSaveMessage(null), 2600);
  }

  async function handleExportPng() {
    const blob = await renderExportBlob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(outfitName.trim() || 'stylora-kombin').replace(/\s+/g, '_')}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  async function handleSharePng() {
    const blob = await renderExportBlob();
    const file = new File([blob], 'stylora-kombin.png', { type: 'image/png' });
    if (navigator.share && navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ title: outfitName || 'STYLORA Kombinim', files: [file] });
        return;
      } catch {
        // Kullanıcı iptal etti veya desteklenmedi
      }
    }
    const url = URL.createObjectURL(blob);
    window.open(url, '_blank');
  }

  function handleCanvasPointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.setPointerCapture(e.pointerId);
    const rect = canvas.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width;
    const ny = (e.clientY - rect.top) / rect.height;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    // İki parmak pinch başlangıcı
    if (pointersRef.current.size === 2 && selectedLayer) {
      const pts = [...pointersRef.current.values()];
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      pinchStartRef.current = { dist, origScale: selectedLayer.scale, garmentId: selectedLayer.garmentId };
      dragStateRef.current = null;
      return;
    }

    // Üstteki katmandan geriye doğru dokunulan katmanı bul
    const sortedTop = [...layers].sort((a, b) => b.zIndex - a.zIndex);
    let hit = sortedTop.find((l) => {
      const halfW = 0.22 * l.scale * l.scaleX;
      const halfH = 0.18 * l.scale * l.scaleY;
      return Math.abs(nx - l.x) <= halfW && Math.abs(ny - l.y) <= halfH;
    });
    if (!hit && selectedLayer) hit = selectedLayer;

    if (hit) {
      setSelectedGarmentId(hit.garmentId);
      dragStateRef.current = {
        garmentId: hit.garmentId,
        startX: nx,
        startY: ny,
        origX: hit.x,
        origY: hit.y,
      };
    }
  }

  function handleCanvasPointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (pointersRef.current.has(e.pointerId)) {
      pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    if (pointersRef.current.size === 2 && pinchStartRef.current) {
      const pts = [...pointersRef.current.values()];
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      const ratio = dist / Math.max(10, pinchStartRef.current.dist);
      const nextScale = Math.max(0.25, Math.min(2.8, Number((pinchStartRef.current.origScale * ratio).toFixed(2))));
      setLayers(
        layers.map((l) =>
          l.garmentId === pinchStartRef.current!.garmentId ? { ...l, scale: nextScale, manualAdjusted: true } : l
        )
      );
      return;
    }

    if (!dragStateRef.current) return;
    const rect = canvas.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width;
    const ny = (e.clientY - rect.top) / rect.height;
    const dx = nx - dragStateRef.current.startX;
    const dy = ny - dragStateRef.current.startY;
    const gx = Math.max(0.05, Math.min(0.95, dragStateRef.current.origX + dx));
    const gy = Math.max(0.05, Math.min(0.95, dragStateRef.current.origY + dy));
    setLayers(
      layers.map((l) =>
        l.garmentId === dragStateRef.current!.garmentId
          ? { ...l, x: Number(gx.toFixed(4)), y: Number(gy.toFixed(4)), manualAdjusted: true }
          : l
      )
    );
  }

  function handleCanvasPointerUp(e: React.PointerEvent<HTMLCanvasElement>) {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) pinchStartRef.current = null;
    dragStateRef.current = null;
  }

  function handleStageKeyDown(e: React.KeyboardEvent<HTMLCanvasElement>) {
    if (!selectedLayer) return;
    const step = 0.015;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      updateSelectedLayer({ x: Math.max(0.05, selectedLayer.x - step) });
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      updateSelectedLayer({ x: Math.min(0.95, selectedLayer.x + step) });
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      updateSelectedLayer({ y: Math.max(0.05, selectedLayer.y - step) });
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      updateSelectedLayer({ y: Math.min(0.95, selectedLayer.y + step) });
    } else if (e.key === '+' || e.key === '=') {
      e.preventDefault();
      updateSelectedLayer({ scale: Math.min(2.8, Number((selectedLayer.scale + 0.05).toFixed(2))) });
    } else if (e.key === '-') {
      e.preventDefault();
      updateSelectedLayer({ scale: Math.max(0.25, Number((selectedLayer.scale - 0.05).toFixed(2))) });
    }
  }

  const catalogList = useMemo(
    () => (filterCat === 'Tümü' ? garments : garments.filter((g) => g.category === filterCat)),
    [garments, filterCat]
  );

  return (
    <section style={{ display: 'grid', gap: 12 }}>
      {/* Üst Mod & Model Çubuğu */}
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <div style={{ display: 'flex', gap: 6 }}>
          <button
            type="button"
            className={`chip ${mode === 'cabin' ? 'active' : ''}`}
            onClick={() => onChangeMode('cabin')}
          >
            Kabin
          </button>
          <button
            type="button"
            className={`chip ${mode === 'board' ? 'active' : ''}`}
            onClick={() => onChangeMode('board')}
          >
            Pano
          </button>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
          <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-muted)' }}>Model seç:</span>
          <button
            type="button"
            className={`chip ${activeModelId === 'mannequin' ? 'active' : ''}`}
            onClick={() => onChangeActiveModel('mannequin')}
          >
            Manken
          </button>
          <button
            type="button"
            className={`chip ${activeModelId === 'user' ? 'active' : ''}`}
            onClick={() => {
              if (!userModel) setShowUserModelModal(true);
              else onChangeActiveModel('user');
            }}
          >
            <User size={14} /> Fotoğrafım
          </button>
          <button
            type="button"
            className="touch-btn btn-secondary"
            style={{ padding: '6px 10px', fontSize: '0.8rem' }}
            onClick={() => setShowUserModelModal(true)}
          >
            {userModel ? 'Fotoğrafımı düzenle' : 'Fotoğraf ekle'}
          </button>
        </div>
      </div>

      {/* 3 Panelli Kabin Alanı (masaüstünde ürünler, sahne ve ayarlar aynı anda görünür) */}
      <div className="cabin-workspace">
        {/* 1. Sol Panel: Kategoriden ürün seç */}
        <div className="card" style={{ padding: 12 }}>
          <div style={{ fontWeight: 700, fontSize: '0.92rem', marginBottom: 8 }}>Dolaptan ekle</div>
          <div className="chip-row" style={{ marginBottom: 8 }}>
            <button type="button" className={`chip ${filterCat === 'Tümü' ? 'active' : ''}`} onClick={() => setFilterCat('Tümü')}>
              Tümü
            </button>
            {CATEGORIES.map((c) => (
              <button key={c} type="button" className={`chip ${filterCat === c ? 'active' : ''}`} onClick={() => setFilterCat(c)}>
                {c}
              </button>
            ))}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, maxHeight: 360, overflowY: 'auto' }}>
            {catalogList.map((g) => {
              const active = layers.some((l) => l.garmentId === g.id);
              return (
                <CatalogThumbBtn
                  key={g.id}
                  garment={g}
                  active={active}
                  onClick={() => handleSelectGarmentToStage(g)}
                />
              );
            })}
            {catalogList.length === 0 && (
              <p style={{ gridColumn: '1 / -1', fontSize: '0.84rem', color: 'var(--text-muted)' }}>
                Bu kategoride parça yok.
              </p>
            )}
          </div>
        </div>

        {/* 2. Orta Panel: Sahne */}
        <div className="card" style={{ padding: 12, display: 'grid', gap: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
              {mode === 'cabin' ? 'Parçayı sürükleyin, iki parmakla veya ok tuşlarıyla ayarlayın.' : 'Düz pano kolaj görünümü'}
            </span>
            <button
              type="button"
              className="btn-icon btn-secondary"
              onClick={() => setZoomModal(true)}
              aria-label="Önizlemeyi büyüt"
            >
              <Maximize2 size={17} />
            </button>
          </div>

          <div
            style={{
              background: '#FAF6F2',
              borderRadius: 16,
              border: '1px solid var(--border)',
              display: 'flex',
              justifyContent: 'center',
              overflow: 'hidden',
            }}
          >
            <canvas
              ref={canvasRef}
              width={STAGE_W}
              height={STAGE_H}
              tabIndex={0}
              aria-label="Sanal kabin sahnesi"
              onKeyDown={handleStageKeyDown}
              onPointerDown={handleCanvasPointerDown}
              onPointerMove={handleCanvasPointerMove}
              onPointerUp={handleCanvasPointerUp}
              onPointerCancel={handleCanvasPointerUp}
              style={{
                width: '100%',
                maxWidth: 420,
                height: 'auto',
                aspectRatio: `${STAGE_W} / ${STAGE_H}`,
                touchAction: 'none',
                cursor: 'grab',
              }}
            />
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, justifyContent: 'space-between' }}>
            <button type="button" className="touch-btn btn-secondary" onClick={handleRealignAll} disabled={layers.length === 0}>
              <RefreshCw size={16} /> Yeniden hizala
            </button>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="touch-btn btn-secondary" onClick={handleExportPng} disabled={layers.length === 0}>
                <Download size={16} /> PNG indir
              </button>
              <button type="button" className="touch-btn btn-secondary" onClick={handleSharePng} disabled={layers.length === 0}>
                <Share2 size={16} /> Paylaş
              </button>
            </div>
          </div>
        </div>

        {/* 3. Sağ Panel: Ayarla + Kaydet */}
        <div style={{ display: 'grid', gap: 12 }}>
          <div className="card" style={{ padding: 14, display: 'grid', gap: 10 }}>
            <strong style={{ fontSize: '1rem' }}>Ayarla</strong>
            {selectedLayer && garmentMap.get(selectedLayer.garmentId) ? (
              <>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontWeight: 700, fontSize: '0.9rem' }}>
                    {garmentMap.get(selectedLayer.garmentId)!.name}
                  </span>
                  <button
                    type="button"
                    onClick={() => onOpenGarmentDetail(garmentMap.get(selectedLayer.garmentId)!)}
                    style={{ color: 'var(--primary)', fontSize: '0.8rem', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 4 }}
                  >
                    Detaya dön <ExternalLink size={13} />
                  </button>
                </div>

                <StepControl
                  label="Ölçek"
                  valuePct={Math.round(selectedLayer.scale * 100)}
                  min={25}
                  max={280}
                  step={5}
                  onChange={(pct) => updateSelectedLayer({ scale: Number((pct / 100).toFixed(2)) })}
                />
                <StepControl
                  label="En"
                  valuePct={Math.round(selectedLayer.scaleX * 100)}
                  min={40}
                  max={220}
                  step={5}
                  onChange={(pct) => updateSelectedLayer({ scaleX: Number((pct / 100).toFixed(2)) })}
                />
                <StepControl
                  label="Boy"
                  valuePct={Math.round(selectedLayer.scaleY * 100)}
                  min={40}
                  max={220}
                  step={5}
                  onChange={(pct) => updateSelectedLayer({ scaleY: Number((pct / 100).toFixed(2)) })}
                />

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: '0.84rem', fontWeight: 700 }}>Açı ({selectedLayer.rotation}°)</span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      type="button"
                      className="btn-icon btn-secondary"
                      aria-label="5 derece sola döndür"
                      onClick={() => updateSelectedLayer({ rotation: Math.max(-180, selectedLayer.rotation - 5) })}
                    >
                      <RotateCcw size={16} />
                    </button>
                    <button
                      type="button"
                      className="btn-icon btn-secondary"
                      aria-label="5 derece sağa döndür"
                      onClick={() => updateSelectedLayer({ rotation: Math.min(180, selectedLayer.rotation + 5) })}
                    >
                      <RotateCw size={16} />
                    </button>
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                  <button
                    type="button"
                    className="touch-btn btn-secondary"
                    onClick={() => updateSelectedLayer({ zIndex: selectedLayer.zIndex + 5 })}
                  >
                    <ArrowUp size={15} /> Öne al
                  </button>
                  <button
                    type="button"
                    className="touch-btn btn-secondary"
                    onClick={() => updateSelectedLayer({ zIndex: Math.max(1, selectedLayer.zIndex - 5) })}
                  >
                    <ArrowDown size={15} /> Arkaya al
                  </button>
                  <button type="button" className="touch-btn btn-soft" onClick={handleAutoFitSingle}>
                    <Wand2 size={15} /> Otomatik oturt
                  </button>
                  <button
                    type="button"
                    className="touch-btn btn-danger"
                    onClick={() => {
                      const next = layers.filter((l) => l.garmentId !== selectedLayer.garmentId);
                      setLayers(next);
                      setSelectedGarmentId(next[next.length - 1]?.garmentId ?? null);
                    }}
                  >
                    <Trash2 size={15} /> Çıkar
                  </button>
                </div>
              </>
            ) : (
              <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                Soldan bir parça seçerek sahneye ekleyin.
              </p>
            )}
          </div>

          {/* Kombin Kaydetme */}
          <div className="card" style={{ padding: 14, display: 'grid', gap: 10 }}>
            <strong style={{ fontSize: '1rem' }}>Kombini kaydet</strong>
            <input
              className="input-field"
              placeholder="Kombin adı (ör. Ofis Pazartesi)"
              value={outfitName}
              onChange={(e) => setOutfitName(e.target.value)}
            />
            <select
              className="input-field"
              value={outfitStyle}
              onChange={(e) => setOutfitStyle(e.target.value as StyleName)}
            >
              {STYLES.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
            <div style={{ display: 'grid', gap: 6 }}>
              <button
                type="button"
                className="touch-btn btn-primary"
                disabled={layers.length === 0}
                onClick={() => void handleSaveOutfit(false)}
              >
                <Save size={16} /> {editingOutfit ? 'Değişiklikleri kaydet' : 'Kaydet'}
              </button>
              {editingOutfit && (
                <button
                  type="button"
                  className="touch-btn btn-secondary"
                  disabled={layers.length === 0}
                  onClick={() => void handleSaveOutfit(true)}
                >
                  <Copy size={16} /> Kopya olarak kaydet
                </button>
              )}
            </div>
            {saveMessage && (
              <div style={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--success)' }}>{saveMessage}</div>
            )}
          </div>
        </div>
      </div>

      {showUserModelModal && (
        <UserModelModal
          userModel={userModel}
          affectedOutfitsCount={0}
          onClose={() => setShowUserModelModal(false)}
          onSaved={(m) => {
            onUserModelSaved(m);
            if (m) onChangeActiveModel('user');
            else onChangeActiveModel('mannequin');
          }}
        />
      )}

      {zoomModal && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Büyük önizleme">
          <div className="modal-sheet" style={{ maxWidth: 620, textAlign: 'center' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <strong>Tam önizleme</strong>
              <button type="button" className="btn-icon btn-secondary" onClick={() => setZoomModal(false)} aria-label="Kapat">
                <X size={20} />
              </button>
            </div>
            <canvas
              ref={zoomCanvasRef}
              width={STAGE_W}
              height={STAGE_H}
              style={{ maxWidth: '100%', maxHeight: '75dvh', height: 'auto', borderRadius: 14 }}
            />
          </div>
        </div>
      )}
    </section>
  );
};

const StepControl: React.FC<{
  label: string;
  valuePct: number;
  min: number;
  max: number;
  step: number;
  onChange: (val: number) => void;
}> = ({ label, valuePct, min, max, step, onChange }) => (
  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
    <span style={{ fontSize: '0.84rem', fontWeight: 700 }}>
      {label} (%{valuePct})
    </span>
    <div style={{ display: 'flex', gap: 6 }}>
      <button
        type="button"
        className="btn-icon btn-secondary"
        aria-label={`${label} azalt`}
        onClick={() => onChange(Math.max(min, valuePct - step))}
      >
        <Minus size={15} />
      </button>
      <button
        type="button"
        className="btn-icon btn-secondary"
        aria-label={`${label} artır`}
        onClick={() => onChange(Math.min(max, valuePct + step))}
      >
        <Plus size={15} />
      </button>
    </div>
  </div>
);

const CatalogThumbBtn: React.FC<{
  garment: Garment;
  active: boolean;
  onClick: () => void;
}> = ({ garment, active, onClick }) => {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let ok = true;
    let obj: string | null = null;
    getMediaBlob(garment.thumbBlobId).then((b) => {
      if (ok && b) {
        obj = URL.createObjectURL(b);
        setUrl(obj);
      }
    });
    return () => {
      ok = false;
      if (obj) URL.revokeObjectURL(obj);
    };
  }, [garment.thumbBlobId]);

  return (
    <button
      type="button"
      onClick={onClick}
      className="checkerboard"
      title={garment.name}
      style={{
        minHeight: 72,
        borderRadius: 10,
        border: active ? '2px solid var(--primary)' : '1px solid var(--border)',
        padding: 4,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {url && <img src={url} alt={garment.name} style={{ maxHeight: 54, maxWidth: '100%', objectFit: 'contain' }} />}
      <span style={{ fontSize: '0.68rem', fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', width: '100%' }}>
        {garment.name}
      </span>
    </button>
  );
};

function loadImgFromUrl(url: string, revokeOnLoad: boolean): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      if (revokeOnLoad) URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      if (revokeOnLoad) URL.revokeObjectURL(url);
      resolve(null);
    };
    img.src = url;
  });
}

async function loadBrandImg(path: string): Promise<HTMLImageElement | null> {
  if (typeof caches !== "undefined") {
    try {
      const hit = await caches.match(path, { ignoreVary: true });
      if (hit) {
        const blob = await hit.blob();
        return await loadImgFromUrl(URL.createObjectURL(blob), true);
      }
    } catch {}
  }
  return await loadImgFromUrl(path, false);
}
