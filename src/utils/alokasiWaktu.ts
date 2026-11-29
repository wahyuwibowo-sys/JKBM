import { JadwalMengajar } from '../types';

export const JAM_KE_OPTIONS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;

export function parseJamKeSelection(input?: string | null): number[] {
  if (!input) return [];
  // Remove parenthetical clock time like "(07.00 - 09.45)" so clock digits don't get parsed as jam ke
  const cleaned = input.replace(/\([^)]*\)/g, ' ').trim();
  if (!cleaned) return [];

  const result = new Set<number>();
  const rangeRegex = /(\d{1,2})\s*(?:-|s\.?d\.?|sampai)\s*(\d{1,2})/gi;
  let consumed = cleaned;

  let match: RegExpExecArray | null;
  while ((match = rangeRegex.exec(cleaned)) !== null) {
    const start = Number(match[1]);
    const end = Number(match[2]);
    if (Number.isFinite(start) && Number.isFinite(end)) {
      const low = Math.max(1, Math.min(start, end));
      const high = Math.min(10, Math.max(start, end));
      for (let i = low; i <= high; i++) {
        result.add(i);
      }
    }
    consumed = consumed.replace(match[0], ' ');
  }

  const singleMatches = consumed.match(/\d{1,2}/g) || [];
  for (const token of singleMatches) {
    const num = Number(token);
    if (Number.isFinite(num) && num >= 1 && num <= 10) {
      result.add(num);
    }
  }

  return Array.from(result).sort((a, b) => a - b);
}

export function formatAlokasiWaktu(selectedHours: number[]): string {
  const uniqueSorted = Array.from(
    new Set(selectedHours.filter((n) => Number.isInteger(n) && n >= 1 && n <= 10))
  ).sort((a, b) => a - b);

  if (uniqueSorted.length === 0) return '';

  const parts: string[] = [];
  let rangeStart = uniqueSorted[0];
  let rangeEnd = uniqueSorted[0];

  for (let i = 1; i < uniqueSorted.length; i++) {
    const current = uniqueSorted[i];
    if (current === rangeEnd + 1) {
      rangeEnd = current;
    } else {
      parts.push(rangeStart === rangeEnd ? `${rangeStart}` : `${rangeStart}-${rangeEnd}`);
      rangeStart = current;
      rangeEnd = current;
    }
  }
  parts.push(rangeStart === rangeEnd ? `${rangeStart}` : `${rangeStart}-${rangeEnd}`);

  return `Jam ke ${parts.join(', ')}`;
}

export function resolveAlokasiWaktuLabel(
  alokasiWaktu?: string | null,
  jadwalId?: string,
  jadwalList?: JadwalMengajar[]
): string {
  const direct = (alokasiWaktu || '').trim();
  if (direct) {
    const parsed = parseJamKeSelection(direct);
    if (parsed.length > 0) {
      return formatAlokasiWaktu(parsed);
    }
    return direct;
  }

  if (jadwalId && jadwalList && jadwalList.length > 0) {
    const jadwal = jadwalList.find((j) => j.id === jadwalId);
    if (jadwal?.jam_ke) {
      const parsed = parseJamKeSelection(jadwal.jam_ke);
      if (parsed.length > 0) {
        return formatAlokasiWaktu(parsed);
      }
    }
  }

  return '';
}
