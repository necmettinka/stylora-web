import React, { useEffect, useRef, useState } from 'react';
import { Camera, RotateCcw, Trash2, Check, Eye, Crosshair, Undo2, X } from 'lucide-react';
import { cleanOrphanBlobs, db, getMediaBlob, saveMediaBlob } from '../db/database';
import type { ModelProfile, Point2D, PoseLandmarks } from '../domain/types';
import { cvClient } from '../cv/cvClient';
import {
  buildCutoutFromAlpha,
  computeModelSilhouetteFromMask,
  croppedToSourcePoint,
  prepareSourceAndThumb,
  sourceToCroppedPoint,
} from '../cv/imageUtils';
import { blobToRgba, rgbaToPngBlob } from '../cv/processingQueue';
import { useBlobUrl } from '../hooks/useBlobUrl';

interface Props {
  userModel: ModelProfile | null;
  affectedOutfitsCount: number;
  onClose: () => void;
  onSaved: (model: ModelProfile | null) => void;
}

type LandmarkKey = 'leftShoulder' | 'rightShoulder' | 'leftHip' | 'rightHip' | 'leftAnkle' | 'rightAnkle';

const POINT_ORDER: Array<{ key: LandmarkKey; num: number; label: string }> = [
  { key: 'leftShoulder', num: 1, label: 'Sol omuz' },
  { key: 'rightShoulder', num: 2, label: 'Sağ omuz' },
  { key: 'leftHip', num: 3, label: 'Sol kalça' },
  { key: 'rightHip', num: 4, label: 'Sağ kalça' },
  { key: 'leftAnkle', num: 5, label: 'Sol ayak bileği' },
  { key: 'rightAnkle', num: 6, label: 'Sağ ayak bileği' },
];

export const UserModelModal: React.FC<Props> = ({
  userModel,
  affectedOutfitsCount,
  onClose,
  onSaved,
}) => {
  const [model, setModel] = useState<ModelProfile | null>(userModel);
  const [busy, setBusy] = useState<string | null>(null);
  const [editingPoints, setEditingPoints] = useState(false);
  const [stepIdx, setStepIdx] = useState<number | null>(null); // Baştan işaretleme sırası
  const [draggingKey, setDraggingKey] = useState<LandmarkKey | null>(null);
  const [history, setHistory] = useState<PoseLandmarks[]>([]);
  const [validationError, setValidationError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);

  const activeBlobId = model
    ? model.useCutout && model.cutoutBlobId
      ? model.cutoutBlobId
      : model.sourceBlobId
    : null;
  const imgUrl = useBlobUrl(activeBlobId);

  useEffect(() => {
    setModel(userModel);
  }, [userModel]);

  async function processUploadedPhoto(file: File | undefined) {
    if (!file) return;
    if (model && affectedOutfitsCount > 0) {
      const ok = window.confirm(
        `Kendi fotoğrafınızı değiştirmek ${affectedOutfitsCount} kayıtlı kombinin görünümünü etkileyebilir. Devam etmek istiyor musunuz?`
      );
      if (!ok) return;
    }

    setBusy('Fotoğraf hazırlanıyor ve kişi arka plandan ayrılıyor...');
    setValidationError(null);
    try {
      const { sourceBlob, width, height } = await prepareSourceAndThumb(file, 1600, 360);
      const sourceBlobId = await saveMediaBlob(sourceBlob);
      const { rgba } = await blobToRgba(sourceBlob);

      let cutoutBlobId: string | null = null;
      let useCutout = false;
      let cropOffset = { left: 0, top: 0, width, height, sourceWidth: width, sourceHeight: height };
      let pose: PoseLandmarks = {
        leftShoulder: { x: 0.38, y: 0.22, score: 0.5 },
        rightShoulder: { x: 0.62, y: 0.22, score: 0.5 },
        leftHip: { x: 0.41, y: 0.52, score: 0.5 },
        rightHip: { x: 0.59, y: 0.52, score: 0.5 },
        leftAnkle: { x: 0.43, y: 0.90, score: 0.5 },
        rightAnkle: { x: 0.57, y: 0.90, score: 0.5 },
        confidence: 0.5,
        manualVerified: false,
      };
      let silhouette = {
        shoulderOuterWidth: 0.28,
        chestWidth: 0.24,
        waistWidth: 0.20,
        hipWidth: 0.26,
        torsoCenterX: 0.5,
        rowWidths: new Array(17).fill(0.24),
        rowCenters: new Array(17).fill(0.5),
        fromMask: false,
      };

      try {
        const res = await cvClient.extractPerson(rgba, width, height);
        pose = res.pose;
        const cut = buildCutoutFromAlpha(rgba, res.mask, width, height, 8);
        const cutBlob = await rgbaToPngBlob(cut.croppedRgba, cut.cropOffset.width, cut.cropOffset.height);
        cutoutBlobId = await saveMediaBlob(cutBlob);
        cropOffset = cut.cropOffset;
        useCutout = true;
        // Silueti kırpılmış koordinatlara göre ölç
        const cutAlpha = new Uint8Array(cut.cropOffset.width * cut.cropOffset.height);
        for (let i = 0; i < cutAlpha.length; i++) cutAlpha[i] = cut.croppedRgba[i * 4 + 3];
        const croppedLm: PoseLandmarks = {
          ...pose,
          leftShoulder: sourceToCroppedPoint(pose.leftShoulder.x, pose.leftShoulder.y, cropOffset),
          rightShoulder: sourceToCroppedPoint(pose.rightShoulder.x, pose.rightShoulder.y, cropOffset),
          leftHip: sourceToCroppedPoint(pose.leftHip.x, pose.leftHip.y, cropOffset),
          rightHip: sourceToCroppedPoint(pose.rightHip.x, pose.rightHip.y, cropOffset),
          leftAnkle: sourceToCroppedPoint(pose.leftAnkle.x, pose.leftAnkle.y, cropOffset),
          rightAnkle: sourceToCroppedPoint(pose.rightAnkle.x, pose.rightAnkle.y, cropOffset),
        };
        silhouette = computeModelSilhouetteFromMask(cutAlpha, cropOffset.width, cropOffset.height, croppedLm);
      } catch {
        // Ayırma başarısızsa orijinali kullan
        useCutout = false;
      }

      const nextModel: ModelProfile = {
        id: 'user',
        label: 'Fotoğrafım',
        sourceBlobId,
        cutoutBlobId,
        useCutout,
        width: useCutout ? cropOffset.width : width,
        height: useCutout ? cropOffset.height : height,
        cropOffset,
        landmarks: pose,
        silhouette,
        updatedAt: Date.now(),
      };

      await db.models.put(nextModel);
      setModel(nextModel);
      onSaved(nextModel);
      if (pose.confidence < 0.35) {
        setEditingPoints(true);
      }
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Fotoğraf işlenemedi.');
    } finally {
      setBusy(null);
    }
  }

  function getDisplayedPoint(srcPt: Point2D): Point2D {
    if (!model) return srcPt;
    if (model.useCutout && model.cutoutBlobId) {
      return sourceToCroppedPoint(srcPt.x, srcPt.y, model.cropOffset);
    }
    return srcPt;
  }

  function validateLandmarks(lm: PoseLandmarks): string | null {
    const shY = (lm.leftShoulder.y + lm.rightShoulder.y) / 2;
    const hipY = (lm.leftHip.y + lm.rightHip.y) / 2;
    const ankY = (lm.leftAnkle.y + lm.rightAnkle.y) / 2;
    if (hipY - shY < 0.1) return 'Kalça noktaları omuzlardan yeterince aşağıda olmalı.';
    if (ankY - hipY < 0.12) return 'Ayak bilekleri kalçadan yeterince aşağıda olmalı.';
    if (Math.abs(lm.rightShoulder.x - lm.leftShoulder.x) < 0.04) return 'Omuz genişliği çok dar görünüyor.';
    return null;
  }

  function pointerToSourceNorm(clientX: number, clientY: number): Point2D | null {
    const img = imgRef.current;
    if (!img || !model) return null;
    const rect = img.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    if (model.useCutout && model.cutoutBlobId) {
      return croppedToSourcePoint(nx, ny, model.cropOffset);
    }
    return { x: nx, y: ny };
  }

  function updateLandmark(key: LandmarkKey, pt: Point2D) {
    if (!model) return;
    setModel({
      ...model,
      landmarks: {
        ...model.landmarks,
        [key]: { ...pt, score: 1 },
      },
    });
  }

  async function toggleCutoutView() {
    if (!model || !model.cutoutBlobId) return;
    const nextUse = !model.useCutout;
    // Orijinale dönüşte ikinci kez ölçekleme yapmadan orijinal boyutları geri yükle
    const nextW = nextUse ? model.cropOffset.width : model.cropOffset.sourceWidth;
    const nextH = nextUse ? model.cropOffset.height : model.cropOffset.sourceHeight;
    const next: ModelProfile = {
      ...model,
      useCutout: nextUse,
      width: nextW,
      height: nextH,
      updatedAt: Date.now(),
    };
    await db.models.put(next);
    setModel(next);
    onSaved(next);
  }

  async function handleConfirmPoints() {
    if (!model) return;
    const err = validateLandmarks(model.landmarks);
    if (err) {
      setValidationError(err);
      return;
    }
    setValidationError(null);
    const next: ModelProfile = {
      ...model,
      landmarks: { ...model.landmarks, manualVerified: true, confidence: 1 },
      updatedAt: Date.now(),
    };
    await db.models.put(next);
    setModel(next);
    setEditingPoints(false);
    setStepIdx(null);
    onSaved(next);
  }

  async function handleDeleteUserModel() {
    if (!model) return;
    // Fotoğraf silinince kayıtlı kombinler korunur, standart mankene dönülür, eski kişisel önizlemeler temizlenir
    await db.transaction('rw', [db.models, db.outfits, db.preferences], async () => {
      await db.models.delete('user');
      await db.preferences.update('prefs', { activeModel: 'mannequin' });
      const allOutfits = await db.outfits.toArray();
      for (const o of allOutfits) {
        if (o.modelPreference === 'user') {
          await db.outfits.update(o.id, { modelPreference: 'mannequin', previewBlobId: null });
        }
      }
    });
    await cleanOrphanBlobs();
    setModel(null);
    onSaved(null);
    onClose();
  }

  async function handleReExtractPerson() {
    if (!model?.sourceBlobId) return;
    const blob = await getMediaBlob(model.sourceBlobId);
    if (!blob) return;
    setBusy('Kişi yeniden ayrılıyor...');
    try {
      const { rgba, width, height } = await blobToRgba(blob);
      const res = await cvClient.extractPerson(rgba, width, height);
      const cut = buildCutoutFromAlpha(rgba, res.mask, width, height, 8);
      const cutBlob = await rgbaToPngBlob(cut.croppedRgba, cut.cropOffset.width, cut.cropOffset.height);
      const cutoutBlobId = await saveMediaBlob(cutBlob);
      const next: ModelProfile = {
        ...model,
        cutoutBlobId,
        useCutout: true,
        width: cut.cropOffset.width,
        height: cut.cropOffset.height,
        cropOffset: cut.cropOffset,
        landmarks: res.pose,
        updatedAt: Date.now(),
      };
      await db.models.put(next);
      setModel(next);
      onSaved(next);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Fotoğrafım">
      <div className="modal-sheet">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <h2 style={{ fontSize: '1.3rem' }}>Kendi model fotoğrafım</h2>
          <button type="button" className="btn-icon btn-secondary" onClick={onClose} aria-label="Kapat">
            <X size={20} />
          </button>
        </div>

        <div className="card" style={{ padding: 12, marginBottom: 12, background: 'var(--primary-soft)', fontSize: '0.84rem' }}>
          İpucu: İyi ışıkta, tek kişi, önden, kollar hafif açık ve ayaklar kadrajda olacak şekilde tam boy fotoğraf seçin.
        </div>

        {busy && (
          <div className="card" style={{ padding: 14, marginBottom: 12, textAlign: 'center', fontWeight: 700 }}>
            {busy}
          </div>
        )}

        {!model ? (
          <div style={{ textAlign: 'center', padding: 24 }}>
            <button type="button" className="touch-btn btn-primary" onClick={() => fileInputRef.current?.click()}>
              <Camera size={18} /> Tam boy fotoğraf seç
            </button>
          </div>
        ) : (
          <>
            <div
              ref={stageRef}
              className="checkerboard"
              onPointerDown={(e) => {
                if (!editingPoints || stepIdx === null) return;
                const pt = pointerToSourceNorm(e.clientX, e.clientY);
                if (!pt) return;
                setHistory((h) => [...h, model.landmarks]);
                const key = POINT_ORDER[stepIdx].key;
                updateLandmark(key, pt);
                if (stepIdx < POINT_ORDER.length - 1) setStepIdx(stepIdx + 1);
                else setStepIdx(null);
              }}
              onPointerMove={(e) => {
                if (!editingPoints || !draggingKey) return;
                const pt = pointerToSourceNorm(e.clientX, e.clientY);
                if (pt) updateLandmark(draggingKey, pt);
              }}
              onPointerUp={() => setDraggingKey(null)}
              style={{
                position: 'relative',
                display: 'flex',
                justifyContent: 'center',
                alignItems: 'center',
                borderRadius: 16,
                border: '1px solid var(--border)',
                overflow: 'hidden',
                marginBottom: 12,
                touchAction: editingPoints ? 'none' : 'auto',
              }}
            >
              {imgUrl && (
                <div style={{ position: 'relative', display: 'inline-block' }}>
                  <img
                    ref={imgRef}
                    src={imgUrl}
                    alt="Kişisel model"
                    style={{ display: 'block', maxHeight: 420, maxWidth: '100%', userSelect: 'none' }}
                    draggable={false}
                  />
                  {editingPoints &&
                    POINT_ORDER.map((item) => {
                      const pt = getDisplayedPoint(model.landmarks[item.key]);
                      return (
                        <button
                          key={item.key}
                          type="button"
                          aria-label={`${item.num}. ${item.label}`}
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            setHistory((h) => [...h, model.landmarks]);
                            setDraggingKey(item.key);
                          }}
                          style={{
                            position: 'absolute',
                            left: `${pt.x * 100}%`,
                            top: `${pt.y * 100}%`,
                            transform: 'translate(-50%, -50%)',
                            width: 28,
                            height: 28,
                            borderRadius: 999,
                            background: '#65192F',
                            color: '#FFF7E9',
                            border: '2px solid #F2C790',
                            fontWeight: 700,
                            fontSize: '0.78rem',
                            cursor: 'grab',
                          }}
                        >
                          {item.num}
                        </button>
                      );
                    })}
                </div>
              )}
            </div>

            {editingPoints && stepIdx !== null && (
              <div style={{ marginBottom: 10, fontSize: '0.86rem', fontWeight: 700, color: 'var(--primary)' }}>
                Dokunun: {POINT_ORDER[stepIdx].num}. {POINT_ORDER[stepIdx].label}
              </div>
            )}

            {validationError && (
              <div style={{ color: 'var(--danger)', fontSize: '0.84rem', fontWeight: 700, marginBottom: 10 }}>
                {validationError}
              </div>
            )}

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <button type="button" className="touch-btn btn-secondary" onClick={() => fileInputRef.current?.click()}>
                <Camera size={16} /> Değiştir
              </button>
              {model.cutoutBlobId && (
                <button type="button" className="touch-btn btn-secondary" onClick={toggleCutoutView}>
                  <Eye size={16} /> {model.useCutout ? 'Orijinali kullan' : 'Fonsuz görünüm'}
                </button>
              )}
              <button type="button" className="touch-btn btn-secondary" onClick={handleReExtractPerson}>
                <RotateCcw size={16} /> Yeniden ayır
              </button>
              <button
                type="button"
                className={`touch-btn ${editingPoints ? 'btn-primary' : 'btn-soft'}`}
                onClick={() => setEditingPoints((e) => !e)}
              >
                <Crosshair size={16} /> {editingPoints ? 'Noktalar açık' : 'Noktaları düzelt'}
              </button>
              <button type="button" className="touch-btn btn-danger" onClick={handleDeleteUserModel}>
                <Trash2 size={16} /> Sil
              </button>
            </div>

            {editingPoints && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
                <button
                  type="button"
                  className="touch-btn btn-secondary"
                  disabled={history.length === 0}
                  onClick={() => {
                    const prev = history[history.length - 1];
                    if (prev) {
                      setModel({ ...model, landmarks: prev });
                      setHistory((h) => h.slice(0, -1));
                    }
                  }}
                >
                  <Undo2 size={16} /> Geri al
                </button>
                <button
                  type="button"
                  className="touch-btn btn-secondary"
                  onClick={() => setStepIdx(0)}
                >
                  Baştan işaretle (1–6)
                </button>
                <button type="button" className="touch-btn btn-primary" onClick={handleConfirmPoints}>
                  <Check size={16} /> Noktaları onayla
                </button>
              </div>
            )}
          </>
        )}

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          style={{ display: 'none' }}
          onChange={(e) => {
            void processUploadedPhoto(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
      </div>
    </div>
  );
};
