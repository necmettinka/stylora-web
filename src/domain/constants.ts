import type {
  ColorName,
  PatternName,
  SeasonName,
  StyleName,
  WardrobeCategory,
  ZoneType,
  ModelProfile,
} from './types';

export const CATEGORIES: WardrobeCategory[] = [
  'Üst giyim',
  'Alt giyim',
  'Elbise / Tulum',
  'Dış giyim',
  'Ayakkabı',
  'Çanta',
  'Takı',
  'Aksesuar',
  'Ev giyim',
  'Diğer',
];

export const COLORS: ColorName[] = [
  'Siyah',
  'Beyaz',
  'Gri',
  'Bej',
  'Kahverengi',
  'Lacivert',
  'Mavi',
  'Yeşil',
  'Kırmızı',
  'Pembe',
  'Mor',
  'Sarı',
  'Turuncu',
  'Çok renkli',
];

export const COLOR_SWATCHES: Record<ColorName, string> = {
  Siyah: '#1F1B1C',
  Beyaz: '#FAF7F4',
  Gri: '#8E888A',
  Bej: '#D9C8B4',
  Kahverengi: '#704B34',
  Lacivert: '#1F2F4D',
  Mavi: '#4A7BA6',
  Yeşil: '#3D6E52',
  Kırmızı: '#A62834',
  Pembe: '#D97B93',
  Mor: '#6B487A',
  Sarı: '#DEC259',
  Turuncu: '#D4733B',
  'Çok renkli': 'linear-gradient(135deg, #A62834 0%, #DEC259 35%, #4A7BA6 70%, #3D6E52 100%)',
};

export const SEASONS: SeasonName[] = ['Tümü', 'İlkbahar', 'Yaz', 'Sonbahar', 'Kış'];
export const STYLES: StyleName[] = ['Günlük', 'Ofis', 'Şık', 'Sportif', 'Klasik'];
export const PATTERNS: PatternName[] = ['Düz', 'Çizgili', 'Ekose', 'Çiçekli', 'Desenli'];
export const ZONE_TYPES: ZoneType[] = ['Raf', 'Çekmece', 'Askı', 'Kutu', 'Diğer'];

export const NEUTRAL_COLORS = new Set<ColorName>([
  'Siyah',
  'Beyaz',
  'Gri',
  'Bej',
  'Kahverengi',
  'Lacivert',
]);

export const HARMONIOUS_COLOR_PAIRS: ReadonlyArray<[ColorName, ColorName]> = [
  ['Mavi', 'Turuncu'],
  ['Mavi', 'Yeşil'],
  ['Kırmızı', 'Pembe'],
  ['Yeşil', 'Sarı'],
  ['Mor', 'Pembe'],
  ['Mor', 'Sarı'],
];

/**
 * Varsayılan vitrin mankeni (832x1248, public/assets/brand/mannequin.png)
 * Piksel ölçümüyle kalibre edilmiş eklem ve siluet profili.
 */
export const DEFAULT_MANNEQUIN_PROFILE: ModelProfile = {
  id: 'mannequin',
  label: 'Vitrin Mankeni',
  sourceBlobId: null,
  cutoutBlobId: null,
  useCutout: true,
  width: 832,
  height: 1248,
  cropOffset: {
    left: 0,
    top: 0,
    width: 832,
    height: 1248,
    sourceWidth: 832,
    sourceHeight: 1248,
  },
  landmarks: {
    nose: { x: 0.50, y: 0.115, score: 0.99 },
    leftShoulder: { x: 0.395, y: 0.210, score: 0.99 },
    rightShoulder: { x: 0.605, y: 0.210, score: 0.99 },
    leftElbow: { x: 0.335, y: 0.365, score: 0.97 },
    rightElbow: { x: 0.665, y: 0.365, score: 0.97 },
    leftWrist: { x: 0.320, y: 0.520, score: 0.95 },
    rightWrist: { x: 0.680, y: 0.520, score: 0.95 },
    leftHip: { x: 0.418, y: 0.505, score: 0.99 },
    rightHip: { x: 0.582, y: 0.505, score: 0.99 },
    leftKnee: { x: 0.432, y: 0.715, score: 0.98 },
    rightKnee: { x: 0.568, y: 0.715, score: 0.98 },
    leftAnkle: { x: 0.442, y: 0.905, score: 0.99 },
    rightAnkle: { x: 0.558, y: 0.905, score: 0.99 },
    confidence: 0.99,
    manualVerified: true,
  },
  silhouette: {
    shoulderOuterWidth: 0.275,
    chestWidth: 0.232,
    waistWidth: 0.195,
    hipWidth: 0.258,
    torsoCenterX: 0.50,
    rowWidths: [
      0.119, 0.085, 0.275, 0.245, 0.232, 0.215, 0.198, 0.195,
      0.212, 0.238, 0.258, 0.246, 0.220, 0.185, 0.155, 0.130, 0.115,
    ],
    rowCenters: new Array(17).fill(0.50),
    fromMask: true,
  },
  updatedAt: 0,
};
