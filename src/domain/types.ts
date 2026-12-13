export type WardrobeCategory =
  | 'Üst giyim'
  | 'Alt giyim'
  | 'Elbise / Tulum'
  | 'Dış giyim'
  | 'Ayakkabı'
  | 'Çanta'
  | 'Takı'
  | 'Aksesuar'
  | 'Ev giyim'
  | 'Diğer';

export type ColorName =
  | 'Siyah'
  | 'Beyaz'
  | 'Gri'
  | 'Bej'
  | 'Kahverengi'
  | 'Lacivert'
  | 'Mavi'
  | 'Yeşil'
  | 'Kırmızı'
  | 'Pembe'
  | 'Mor'
  | 'Sarı'
  | 'Turuncu'
  | 'Çok renkli';

export type SeasonName = 'Tümü' | 'İlkbahar' | 'Yaz' | 'Sonbahar' | 'Kış';
export type StyleName = 'Günlük' | 'Ofis' | 'Şık' | 'Sportif' | 'Klasik';
export type PatternName = 'Düz' | 'Çizgili' | 'Ekose' | 'Çiçekli' | 'Desenli';

export type ExtractionMode = 'auto' | 'product' | 'worn' | 'flat' | 'person' | 'original';
export type GarmentStatus = 'wearable' | 'laundry';

export interface CropOffset {
  left: number;   // source px
  top: number;    // source px
  width: number;  // cropped px
  height: number; // cropped px
  sourceWidth: number;
  sourceHeight: number;
}

export interface SilhouetteProfile {
  /** En az 17 yatay kesit: her kesitte dolu kumaş genişliği (kırpılmış görsele oranla 0..1) */
  rowWidths: number[];
  /** Her kesitin yatay merkezi (0..1) */
  rowCenters: number[];
  /** Gövde içi sağlam medyan genişlik (kol/etek taşmasız, 0..1) */
  medianBodyWidth: number;
  /** Üst/göğüs bölgesi genişliği (0..1) */
  chestWidth: number;
  /** Bel bölgesi genişliği (0..1) */
  waistWidth: number;
  /** Kalça/alt bölge genişliği (0..1) */
  hipWidth: number;
  /** Dolu piksel oranı */
  fillRatio: number;
  /** Kırpılmış en / boy */
  aspectRatio: number;
  /** Bacak ayrımı tespit edildi mi (pantolon/şort ayrımı için) */
  hasLegSplit?: boolean;
  /** Paça bitiş yüksekliği oranı (0..1) */
  legSplitStartRatio?: number;
}

export interface Garment {
  id: string;
  name: string;
  category: WardrobeCategory;
  categoryUncertain?: boolean;
  subCategory: string;
  color: ColorName;
  season: SeasonName;
  style: StyleName;
  pattern: PatternName;
  favorite: boolean;
  status: GarmentStatus;
  /** Gösterilen görsel orijinal mi yoksa ayıklanmış mı */
  isOriginalOnly: boolean;
  /** Kaynak fotoğraf Blob ID */
  sourceBlobId: string;
  /** Ayıklanmış şeffaf PNG Blob ID (orijinalse null olabilir) */
  cutoutBlobId: string | null;
  /** Maske PNG/Alpha Blob ID */
  maskBlobId: string | null;
  /** Küçük önizleme WebP/PNG Blob ID */
  thumbBlobId: string;
  cropOffset: CropOffset;
  silhouette: SilhouetteProfile;
  extractionMode: ExtractionMode;
  /** Fiziksel konum */
  closetId: string | null;
  zoneId: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface MediaBlobRecord {
  id: string;
  mimeType: string;
  blob: Blob;
  byteLength: number;
  createdAt: number;
}

export type ZoneType = 'Raf' | 'Çekmece' | 'Askı' | 'Kutu' | 'Diğer';

export interface Closet {
  id: string;
  name: string;
  photoBlobId: string | null;
  photoWidth?: number;
  photoHeight?: number;
  createdAt: number;
  updatedAt: number;
}

export interface ClosetZone {
  id: string;
  closetId: string;
  name: string;
  type: ZoneType;
  orderNumber: number;
  /** Fotoğraf üzerindeki 0..1 normalize dikdörtgen (fotoğrafsızsa null) */
  rect: { x1: number; y1: number; x2: number; y2: number } | null;
  createdAt: number;
}

export interface Point2D {
  x: number; // 0..1 normalize
  y: number; // 0..1 normalize
  score?: number;
}

export interface PoseLandmarks {
  leftShoulder: Point2D;
  rightShoulder: Point2D;
  leftHip: Point2D;
  rightHip: Point2D;
  leftAnkle: Point2D;
  rightAnkle: Point2D;
  leftElbow?: Point2D;
  rightElbow?: Point2D;
  leftWrist?: Point2D;
  rightWrist?: Point2D;
  leftKnee?: Point2D;
  rightKnee?: Point2D;
  nose?: Point2D;
  confidence: number;
  manualVerified: boolean;
}

export interface ModelSilhouette {
  shoulderOuterWidth: number; // 0..1
  chestWidth: number;
  waistWidth: number;
  hipWidth: number;
  torsoCenterX: number;
  /** 17+ yatay kesit */
  rowWidths: number[];
  rowCenters: number[];
  fromMask: boolean;
}

export interface ModelProfile {
  id: 'mannequin' | 'user';
  label: string;
  sourceBlobId: string | null;
  cutoutBlobId: string | null;
  useCutout: boolean;
  width: number;
  height: number;
  cropOffset: CropOffset;
  landmarks: PoseLandmarks;
  silhouette: ModelSilhouette;
  updatedAt: number;
}

export type CabinMode = 'cabin' | 'board';

export interface OutfitLayer {
  garmentId: string;
  zIndex: number;
  /** Sahne koordinatı 0..1 (merkez) */
  x: number;
  y: number;
  /** %25..280 arası -> 0.25..2.80 */
  scale: number;
  /** %40..220 arası -> 0.40..2.20 */
  scaleX: number;
  /** %40..220 arası -> 0.40..2.20 */
  scaleY: number;
  /** Derece (-180..180, 5° adım) */
  rotation: number;
  manualAdjusted: boolean;
}

export interface Outfit {
  id: string;
  name: string;
  style: StyleName;
  mode: CabinMode;
  modelPreference: 'mannequin' | 'user';
  layers: OutfitLayer[];
  /** Pano modu ayarları ayrı saklanır */
  boardLayers?: OutfitLayer[];
  favorite: boolean;
  previewBlobId: string | null;
  createdAt: number;
  updatedAt: number;
}

export type QueueItemStatus = 'pending' | 'processing' | 'done' | 'original' | 'error' | 'cancelled';

export interface ProcessingQueueItem {
  id: string;
  fileName: string;
  sourceBlobId: string;
  thumbBlobId: string;
  mode: ExtractionMode;
  status: QueueItemStatus;
  stage: string;
  errorMessage?: string;
  createdGarmentIds: string[];
  createdAt: number;
  updatedAt: number;
}

export type SortOrder = 'newest' | 'oldest' | 'alpha-tr';
export type NavTab = 'wardrobe' | 'cabin' | 'stylist' | 'outfits' | 'closets' | 'settings';

export interface AppPreferences {
  id: 'prefs';
  columns: 2 | 3;
  sortOrder: SortOrder;
  activeModel: 'mannequin' | 'user';
  offlineReadyVersion: string | null;
  offlineTested: boolean;
  persistentStorageGranted: boolean;
}
