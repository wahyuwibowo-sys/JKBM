import * as XLSX from 'xlsx';
import {
  AppConfig,
  Guru,
  JadwalMengajar,
  KelasItem,
  KurikulumCPTP,
  MapelItem,
  User,
  UserRole,
} from '../types';
import { StorageService } from '../services/storageService';
import { cleanDuplicateGelar } from './nameFormatter';
import { generateATPFromTP } from './narrativeGenerator';

export type ImportSection = 'guru' | 'mapel' | 'kelas' | 'jadwal' | 'cptp' | 'sekolah';
export type ImportMode = 'upsert' | 'append';

export interface ParsedGuruImport {
  kode_guru: number;
  nama: string;
  gelar: string;
  nip: string;
  email: string;
  role: UserRole;
  mapel_diampu: string[];
  jurusan: string[];
  password?: string;
  _providedFields?: string[];
}

export interface ParsedSekolahImport {
  sekolah: string;
  kepala_sekolah: string;
  nip_kepala_sekolah: string;
  tahun_ajaran: string;
  semester: string;
}

export interface MasterImportError {
  row: number;
  message: string;
}

export interface MasterImportResult<T = Record<string, unknown>> {
  validRows: T[];
  errors: MasterImportError[];
  totalRows: number;
  fileName: string;
}

export interface MasterImportContext {
  teachers: Guru[];
  users: User[];
  mapelList: MapelItem[];
  kelasList: KelasItem[];
  jadwalList: JadwalMengajar[];
  cptpList: KurikulumCPTP[];
  config: AppConfig;
}

export interface TemplateMeta {
  title: string;
  fileBaseName: string;
  sheetName: string;
  headers: string[];
  description: string;
  guideRows: Array<[string, string, string, string]>;
}

const VALID_ROLES = new Set<UserRole>(['guru', 'kepsek', 'admin']);
const VALID_KELOMPOK = new Set<NonNullable<MapelItem['kelompok']>>(['Umum', 'Kejuruan', 'Bimbingan']);
const VALID_FASE = new Set<'E' | 'F' | 'E/F'>(['E', 'F', 'E/F']);
const VALID_JURUSAN = new Set<KelasItem['jurusan']>(['TKR', 'TKJ', 'APHPi', 'TITL']);
const VALID_TINGKAT = new Set<KelasItem['tingkat']>(['X', 'XI', 'XII']);
const VALID_HARI = new Set<JadwalMengajar['hari']>(['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat']);

export const TEMPLATE_META: Record<ImportSection, TemplateMeta> = {
  guru: {
    title: 'Data Guru & Akun',
    fileBaseName: 'Template_Guru_Akun',
    sheetName: 'Data Guru',
    headers: ['kode_guru', 'nama', 'gelar', 'nip', 'email', 'role', 'mapel_diampu', 'jurusan', 'password'],
    description: 'Impor massal dewan guru sekaligus akun login. Pisahkan banyak mapel/jurusan dengan koma (,).',
    guideRows: [
      ['kode_guru', 'Opsional', 'Angka 1 - 99', 'Nomor urut guru. Jika kosong otomatis melanjutkan nomor terakhir.'],
      ['nama', 'Wajib', 'Teks tanpa gelar', 'Nama lengkap guru tanpa gelar akademik (gelar ditulis di kolom gelar).'],
      ['gelar', 'Opsional', 'Contoh: S.Pd., M.Pd.', 'Gelar akademik guru (mis. S.Pd, S.Kom, Gr.).'],
      ['nip', 'Opsional', 'Angka NIP atau -', 'Spasi, titik, atau strip dibersihkan otomatis. Isi "-" jika non-ASN.'],
      ['email', 'Opsional', 'Format email', 'Jika kosong dibuat otomatis @smkn1sidayu.sch.id.'],
      ['role', 'Opsional', 'guru / kepsek / admin', 'Hak akses akun. Default: guru.'],
      ['mapel_diampu', 'Opsional', 'Pisahkan koma', 'Kode mata pelajaran, contoh: INF,MPKK.'],
      ['jurusan', 'Opsional', 'Pisahkan koma', 'Contoh: TKJ,TKR atau Semua. Default: Semua.'],
      ['password', 'Opsional', 'Min. 6 karakter', 'Kosongkan jika tidak ingin mengubah kata sandi akun yang sudah ada.'],
    ],
  },
  mapel: {
    title: 'Mata Pelajaran',
    fileBaseName: 'Template_Mata_Pelajaran',
    sheetName: 'Data Mapel',
    headers: ['kode', 'nama', 'kelompok', 'jurusan', 'fase'],
    description: 'Impor daftar mata pelajaran beserta kode, kelompok, jurusan, dan fase kurikulum.',
    guideRows: [
      ['kode', 'Wajib', 'Huruf kapital singkat', 'Kode unik mata pelajaran (mis. INF, MPKK, KKA). Otomatis kapital.'],
      ['nama', 'Wajib', 'Teks', 'Nama lengkap mata pelajaran.'],
      ['kelompok', 'Opsional', 'Umum / Kejuruan / Bimbingan', 'Kelompok mata pelajaran. Default: Kejuruan.'],
      ['jurusan', 'Opsional', 'TKJ / TKR / APHPi / TITL / Semua', 'Kompetensi keahlian terkait. Default: Semua.'],
      ['fase', 'Opsional', 'E / F / E/F', 'Fase Kurikulum Merdeka. Default: E/F.'],
    ],
  },
  kelas: {
    title: 'Data Kelas',
    fileBaseName: 'Template_Kelas',
    sheetName: 'Data Kelas',
    headers: ['id', 'nama', 'jurusan', 'tingkat', 'jumlah_siswa'],
    description: 'Impor data rombongan belajar/kelas beserta jurusan, tingkat, dan jumlah siswa.',
    guideRows: [
      ['id', 'Opsional', 'Contoh: CLS-X-TKJ-1', 'Jika kosong otomatis dibuat dari nama kelas.'],
      ['nama', 'Wajib', 'Contoh: X TKJ 1', 'Nama rombongan belajar (otomatis huruf kapital).'],
      ['jurusan', 'Opsional', 'TKJ / TKR / APHPi / TITL', 'Jika kosong dideteksi dari nama kelas. Default: TKJ.'],
      ['tingkat', 'Opsional', 'X / XI / XII', 'Jika kosong dideteksi dari awalan nama kelas. Default: X.'],
      ['jumlah_siswa', 'Opsional', 'Angka positif', 'Jumlah peserta didik dalam kelas. Default: 36.'],
    ],
  },
  jadwal: {
    title: 'Jadwal Mengajar',
    fileBaseName: 'Template_Jadwal_Mengajar',
    sheetName: 'Data Jadwal',
    headers: ['id', 'guru_nip', 'guru_nama', 'hari', 'jam_ke', 'kelas', 'mapel_kode', 'mapel_nama', 'materi_pokok', 'cp', 'tp', 'atp'],
    description: 'Impor jadwal mengajar guru. Nama guru, kode mapel, dan CP/TP otomatis dicocokkan dengan data master.',
    guideRows: [
      ['id', 'Opsional', 'Contoh: JDW-01', 'Biarkan kosong untuk jadwal baru atau isi ID lama untuk memperbarui.'],
      ['guru_nip', 'Disarankan', 'NIP guru atau kode', 'Cocokkan guru berdasarkan NIP. Bisa juga pakai kolom guru_nama.'],
      ['guru_nama', 'Opsional', 'Nama guru', 'Digunakan jika guru_nip kosong atau tidak ditemukan.'],
      ['hari', 'Wajib', 'Senin s.d. Jumat', 'Hari pelaksanaan KBM.'],
      ['jam_ke', 'Wajib', 'Contoh: Jam 1-4 (07.00 - 09.40)', 'Alokasi jam pelajaran dan waktu.'],
      ['kelas', 'Wajib', 'Contoh: X TKJ 1', 'Nama kelas yang diajar.'],
      ['mapel_kode', 'Wajib*', 'Kode mapel (mis. INF)', 'Kode mapel. Wajib jika mapel_nama kosong.'],
      ['mapel_nama', 'Opsional', 'Nama mapel', 'Otomatis terisi dari master mapel jika mapel_kode cocok.'],
      ['materi_pokok', 'Opsional', 'Teks', 'Materi pokok default untuk jadwal ini.'],
      ['cp / tp / atp', 'Opsional', 'Teks', 'Jika kosong otomatis dicari dari Bank CP/TP mapel terkait.'],
    ],
  },
  cptp: {
    title: 'Bank CP, TP & Materi',
    fileBaseName: 'Template_Bank_CPTP_Materi',
    sheetName: 'Data CPTP',
    headers: ['id', 'mapel_kode', 'fase', 'elemen', 'materi_pokok', 'cp', 'tp', 'atp'],
    description: 'Impor massal Bank CP, TP, Materi Pokok, dan ATP. Data awal tetap aman dan data baru otomatis ditambahkan (sinkron ke cloud).',
    guideRows: [
      ['id', 'Opsional', 'Huruf/angka/-/_', 'Biarkan kosong agar ID unik dibuat otomatis tanpa menimpa data awal.'],
      ['mapel_kode', 'Wajib', 'Kode mapel (mis. INF)', 'Kode mata pelajaran terkait. Otomatis huruf kapital.'],
      ['fase', 'Opsional', 'E / F / E/F', 'Fase Kurikulum Merdeka. Default: F.'],
      ['elemen', 'Opsional', 'Maks. 300 karakter', 'Elemen capaian pembelajaran.'],
      ['materi_pokok', 'Disarankan', 'Maks. 1000 karakter', 'Minimal salah satu dari materi_pokok, cp, atau tp wajib diisi.'],
      ['cp', 'Disarankan', 'Maks. 4000 karakter', 'Uraian Capaian Pembelajaran.'],
      ['tp', 'Disarankan', 'Maks. 4000 karakter', 'Uraian Tujuan Pembelajaran.'],
      ['atp', 'Opsional', 'Maks. 4000 karakter', 'Jika kosong akan disusun otomatis dari TP.'],
    ],
  },
  sekolah: {
    title: 'Identitas Sekolah & Kepsek',
    fileBaseName: 'Template_Identitas_Sekolah',
    sheetName: 'Identitas Sekolah',
    headers: ['sekolah', 'kepala_sekolah', 'nip_kepala_sekolah', 'tahun_ajaran', 'semester'],
    description: 'Perbarui identitas resmi sekolah dan kepala sekolah melalui file Excel/CSV (menggunakan baris pertama data).',
    guideRows: [
      ['sekolah', 'Wajib', 'Teks', 'Nama resmi sekolah untuk kop surat & laporan PDF.'],
      ['kepala_sekolah', 'Wajib', 'Nama lengkap + gelar', 'Gelar ganda akan dirapikan otomatis.'],
      ['nip_kepala_sekolah', 'Wajib', 'Angka tanpa spasi', 'Spasi/strip dibersihkan otomatis.'],
      ['tahun_ajaran', 'Opsional', 'Contoh: 2026/2027', 'Tahun ajaran aktif. Default: nilai saat ini.'],
      ['semester', 'Opsional', 'Ganjil / Genap', 'Semester aktif. Default: Ganjil.'],
    ],
  },
};

function clampStr(value: string, maxLen: number): string {
  const s = value.trim();
  return s.length > maxLen ? s.slice(0, maxLen) : s;
}

function normalizeHeader(h: string): string {
  return String(h || '')
    .toLowerCase()
    .replace(/^\uFEFF/, '')
    .replace(/[^a-z0-9]/g, '');
}

function pickValue(row: Record<string, unknown>, aliases: string[]): string {
  const normalizedMap = new Map<string, unknown>();
  for (const [k, v] of Object.entries(row)) {
    normalizedMap.set(normalizeHeader(k), v);
  }
  for (const alias of aliases) {
    const val = normalizedMap.get(normalizeHeader(alias));
    if (val !== undefined && val !== null) {
      const str = String(val).trim();
      if (str !== '') return str;
    }
  }
  return '';
}

function splitList(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(/[,;|]/)
        .map((s) => s.trim())
        .filter(Boolean)
    )
  );
}

function detectJurusan(namaKelas: string, fallback: KelasItem['jurusan'] = 'TKJ'): KelasItem['jurusan'] {
  const upper = namaKelas.toUpperCase();
  if (upper.includes('APHPI') || upper.includes('APHP')) return 'APHPi';
  if (upper.includes('TITL')) return 'TITL';
  if (upper.includes('TKR')) return 'TKR';
  if (upper.includes('TKJ')) return 'TKJ';
  return fallback;
}

function detectTingkat(namaKelas: string, fallback: KelasItem['tingkat'] = 'X'): KelasItem['tingkat'] {
  const upper = namaKelas.toUpperCase().trim();
  if (upper.startsWith('XII ') || upper.startsWith('XII-') || upper === 'XII') return 'XII';
  if (upper.startsWith('XI ') || upper.startsWith('XI-') || upper === 'XI') return 'XI';
  if (upper.startsWith('X ') || upper.startsWith('X-') || upper === 'X') return 'X';
  return fallback;
}

function normalizeHari(raw: string): JadwalMengajar['hari'] | null {
  const lower = raw.trim().toLowerCase();
  const map: Record<string, JadwalMengajar['hari']> = {
    senin: 'Senin',
    selasa: 'Selasa',
    rabu: 'Rabu',
    kamis: 'Kamis',
    jumat: 'Jumat',
    "jum'at": 'Jumat',
  };
  return map[lower] || null;
}

function normalizeKelompok(raw: string): NonNullable<MapelItem['kelompok']> {
  const lower = raw.trim().toLowerCase();
  if (lower.includes('umum')) return 'Umum';
  if (lower.includes('bimbing') || lower === 'bk') return 'Bimbingan';
  if (lower.includes('kejuruan') || lower.includes('produktif')) return 'Kejuruan';
  return 'Kejuruan';
}

function normalizeFase(raw: string, fallback: 'E' | 'F' | 'E/F' = 'F'): 'E' | 'F' | 'E/F' {
  const upper = raw.trim().toUpperCase().replace(/\s+/g, '');
  if (upper === 'E/F' || upper === 'EF' || upper === 'E-F' || upper === 'SEMUA') return 'E/F';
  if (upper === 'E' || upper === 'FASEE') return 'E';
  if (upper === 'F' || upper === 'FASEF') return 'F';
  return VALID_FASE.has(upper as 'E' | 'F' | 'E/F') ? (upper as 'E' | 'F' | 'E/F') : fallback;
}

function getSampleRows(section: ImportSection, ctx: MasterImportContext): Array<Record<string, unknown>> {
  const firstMapel = ctx.mapelList[0]?.kode || 'INF';
  const secondMapel = ctx.mapelList[1]?.kode || 'MPKK';
  const firstKelas = ctx.kelasList[0]?.nama || 'X TKJ 1';
  const firstGuru = ctx.teachers[0];

  switch (section) {
    case 'guru':
      return [
        {
          kode_guru: (ctx.teachers.length > 0 ? Math.max(...ctx.teachers.map((t) => t.kode_guru || 0)) + 1 : 1),
          nama: 'Budi Santoso',
          gelar: 'S.Pd., M.Pd.',
          nip: '198501012022211001',
          email: 'budi.santoso@smkn1sidayu.sch.id',
          role: 'guru',
          mapel_diampu: `${firstMapel},${secondMapel}`,
          jurusan: 'TKJ',
          password: '',
        },
        {
          kode_guru: (ctx.teachers.length > 0 ? Math.max(...ctx.teachers.map((t) => t.kode_guru || 0)) + 2 : 2),
          nama: 'Siti Aminah',
          gelar: 'S.Kom.',
          nip: '-',
          email: 'siti.aminah@smkn1sidayu.sch.id',
          role: 'guru',
          mapel_diampu: firstMapel,
          jurusan: 'Semua',
          password: '',
        },
      ];
    case 'mapel':
      return [
        { kode: 'KKA', nama: 'Koding dan Kecerdasan Artifisial', kelompok: 'Kejuruan', jurusan: 'TKJ', fase: 'E' },
        { kode: 'BIND', nama: 'Bahasa Indonesia', kelompok: 'Umum', jurusan: 'Semua', fase: 'E/F' },
      ];
    case 'kelas':
      return [
        { id: 'CLS-X-TKJ-3', nama: 'X TKJ 3', jurusan: 'TKJ', tingkat: 'X', jumlah_siswa: 36 },
        { id: 'CLS-XI-TKR-2', nama: 'XI TKR 2', jurusan: 'TKR', tingkat: 'XI', jumlah_siswa: 34 },
      ];
    case 'jadwal':
      return [
        {
          id: '',
          guru_nip: firstGuru?.nip || '198501012022211001',
          guru_nama: firstGuru?.nama || 'Nama Guru',
          hari: 'Senin',
          jam_ke: 'Jam 1 - 4 (07.00 - 09.40)',
          kelas: firstKelas,
          mapel_kode: firstMapel,
          mapel_nama: ctx.mapelList[0]?.nama || 'Informatika',
          materi_pokok: 'Pengenalan Jaringan Komputer',
          cp: '',
          tp: '',
          atp: '',
        },
      ];
    case 'cptp':
      return [
        {
          id: '',
          mapel_kode: firstMapel,
          fase: 'F',
          elemen: 'Perencanaan & Pengalamatan Jaringan',
          materi_pokok: 'Konfigurasi VLAN dan Trunking pada Switch',
          cp: 'Peserta didik mampu merencanakan topologi dan pengalamatan jaringan sesuai kebutuhan.',
          tp: '1. Menjelaskan konsep VLAN. 2. Mengkonfigurasi VLAN dan trunking pada switch manageable.',
          atp: '',
        },
      ];
    case 'sekolah':
      return [
        {
          sekolah: ctx.config.sekolah || 'SMKN 1 Sidayu Gresik',
          kepala_sekolah: cleanDuplicateGelar(ctx.config.kepala_sekolah || 'Arni Sulistyowati, S.Pd., M.Pd'),
          nip_kepala_sekolah: StorageService.cleanNip(ctx.config.nip_kepala_sekolah || '197208311997022004'),
          tahun_ajaran: ctx.config.tahun_ajaran || '2026/2027',
          semester: ctx.config.semester || 'Ganjil',
        },
      ];
  }
}

function getExportRows(section: ImportSection, ctx: MasterImportContext): Array<Record<string, unknown>> {
  switch (section) {
    case 'guru':
      return ctx.teachers.map((g) => {
        const cleanGNip = StorageService.cleanNip(g.nip);
        const linkedUser = ctx.users.find(
          (u) =>
            (g.kode_guru != null && u.kode_guru === g.kode_guru) ||
            (cleanGNip !== '-' && StorageService.cleanNip(u.nip) === cleanGNip)
        );
        return {
          kode_guru: g.kode_guru,
          nama: g.nama,
          gelar: g.gelar || linkedUser?.gelar || '',
          nip: cleanGNip,
          email: g.email || linkedUser?.email || '',
          role: linkedUser?.role || 'guru',
          mapel_diampu: (g.mapel_diampu || []).join(','),
          jurusan: (g.jurusan || ['Semua']).join(','),
          password: '',
        };
      });
    case 'mapel':
      return ctx.mapelList.map((m) => ({
        kode: m.kode,
        nama: m.nama,
        kelompok: m.kelompok || 'Kejuruan',
        jurusan: m.jurusan || 'Semua',
        fase: m.fase || 'E/F',
      }));
    case 'kelas':
      return ctx.kelasList.map((k) => ({
        id: k.id,
        nama: k.nama,
        jurusan: k.jurusan,
        tingkat: k.tingkat,
        jumlah_siswa: k.jumlah_siswa,
      }));
    case 'jadwal':
      return ctx.jadwalList.map((j) => ({
        id: j.id,
        guru_nip: StorageService.cleanNip(j.guru_nip),
        guru_nama: j.guru_nama,
        hari: j.hari,
        jam_ke: j.jam_ke,
        kelas: j.kelas,
        mapel_kode: j.mapel_kode,
        mapel_nama: j.mapel_nama,
        materi_pokok: j.materi_pokok || '',
        cp: j.cp || '',
        tp: j.tp || '',
        atp: j.atp || '',
      }));
    case 'cptp':
      return ctx.cptpList.map((c) => ({
        id: c.id,
        mapel_kode: c.mapel_kode,
        fase: c.fase,
        elemen: c.elemen || '',
        materi_pokok: c.materi_pokok || '',
        cp: c.cp || '',
        tp: c.tp || '',
        atp: c.atp || '',
      }));
    case 'sekolah':
      return getSampleRows('sekolah', ctx);
  }
}

export function downloadMasterTemplate(
  section: ImportSection,
  ctx: MasterImportContext,
  exportExisting = false
): void {
  const meta = TEMPLATE_META[section];
  const rows = exportExisting ? getExportRows(section, ctx) : getSampleRows(section, ctx);
  const workbook = XLSX.utils.book_new();

  const dataSheet = XLSX.utils.json_to_sheet(rows, { header: meta.headers });
  dataSheet['!cols'] = meta.headers.map((header) => ({
    wch:
      header === 'cp' || header === 'tp' || header === 'atp'
        ? 44
        : header === 'materi_pokok' || header === 'elemen' || header === 'nama' || header === 'email'
        ? 30
        : header === 'nip' || header === 'nip_kepala_sekolah' || header === 'guru_nip' || header === 'jam_ke'
        ? 24
        : 16,
  }));
  // Keep NIP columns formatted as text so Excel does not turn 18-digit NIP into scientific notation
  const nipColIndices = meta.headers
    .map((h, idx) => (h.includes('nip') ? idx : -1))
    .filter((idx) => idx >= 0);
  if (nipColIndices.length > 0 && dataSheet['!ref']) {
    const range = XLSX.utils.decode_range(dataSheet['!ref']);
    for (let r = range.s.r + 1; r <= range.e.r; r++) {
      for (const c of nipColIndices) {
        const addr = XLSX.utils.encode_cell({ r, c });
        if (dataSheet[addr]) {
          dataSheet[addr].t = 's';
          dataSheet[addr].z = '@';
          dataSheet[addr].v = String(dataSheet[addr].v ?? '');
        }
      }
    }
  }
  XLSX.utils.book_append_sheet(workbook, dataSheet, meta.sheetName);

  const guideData = [
    ['Kolom', 'Status', 'Format / Pilihan Valid', 'Keterangan'],
    ...meta.guideRows,
  ];
  const guideSheet = XLSX.utils.aoa_to_sheet(guideData);
  guideSheet['!cols'] = [{ wch: 22 }, { wch: 14 }, { wch: 28 }, { wch: 56 }];
  XLSX.utils.book_append_sheet(workbook, guideSheet, 'Panduan');

  const suffix = exportExisting ? `Export_${new Date().toISOString().slice(0, 10)}` : 'Template';
  const fileName = exportExisting
    ? `${meta.fileBaseName.replace(/^Template_/, 'Data_')}_${suffix}.xlsx`
    : `${meta.fileBaseName}.xlsx`;

  XLSX.writeFile(workbook, fileName);
}

export async function parseUploadedMasterFile(
  file: File,
  section: ImportSection,
  ctx: MasterImportContext
): Promise<MasterImportResult> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array', raw: false, cellText: true });

  const preferredSheet = TEMPLATE_META[section].sheetName;
  const sheetName =
    workbook.SheetNames.find((name) => name.toLowerCase() === preferredSheet.toLowerCase()) ||
    workbook.SheetNames.find((name) => name.toLowerCase() !== 'panduan') ||
    workbook.SheetNames[0];

  if (!sheetName) {
    return {
      validRows: [],
      errors: [{ row: 1, message: 'File tidak memiliki sheet data yang dapat dibaca.' }],
      totalRows: 0,
      fileName: file.name,
    };
  }

  const sheet = workbook.Sheets[sheetName];
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
    defval: '',
    raw: false,
  });

  // Ignore completely empty rows
  const nonEmptyRows = rawRows
    .map((data, idx) => ({ data, excelRow: idx + 2 }))
    .filter(({ data }) => Object.values(data).some((v) => String(v ?? '').trim() !== ''));

  const validRows: Array<Record<string, unknown>> = [];
  const errors: MasterImportError[] = [];

  if (nonEmptyRows.length === 0) {
    return {
      validRows: [],
      errors: [{ row: 2, message: 'Tidak ada baris data ditemukan di dalam file. Gunakan template resmi.' }],
      totalRows: 0,
      fileName: file.name,
    };
  }

  let nextKodeGuru =
    ctx.teachers.length > 0 ? Math.max(...ctx.teachers.map((t) => Number(t.kode_guru) || 0)) + 1 : 1;

  for (const { data, excelRow } of nonEmptyRows) {
    try {
      if (section === 'guru') {
        const namaRaw = pickValue(data, ['nama', 'nama_guru', 'nama_lengkap', 'name']);
        if (!namaRaw) {
          errors.push({ row: excelRow, message: 'Kolom "nama" wajib diisi.' });
          continue;
        }
        const kodeRaw = pickValue(data, ['kode_guru', 'kode', 'no', 'nomor']);
        const parsedKode = Number(kodeRaw.replace(/[^0-9]/g, ''));
        const kode_guru = parsedKode > 0 ? parsedKode : nextKodeGuru++;
        if (parsedKode >= nextKodeGuru) nextKodeGuru = parsedKode + 1;

        const gelar = pickValue(data, ['gelar', 'gelar_akademik', 'title']);
        const nama = clampStr(cleanDuplicateGelar(namaRaw), 200);
        const nipRaw = pickValue(data, ['nip', 'nomor_induk_pegawai']);
        const nip = clampStr(StorageService.cleanNip(nipRaw), 32);
        const emailRaw = pickValue(data, ['email', 'surel']);
        const email =
          emailRaw ||
          `${nama.toLowerCase().replace(/[^a-z0-9]/g, '.').replace(/\.+/g, '.')}@smkn1sidayu.sch.id`;

        const roleRaw = pickValue(data, ['role', 'hak_akses', 'peran']).toLowerCase();
        const role: UserRole = VALID_ROLES.has(roleRaw as UserRole)
          ? (roleRaw as UserRole)
          : roleRaw.includes('kepsek') || roleRaw.includes('kepala')
          ? 'kepsek'
          : roleRaw.includes('admin')
          ? 'admin'
          : 'guru';

        const mapelRaw = pickValue(data, ['mapel_diampu', 'mapel', 'kode_mapel']);
        const mapel_diampu = splitList(mapelRaw).map((m) => m.toUpperCase());

        const jurusanRaw = pickValue(data, ['jurusan', 'kompetensi']);
        const jurusan = jurusanRaw ? splitList(jurusanRaw) : ['Semua'];

        const passwordRaw = pickValue(data, ['password', 'kata_sandi', 'sandi']);
        if (passwordRaw && passwordRaw.length < 6) {
          errors.push({ row: excelRow, message: 'Password minimal 6 karakter (atau kosongkan).' });
          continue;
        }

        const _providedFields: string[] = ['nama'];
        if (kodeRaw) _providedFields.push('kode_guru');
        if (gelar) _providedFields.push('gelar');
        if (nipRaw) _providedFields.push('nip');
        if (emailRaw) _providedFields.push('email');
        if (roleRaw) _providedFields.push('role');
        if (mapelRaw) _providedFields.push('mapel_diampu');
        if (jurusanRaw) _providedFields.push('jurusan');
        if (passwordRaw) _providedFields.push('password');

        const parsed: ParsedGuruImport = {
          kode_guru,
          nama,
          gelar,
          nip,
          email,
          role,
          mapel_diampu,
          jurusan,
          ...(passwordRaw ? { password: passwordRaw } : {}),
          _providedFields,
        };
        validRows.push(parsed as unknown as Record<string, unknown>);
      } else if (section === 'mapel') {
        const kodeRaw = pickValue(data, ['kode', 'kode_mapel', 'code']);
        const namaRaw = pickValue(data, ['nama', 'nama_mapel', 'mata_pelajaran', 'name']);
        if (!kodeRaw || !namaRaw) {
          errors.push({ row: excelRow, message: 'Kolom "kode" dan "nama" wajib diisi.' });
          continue;
        }
        const kelompokRaw = pickValue(data, ['kelompok', 'kategori', 'group']);
        const kelompok = kelompokRaw
          ? VALID_KELOMPOK.has(kelompokRaw as NonNullable<MapelItem['kelompok']>)
            ? (kelompokRaw as NonNullable<MapelItem['kelompok']>)
            : normalizeKelompok(kelompokRaw)
          : 'Kejuruan';
        const jurusan = pickValue(data, ['jurusan', 'kompetensi']) || 'Semua';
        const faseRaw = pickValue(data, ['fase', 'phase']);
        const fase = normalizeFase(faseRaw, 'E/F');

        const _providedFields: string[] = ['kode', 'nama'];
        if (kelompokRaw) _providedFields.push('kelompok');
        const jurusanRawMapel = pickValue(data, ['jurusan', 'kompetensi']);
        if (jurusanRawMapel) _providedFields.push('jurusan');
        if (faseRaw) _providedFields.push('fase');

        const parsed: MapelItem & { _providedFields?: string[] } = {
          kode: clampStr(kodeRaw.toUpperCase(), 32),
          nama: clampStr(namaRaw, 180),
          kelompok,
          jurusan,
          fase,
          _providedFields,
        };
        validRows.push(parsed as unknown as Record<string, unknown>);
      } else if (section === 'kelas') {
        const namaRaw = pickValue(data, ['nama', 'nama_kelas', 'kelas', 'rombel']);
        if (!namaRaw) {
          errors.push({ row: excelRow, message: 'Kolom "nama" kelas wajib diisi.' });
          continue;
        }
        const nama = namaRaw.toUpperCase().replace(/\s+/g, ' ').trim();
        const idRaw = pickValue(data, ['id', 'kode', 'kelas_id']);
        const id = idRaw
          ? idRaw.replace(/[^a-zA-Z0-9_\-]/g, '-')
          : `CLS-${nama.replace(/[^A-Z0-9]+/g, '-')}`;

        const jurusanRaw = pickValue(data, ['jurusan', 'kompetensi']);
        const matchedJurusan = Array.from(VALID_JURUSAN).find(
          (j) => j.toLowerCase() === jurusanRaw.toLowerCase()
        );
        const jurusan: KelasItem['jurusan'] = matchedJurusan || detectJurusan(nama);

        const tingkatRaw = pickValue(data, ['tingkat', 'level']).toUpperCase();
        const tingkat: KelasItem['tingkat'] = VALID_TINGKAT.has(tingkatRaw as KelasItem['tingkat'])
          ? (tingkatRaw as KelasItem['tingkat'])
          : detectTingkat(nama);

        const jumlahRaw = pickValue(data, ['jumlah_siswa', 'siswa', 'total_siswa', 'jumlah']);
        const jumlahNum = Number(jumlahRaw.replace(/[^0-9]/g, ''));
        const jumlah_siswa = jumlahNum > 0 ? jumlahNum : 36;

        const _providedFields: string[] = ['nama'];
        if (idRaw) _providedFields.push('id');
        if (jurusanRaw) _providedFields.push('jurusan');
        if (tingkatRaw) _providedFields.push('tingkat');
        if (jumlahRaw) _providedFields.push('jumlah_siswa');

        const parsed: KelasItem & { _providedFields?: string[] } = {
          id,
          nama,
          jurusan,
          tingkat,
          jumlah_siswa,
          _providedFields,
        };
        validRows.push(parsed as unknown as Record<string, unknown>);
      } else if (section === 'jadwal') {
        const hariRaw = pickValue(data, ['hari', 'day']);
        const hari = normalizeHari(hariRaw);
        if (!hari) {
          errors.push({ row: excelRow, message: 'Kolom "hari" harus Senin, Selasa, Rabu, Kamis, atau Jumat.' });
          continue;
        }

        const jam_ke = pickValue(data, ['jam_ke', 'jam', 'waktu', 'alokasi_waktu']);
        const kelas = pickValue(data, ['kelas', 'nama_kelas', 'rombel']).toUpperCase();
        const guruNipRaw = pickValue(data, ['guru_nip', 'nip', 'kode_guru']);
        const guruNamaRaw = pickValue(data, ['guru_nama', 'nama_guru', 'guru']);
        const mapelKodeRaw = pickValue(data, ['mapel_kode', 'kode_mapel', 'kode']).toUpperCase();
        const mapelNamaRaw = pickValue(data, ['mapel_nama', 'nama_mapel', 'mapel']);

        if (!jam_ke || !kelas) {
          errors.push({ row: excelRow, message: 'Kolom "jam_ke" dan "kelas" wajib diisi.' });
          continue;
        }
        if (!mapelKodeRaw && !mapelNamaRaw) {
          errors.push({ row: excelRow, message: 'Isi minimal "mapel_kode" atau "mapel_nama".' });
          continue;
        }
        if (!guruNipRaw && !guruNamaRaw) {
          errors.push({ row: excelRow, message: 'Isi minimal "guru_nip" atau "guru_nama".' });
          continue;
        }

        const cleanInputNip = guruNipRaw ? StorageService.cleanNip(guruNipRaw) : '';
        const matchedGuru = ctx.teachers.find(
          (t) =>
            (cleanInputNip && cleanInputNip !== '-' && StorageService.cleanNip(t.nip) === cleanInputNip) ||
            (guruNipRaw && String(t.kode_guru) === guruNipRaw.replace(/[^0-9]/g, '')) ||
            (guruNamaRaw && t.nama.toLowerCase().includes(guruNamaRaw.toLowerCase()))
        );

        const matchedMapel = ctx.mapelList.find(
          (m) =>
            (mapelKodeRaw && m.kode.toUpperCase() === mapelKodeRaw) ||
            (mapelNamaRaw && m.nama.toLowerCase().includes(mapelNamaRaw.toLowerCase()))
        );

        const resolvedMapelKode = matchedMapel?.kode || mapelKodeRaw || mapelNamaRaw.slice(0, 8).toUpperCase();
        const resolvedMapelNama = matchedMapel?.nama || mapelNamaRaw || resolvedMapelKode;

        const matchingCptp = ctx.cptpList.find(
          (c) => c.mapel_kode.toUpperCase() === resolvedMapelKode.toUpperCase()
        );

        const idRaw = pickValue(data, ['id', 'jadwal_id', 'kode']);
        const id = idRaw
          ? idRaw.replace(/[^a-zA-Z0-9_\-]/g, '-')
          : `JADWAL-${Date.now()}-${excelRow}`;

        const cp = pickValue(data, ['cp', 'capaian_pembelajaran']) || matchingCptp?.cp || '';
        const tp = pickValue(data, ['tp', 'tujuan_pembelajaran']) || matchingCptp?.tp || '';
        const atpRaw = pickValue(data, ['atp', 'alur_tujuan_pembelajaran']);
        const atp = atpRaw || matchingCptp?.atp || (tp ? generateATPFromTP(tp) : '');
        const materi_pokok =
          pickValue(data, ['materi_pokok', 'materi', 'topik']) || matchingCptp?.materi_pokok || '';

        const cpRaw = pickValue(data, ['cp', 'capaian_pembelajaran']);
        const tpRaw = pickValue(data, ['tp', 'tujuan_pembelajaran']);
        const materiRaw = pickValue(data, ['materi_pokok', 'materi', 'topik']);
        const _providedFields: string[] = ['hari', 'jam_ke', 'kelas'];
        if (idRaw) _providedFields.push('id');
        if (guruNipRaw) _providedFields.push('guru_nip');
        if (guruNamaRaw || matchedGuru) _providedFields.push('guru_nama');
        if (mapelKodeRaw || matchedMapel) _providedFields.push('mapel_kode');
        if (mapelNamaRaw || matchedMapel) _providedFields.push('mapel_nama');
        if (materiRaw) _providedFields.push('materi_pokok');
        if (cpRaw) _providedFields.push('cp');
        if (tpRaw) _providedFields.push('tp');
        if (atpRaw) _providedFields.push('atp');

        const parsed: JadwalMengajar & { _providedFields?: string[] } = {
          id,
          guru_nip: matchedGuru ? StorageService.cleanNip(matchedGuru.nip) : cleanInputNip || '-',
          guru_nama: matchedGuru?.nama || cleanDuplicateGelar(guruNamaRaw) || 'Guru Pengampu',
          hari,
          jam_ke,
          kelas,
          mapel_kode: resolvedMapelKode,
          mapel_nama: resolvedMapelNama,
          materi_pokok,
          cp,
          tp,
          atp,
          _providedFields,
        };
        validRows.push(parsed as unknown as Record<string, unknown>);
      } else if (section === 'cptp') {
        const mapelKodeRaw = pickValue(data, ['mapel_kode', 'kode_mapel', 'kode', 'mapel']);
        if (!mapelKodeRaw) {
          errors.push({ row: excelRow, message: 'Kolom "mapel_kode" wajib diisi.' });
          continue;
        }
        const materi_pokok = clampStr(pickValue(data, ['materi_pokok', 'materi', 'topik']), 1000);
        const cp = clampStr(pickValue(data, ['cp', 'capaian_pembelajaran']), 4000);
        const tp = clampStr(pickValue(data, ['tp', 'tujuan_pembelajaran']), 4000);
        if (!materi_pokok && !cp && !tp) {
          errors.push({
            row: excelRow,
            message: 'Isi minimal salah satu dari "materi_pokok", "cp", atau "tp".',
          });
          continue;
        }

        const matchedMapel = ctx.mapelList.find(
          (m) =>
            m.kode.toUpperCase() === mapelKodeRaw.toUpperCase() ||
            m.nama.toLowerCase() === mapelKodeRaw.toLowerCase()
        );
        const mapel_kode = clampStr((matchedMapel?.kode || mapelKodeRaw).toUpperCase(), 32);
        const fase = normalizeFase(pickValue(data, ['fase', 'phase']), 'F');
        const elemen = clampStr(pickValue(data, ['elemen', 'element']), 300);
        const atpRaw = pickValue(data, ['atp', 'alur_tujuan_pembelajaran']);
        const atp = clampStr(atpRaw || (tp ? generateATPFromTP(tp) : ''), 4000);

        const idRaw = pickValue(data, ['id', 'cptp_id', 'kode']);
        const sanitizedRawId = clampStr(idRaw.replace(/[^a-zA-Z0-9_\-]/g, '-'), 128);
        // Avoid legacy non-lampiran ID pattern (CPTP-01..CPTP-99) so imported items are never auto-purged
        const isLegacyPattern = /^CPTP-0?\d{1,2}$/i.test(sanitizedRawId);
        const safeUniqueId = `CPTP-IMP-${mapel_kode}-${Date.now()}-${excelRow}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
        const id = sanitizedRawId && !isLegacyPattern ? sanitizedRawId : safeUniqueId;

        const parsed: KurikulumCPTP = {
          id,
          mapel_kode,
          fase,
          elemen,
          materi_pokok,
          cp,
          tp,
          atp,
        };
        validRows.push(parsed as unknown as Record<string, unknown>);
      } else if (section === 'sekolah') {
        const sekolah = pickValue(data, ['sekolah', 'nama_sekolah', 'instansi']);
        const kepalaRaw = pickValue(data, ['kepala_sekolah', 'kepsek', 'nama_kepsek', 'nama_kepala_sekolah']);
        const nipRaw = pickValue(data, ['nip_kepala_sekolah', 'nip_kepsek', 'nip']);
        if (!sekolah || !kepalaRaw) {
          errors.push({ row: excelRow, message: 'Kolom "sekolah" dan "kepala_sekolah" wajib diisi.' });
          continue;
        }
        const semesterRaw = pickValue(data, ['semester', 'smt']).toLowerCase();
        const semester = semesterRaw.includes('genap') ? 'Genap' : 'Ganjil';
        const tahun_ajaran =
          pickValue(data, ['tahun_ajaran', 'tapel', 'ta']) || ctx.config.tahun_ajaran || '2026/2027';

        const parsed: ParsedSekolahImport = {
          sekolah,
          kepala_sekolah: cleanDuplicateGelar(kepalaRaw),
          nip_kepala_sekolah: StorageService.cleanNip(nipRaw || ctx.config.nip_kepala_sekolah || ''),
          tahun_ajaran,
          semester,
        };
        validRows.push(parsed as unknown as Record<string, unknown>);
      }
    } catch (err) {
      errors.push({
        row: excelRow,
        message: err instanceof Error ? err.message : 'Format baris tidak valid.',
      });
    }
  }

  return {
    validRows,
    errors,
    totalRows: nonEmptyRows.length,
    fileName: file.name,
  };
}
