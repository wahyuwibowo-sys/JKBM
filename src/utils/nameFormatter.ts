/**
 * Helper pemformatan nama & gelar akademis agar tidak pernah terjadi duplikasi gelar
 * seperti "Arni Sulistyowati, S.Pd., M.Pd, S.Pd., M.Pd".
 */

function normalizeToken(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/**
 * Menghapus segmen gelar yang terduplikasi di dalam string nama lengkap.
 * Contoh:
 * - "Arni Sulistyowati, S.Pd., M.Pd, S.Pd., M.Pd" -> "Arni Sulistyowati, S.Pd., M.Pd"
 * - "Ahmad Heru Wahyu Wibowo, S.Pd, S.Pd." -> "Ahmad Heru Wahyu Wibowo, S.Pd"
 */
export function cleanDuplicateGelar(fullName?: string | null): string {
  if (!fullName) return '';
  const trimmed = fullName
    .replace(/\s+/g, ' ')
    .replace(/\s*,\s*/g, ', ')
    .replace(/(,\s*){2,}/g, ', ')
    .replace(/^[,\s]+|[,\s]+$/g, '')
    .trim();
  if (!trimmed) return '';

  const parts = trimmed
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length <= 1) return trimmed;

  const baseName = parts[0];
  const seenDegrees = new Set<string>();

  // Tangkap pola gelar yang mungkin menempel di bagian akhir nama depan (tanpa koma),
  // misal "Ahmad In'amul Mujib S.Pd." diikuti segmen ", M.Pd." atau ", S.Pd., M.Pd."
  const inlineDegreeMatches = baseName.match(/\b[A-Za-z]{1,4}\.[A-Za-z0-9.\-]*\.?/g) || [];
  for (const deg of inlineDegreeMatches) {
    const norm = normalizeToken(deg);
    if (norm.length >= 2) {
      seenDegrees.add(norm);
    }
  }

  const dedupedSegments: string[] = [baseName];
  for (let i = 1; i < parts.length; i++) {
    const seg = parts[i];
    const normSeg = normalizeToken(seg);
    if (!normSeg || seenDegrees.has(normSeg)) {
      continue;
    }
    seenDegrees.add(normSeg);
    dedupedSegments.push(seg);
  }

  return dedupedSegments.join(', ');
}

/**
 * Menggabungkan nama dan gelar tanpa menduplikasi gelar yang sudah ada di dalam `nama`.
 */
export function formatNamaDenganGelar(nama?: string | null, gelar?: string | null): string {
  const cleanNama = cleanDuplicateGelar(nama);
  if (!cleanNama) return '';
  if (!gelar || !gelar.trim()) return cleanNama;

  const cleanGelar = cleanDuplicateGelar(gelar);
  if (!cleanGelar) return cleanNama;

  const normNama = normalizeToken(cleanNama);
  const normGelar = normalizeToken(cleanGelar);
  if (normGelar && normNama.includes(normGelar)) {
    return cleanNama;
  }

  const gelarParts = cleanGelar
    .split(',')
    .map((g) => g.trim())
    .filter(Boolean);

  const missingParts = gelarParts.filter((part) => {
    const normPart = normalizeToken(part);
    return normPart.length > 0 && !normNama.includes(normPart);
  });

  if (missingParts.length === 0) return cleanNama;
  return cleanDuplicateGelar(`${cleanNama}, ${missingParts.join(', ')}`);
}
