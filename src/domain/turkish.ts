import type { Closet, ClosetZone, Garment } from './types';

const TR_CHAR_MAP: Record<string, string> = {
  ç: 'c',
  ğ: 'g',
  ı: 'i',
  İ: 'i',
  I: 'i',
  ö: 'o',
  ş: 's',
  ü: 'u',
  â: 'a',
  î: 'i',
  û: 'u',
};

/**
 * Türkçe I/İ/ı/i ve aksan farklarını tolere eden arama normalizasyonu.
 * Örn: "İpek Gömlek Çekmece" -> "ipek gomlek cekmece"
 */
export function normalizeTurkishSearch(input: string): string {
  const lowered = input.toLocaleLowerCase('tr-TR');
  let out = '';
  for (const ch of lowered) {
    out += TR_CHAR_MAP[ch] ?? ch;
  }
  return out
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Kelime sırasından bağımsız çok kelimeli eşleştirme.
 * "cekmece ipek" sorgusu bir çekmecedeki İpek Gömlek'i bulur.
 */
export function matchesTurkishQuery(
  query: string,
  garment: Garment,
  closetMap: Map<string, Closet>,
  zoneMap: Map<string, ClosetZone>
): boolean {
  const normQuery = normalizeTurkishSearch(query);
  if (!normQuery) return true;
  const tokens = normQuery.split(' ').filter(Boolean);
  if (tokens.length === 0) return true;

  const closetName = garment.closetId ? closetMap.get(garment.closetId)?.name ?? '' : '';
  const zoneName = garment.zoneId ? zoneMap.get(garment.zoneId)?.name ?? '' : '';
  const zoneType = garment.zoneId ? zoneMap.get(garment.zoneId)?.type ?? '' : '';

  const haystack = normalizeTurkishSearch(
    [
      garment.name,
      garment.category,
      garment.subCategory,
      garment.pattern,
      garment.color,
      garment.season,
      garment.style,
      closetName,
      zoneName,
      zoneType,
    ].join(' ')
  );

  return tokens.every((t) => haystack.includes(t));
}

const trCollator = new Intl.Collator('tr-TR', { sensitivity: 'base', numeric: true });

export function compareTurkishAlpha(a: string, b: string): number {
  return trCollator.compare(a, b);
}

export function formatLocationPath(
  closetId: string | null,
  zoneId: string | null,
  closetMap: Map<string, Closet>,
  zoneMap: Map<string, ClosetZone>
): string {
  if (!closetId) return 'Konumsuz';
  const closet = closetMap.get(closetId);
  if (!closet) return 'Konumsuz';
  if (!zoneId) return closet.name;
  const zone = zoneMap.get(zoneId);
  if (!zone) return closet.name;
  return `${closet.name} › ${zone.name}`;
}
