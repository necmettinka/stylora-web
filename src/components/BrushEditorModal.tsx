import React, { useEffect, useRef, useState } from 'react';
import { Undo2, Redo2, ZoomIn, ZoomOut, Eraser, Paintbrush, Sun, Moon, X } from 'lucide-react';
import { getMediaBlob, saveMediaBlob } from '../db/database';
import type { Garment } from '../domain/types';
import { buildCutoutFromAlpha } from '../cv/imageUtils';
import { blobToRgba, makeThumbBlobFromRgba, maskToPngBlob, rgbaToPngBlob } from '../cv/processingQueue';

interface Props {
  garment: Garment;
  onClose: () => void;
  onApplied: (updated: Garment) => void;
}

type BrushTool = 'restore' | 'erase';
type BrushSize = 'thin' | 'medium' | 'thick';

const BRUSH_RADII: Record<BrushSize, number> = {
  thin: 10,
  medium: 24,
  thick: 46,
};

export const BrushEditorModal: React.FC<Props> = ({ garment, onClose, onApplied }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [tool, setTool] = useState<BrushTool>('restore');
  const [size, setSize] = useState<BrushSize>('medium');
  const [zoom, setZoom] = useState<number>(1);
  const [darkBg, setDarkBg] = useState<boolean>(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const srcRgbaRef = useRef<Uint8ClampedArray | null>(null);
  const srcSizeRef = useRef<{ width: number; height: number }>({ width: 1, height: 1 });
  const maskRef = useRef<Uint8Array | null>(null);
  const historyRef = useRef<Uint8Array[]>([]);
  const historyIdxRef = useRef<number>(-1);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const drawingRef = useRef(false);

  useEffect(() => {
    let active = true;
    (async () => {
      const srcBlob = await getMediaBlob(garment.sourceBlobId);
      if (!srcBlob || !active) return;
      const { rgba, width, height } = await blobToRgba(srcBlob);
      if (!active) return;
      srcRgbaRef.current = rgba;
      srcSizeRef.current = { width, height };

      const alpha = new Uint8Array(width * height);
      if (garment.maskBlobId) {
        const mBlob = await getMediaBlob(garment.maskBlobId);
        if (mBlob) {
          const m = await blobToRgba(mBlob);
          if (m.width === width && m.height === height) {
            for (let i = 0; i < alpha.length; i++) alpha[i] = m.rgba[i * 4 + 3];
          } else {
            alpha.fill(255);
          }
        }
      } else {
        // Kırpılmış görselden başlangıç maskesi kur
        alpha.fill(0);
        const cutBlob = await getMediaBlob(garment.cutoutBlobId);
        if (cutBlob) {
          const cut = await blobToRgba(cutBlob);
          const { left, top } = garment.cropOffset;
          for (let y = 0; y < cut.height; y++) {
            for (let x = 0; x < cut.width; x++) {
              const sy = top + y;
              const sx = left + x;
              if (sy < height && sx < width) {
                alpha[sy * width + sx] = cut.rgba[(y * cut.width + x) * 4 + 3];
              }
            }
          }
        } else {
          alpha.fill(255);
        }
      }

      maskRef.current = alpha;
      historyRef.current = [new Uint8Array(alpha)];
      historyIdxRef.current = 0;
      setCanUndo(false);
      setCanRedo(false);
      setLoading(false);
      requestAnimationFrame(drawPreview);
    })();
    return () => {
      active = false;
    };
  }, [garment]);

  useEffect(() => {
    if (!loading) drawPreview();
  }, [darkBg, loading]);

  function drawPreview() {
    const canvas = canvasRef.current;
    const rgba = srcRgbaRef.current;
    const mask = maskRef.current;
    if (!canvas || !rgba || !mask) return;
    const { width, height } = srcSizeRef.current;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    const ctx = canvas.getContext('2d')!;
    const out = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < width * height; i++) {
      const a = mask[i];
      const idx = i * 4;
      if (a >= 32) {
        out[idx] = rgba[idx];
        out[idx + 1] = rgba[idx + 1];
        out[idx + 2] = rgba[idx + 2];
        out[idx + 3] = a;
      } else {
        // Kırpılmış dış alanı soluk hayalet olarak göster ki geri getirilecek yer görünsün
        out[idx] = rgba[idx];
        out[idx + 1] = rgba[idx + 1];
        out[idx + 2] = rgba[idx + 2];
        out[idx + 3] = 42;
      }
    }
    ctx.putImageData(new ImageData(out, width, height), 0, 0);
  }

  function pushHistory() {
    const mask = maskRef.current;
    if (!mask) return;
    const next = historyRef.current.slice(0, historyIdxRef.current + 1);
    next.push(new Uint8Array(mask));
    if (next.length > 25) next.shift();
    historyRef.current = next;
    historyIdxRef.current = next.length - 1;
    setCanUndo(historyIdxRef.current > 0);
    setCanRedo(false);
  }

  function undo() {
    if (historyIdxRef.current <= 0) return;
    historyIdxRef.current--;
    maskRef.current = new Uint8Array(historyRef.current[historyIdxRef.current]);
    setCanUndo(historyIdxRef.current > 0);
    setCanRedo(true);
    drawPreview();
  }

  function redo() {
    if (historyIdxRef.current >= historyRef.current.length - 1) return;
    historyIdxRef.current++;
    maskRef.current = new Uint8Array(historyRef.current[historyIdxRef.current]);
    setCanUndo(true);
    setCanRedo(historyIdxRef.current < historyRef.current.length - 1);
    drawPreview();
  }

  function paintAtClient(clientX: number, clientY: number) {
    const canvas = canvasRef.current;
    const mask = maskRef.current;
    if (!canvas || !mask) return;
    const rect = canvas.getBoundingClientRect();
    const { width, height } = srcSizeRef.current;
    const cx = Math.round(((clientX - rect.left) / rect.width) * width);
    const cy = Math.round(((clientY - rect.top) / rect.height) * height);
    // Kaynak piksel ölçeğinde fırça yarıçapı
    const scaleFactor = Math.max(width, height) / 600;
    const r = Math.max(4, Math.round(BRUSH_RADII[size] * scaleFactor));
    const val = tool === 'restore' ? 255 : 0;

    const minX = Math.max(0, cx - r);
    const maxX = Math.min(width - 1, cx + r);
    const minY = Math.max(0, cy - r);
    const maxY = Math.min(height - 1, cy + r);
    const r2 = r * r;

    for (let y = minY; y <= maxY; y++) {
      const dy = y - cy;
      for (let x = minX; x <= maxX; x++) {
        const dx = x - cx;
        if (dx * dx + dy * dy <= r2) {
          mask[y * width + x] = val;
        }
      }
    }
    drawPreview();
  }

  async function handleApply() {
    if (!srcRgbaRef.current || !maskRef.current) return;
    setSaving(true);
    try {
      const { width, height } = srcSizeRef.current;
      const { croppedRgba, cropOffset, silhouette } = buildCutoutFromAlpha(
        srcRgbaRef.current,
        maskRef.current,
        width,
        height
      );
      const cutoutBlob = await rgbaToPngBlob(croppedRgba, cropOffset.width, cropOffset.height);
      const maskBlob = await maskToPngBlob(maskRef.current, width, height);
      const thumbBlob = await makeThumbBlobFromRgba(croppedRgba, cropOffset.width, cropOffset.height);

      const cutoutBlobId = await saveMediaBlob(cutoutBlob);
      const maskBlobId = await saveMediaBlob(maskBlob);
      const thumbBlobId = await saveMediaBlob(thumbBlob);

      const updated: Garment = {
        ...garment,
        isOriginalOnly: false,
        cutoutBlobId,
        maskBlobId,
        thumbBlobId,
        cropOffset,
        silhouette,
        updatedAt: Date.now(),
      };
      onApplied(updated);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Fırçayla düzelt">
      <div className="modal-sheet" style={{ maxWidth: 820 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <div>
            <h2 style={{ fontSize: '1.25rem' }}>Fırçayla düzelt</h2>
            <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-muted)' }}>
              Kaynak fotoğraf koordinatlarında çalışır; kırpılmış alanın dışından da piksel geri getirebilirsiniz.
            </p>
          </div>
          <button type="button" className="btn-icon btn-secondary" onClick={onClose} aria-label="Kapat">
            <X size={20} />
          </button>
        </div>

        {/* Araç çubuğu */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
          <button
            type="button"
            className={`touch-btn ${tool === 'restore' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setTool('restore')}
          >
            <Paintbrush size={18} /> Geri getir
          </button>
          <button
            type="button"
            className={`touch-btn ${tool === 'erase' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setTool('erase')}
          >
            <Eraser size={18} /> Sil
          </button>

          <div style={{ display: 'flex', gap: 4 }}>
            {(['thin', 'medium', 'thick'] as BrushSize[]).map((s) => (
              <button
                key={s}
                type="button"
                className={`touch-btn ${size === s ? 'btn-soft' : 'btn-secondary'}`}
                onClick={() => setSize(s)}
              >
                {s === 'thin' ? 'İnce' : s === 'medium' ? 'Orta' : 'Kalın'}
              </button>
            ))}
          </div>

          <div style={{ display: 'flex', gap: 4 }}>
            <button
              type="button"
              className="btn-icon btn-secondary"
              onClick={() => setZoom((z) => Math.max(1, Number((z - 0.5).toFixed(1))))}
              aria-label="Uzaklaştır"
            >
              <ZoomOut size={18} />
            </button>
            <span style={{ alignSelf: 'center', fontSize: '0.85rem', fontWeight: 700, minWidth: 38, textAlign: 'center' }}>
              {zoom}x
            </span>
            <button
              type="button"
              className="btn-icon btn-secondary"
              onClick={() => setZoom((z) => Math.min(4, Number((z + 0.5).toFixed(1))))}
              aria-label="Yakınlaştır"
            >
              <ZoomIn size={18} />
            </button>
          </div>

          <button
            type="button"
            className="touch-btn btn-secondary"
            onClick={() => setDarkBg((d) => !d)}
            aria-label="Zemin rengini değiştir"
          >
            {darkBg ? <Sun size={18} /> : <Moon size={18} />} {darkBg ? 'Açık zemin' : 'Koyu zemin'}
          </button>

          <button type="button" className="btn-icon btn-secondary" disabled={!canUndo} onClick={undo} aria-label="Geri al">
            <Undo2 size={18} />
          </button>
          <button type="button" className="btn-icon btn-secondary" disabled={!canRedo} onClick={redo} aria-label="Yinele">
            <Redo2 size={18} />
          </button>
        </div>

        {/* Çizim alanı */}
        <div
          style={{
            height: '52dvh',
            overflow: 'auto',
            borderRadius: 14,
            border: '1px solid var(--border)',
            background: darkBg ? '#1F1B1C' : '#F4EFEB',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            touchAction: zoom > 1 ? 'pan-x pan-y' : 'none',
          }}
        >
          {loading ? (
            <p>Kaynak görsel hazırlanıyor...</p>
          ) : (
            <canvas
              ref={canvasRef}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                drawingRef.current = true;
                paintAtClient(e.clientX, e.clientY);
              }}
              onPointerMove={(e) => {
                if (!drawingRef.current) return;
                paintAtClient(e.clientX, e.clientY);
              }}
              onPointerUp={() => {
                if (drawingRef.current) {
                  drawingRef.current = false;
                  pushHistory();
                }
              }}
              onPointerCancel={() => {
                drawingRef.current = false;
              }}
              style={{
                maxWidth: zoom === 1 ? '100%' : 'none',
                maxHeight: zoom === 1 ? '100%' : 'none',
                width: zoom > 1 ? `${zoom * 100}%` : 'auto',
                height: 'auto',
                cursor: 'crosshair',
                touchAction: 'none',
              }}
            />
          )}
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 14 }}>
          <button type="button" className="touch-btn btn-secondary" onClick={onClose}>
            Vazgeç
          </button>
          <button type="button" className="touch-btn btn-primary" disabled={saving || loading} onClick={handleApply}>
            {saving ? 'Uygulanıyor...' : 'Uygula'}
          </button>
        </div>
      </div>
    </div>
  );
};
