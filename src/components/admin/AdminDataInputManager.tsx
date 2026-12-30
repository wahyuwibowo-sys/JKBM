import React, { useEffect, useState } from 'react';
import {
  AppConfig,
  User,
  Guru,
  KelasItem,
  MapelItem,
  JadwalMengajar,
  KurikulumCPTP,
  UserRole,
} from '../../types';
import { StorageService } from '../../services/storageService';
import {
  syncUserToFirebase,
  syncCPTPToFirebase,
  syncCPTPBatchToFirebase,
  deleteCPTPFromFirebase,
  deleteCPTPBatchFromFirebase,
  addDeletedSeedCptpIds,
  SEED_CPTP_IDS,
} from '../../services/firebaseService';
import { formatNip } from '../../utils/nipFormatter';
import { cleanDuplicateGelar, formatNamaDenganGelar } from '../../utils/nameFormatter';
import { analyzeTPForATP, generateATPFromTP } from '../../utils/narrativeGenerator';
import { groupCptpByMapelAndElemen, resolveCanonicalElemen } from '../../utils/cptpGrouping';
import { ImportApplySummary, MasterDataImportPanel } from './MasterDataImportPanel';
import {
  ImportMode,
  MasterImportContext,
  ParsedGuruImport,
  ParsedSekolahImport,
} from '../../utils/masterDataImport';
import {
  PlusCircle,
  Edit2,
  Trash2,
  Save,
  CheckCircle2,
  Users,
  BookOpen,
  Layers,
  Calendar,
  Award,
  Settings,
  Sparkles,
  Search,
  X,
  AlertCircle,
  AlertTriangle,
  Shield,
  KeyRound,
} from 'lucide-react';

interface AdminDataInputManagerProps {
  config: AppConfig;
  users: User[];
  teachers: Guru[];
  kelasList: KelasItem[];
  mapelList: MapelItem[];
  jadwalList: JadwalMengajar[];
  cptpList: KurikulumCPTP[];
  onUpdateConfig: (newConfig: AppConfig) => void;
  onRefreshAllData: () => void;
}

type InputSection = 'guru' | 'mapel' | 'kelas' | 'jadwal' | 'cptp' | 'sekolah';

export const AdminDataInputManager: React.FC<AdminDataInputManagerProps> = ({
  config,
  users,
  teachers,
  kelasList,
  mapelList,
  jadwalList,
  cptpList,
  onUpdateConfig,
  onRefreshAllData,
}) => {
  const [activeSection, setActiveSection] = useState<InputSection>('guru');
  const [clearConfirmTarget, setClearConfirmTarget] = useState<'guru' | 'mapel' | 'kelas' | 'jadwal' | 'cptp' | null>(null);
  const [successToast, setSuccessToast] = useState<string | null>(null);
  const [errorToast, setErrorToast] = useState<string | null>(null);

  const showSuccess = (msg: string) => {
    setSuccessToast(msg);
    setTimeout(() => setSuccessToast(null), 3500);
  };

  const showError = (msg: string) => {
    setErrorToast(msg);
    setTimeout(() => setErrorToast(null), 3500);
  };

  // ==========================================
  // 1. STATE & HANDLERS: GURU & AKUN
  // ==========================================
  const [guruEditKey, setGuruEditKey] = useState<{ kode_guru: number; nip: string } | null>(null);
  const guruEditId = guruEditKey ? guruEditKey.nip : null;
  const [guruForm, setGuruForm] = useState<{
    kode_guru: number;
    nama: string;
    gelar: string;
    nip: string;
    email: string;
    role: UserRole;
    mapel_diampu: string[];
    jurusan: string[];
    password: string;
  }>({
    kode_guru: (teachers.length > 0 ? Math.max(...teachers.map((t) => t.kode_guru || 0)) + 1 : 1),
    nama: '',
    gelar: 'S.Pd',
    nip: '',
    email: '',
    role: 'guru',
    mapel_diampu: [],
    jurusan: ['Semua'],
    password: '',
  });

  const resetGuruForm = () => {
    setGuruEditKey(null);
    const nextCode = teachers.length > 0 ? Math.max(...teachers.map((t) => t.kode_guru || 0)) + 1 : 1;
    setGuruForm({
      kode_guru: nextCode,
      nama: '',
      gelar: 'S.Pd',
      nip: '',
      email: '',
      role: 'guru',
      mapel_diampu: [],
      jurusan: ['Semua'],
      password: '',
    });
  };

  const handleEditGuru = (g: Guru) => {
    setGuruEditKey({ kode_guru: g.kode_guru, nip: g.nip });
    const cleanGNip = StorageService.cleanNip(g.nip);
    const linkedUser = users.find(
      (u) =>
        (g.kode_guru != null && u.kode_guru === g.kode_guru) ||
        (cleanGNip !== '-' && StorageService.cleanNip(u.nip) === cleanGNip)
    );
    setGuruForm({
      kode_guru: g.kode_guru,
      nama: g.nama,
      gelar: g.gelar || linkedUser?.gelar || '',
      nip: g.nip,
      email: g.email || '',
      role: linkedUser?.role || 'guru',
      mapel_diampu: g.mapel_diampu || [],
      jurusan: g.jurusan || ['Semua'],
      password: '',
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSaveGuru = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!guruForm.nama.trim()) {
      showError('Nama guru wajib diisi');
      return;
    }

    const customPassword = guruForm.password.trim();
    if (customPassword && customPassword.length < 6) {
      showError('Kata sandi baru minimal 6 karakter (atau kosongkan jika tidak ingin diubah).');
      return;
    }

    const nipClean = StorageService.cleanNip(guruForm.nip);
    const cleanedNama = cleanDuplicateGelar(guruForm.nama.trim());
    const emailClean = guruForm.email.trim() || `${cleanedNama.toLowerCase().replace(/[^a-z0-9]/g, '.')}@smkn1sidayu.sch.id`;

    // 1. Update Guru List
    const currentTeachers = [...StorageService.getGuruList()];
    const guruData: Guru = {
      kode_guru: Number(guruForm.kode_guru) || 1,
      nama: cleanedNama,
      nip: nipClean,
      email: emailClean,
      gelar: guruForm.gelar.trim(),
      mapel_diampu: guruForm.mapel_diampu,
      jurusan: guruForm.jurusan,
    };

    if (guruEditKey) {
      const idx = currentTeachers.findIndex(
        (t) =>
          t.kode_guru === guruEditKey.kode_guru ||
          (guruEditKey.nip !== '-' && t.nip === guruEditKey.nip)
      );
      if (idx >= 0) currentTeachers[idx] = guruData;
      else currentTeachers.push(guruData);
    } else {
      currentTeachers.push(guruData);
    }
    StorageService.saveGuruList(currentTeachers);

    // 2. Sync to Users List (tanpa menimpa kata sandi pengguna yang sudah diubah)
    const currentUsers = [...StorageService.getUsers()];
    const usernameClean = guruForm.nama.toLowerCase().trim().replace(/[^a-z0-9]/g, '.');
    const existingUserIdx = currentUsers.findIndex(
      (u) =>
        (guruEditKey && u.kode_guru === guruEditKey.kode_guru) ||
        (guruEditKey && guruEditKey.nip !== '-' && u.nip === guruEditKey.nip) ||
        (nipClean !== '-' && u.nip === nipClean) ||
        (u.kode_guru != null && u.kode_guru === guruForm.kode_guru)
    );

    const userData: User = {
      id: existingUserIdx >= 0 ? currentUsers[existingUserIdx].id : `USR-GURU-${String(guruForm.kode_guru).padStart(2, '0')}`,
      username: existingUserIdx >= 0 ? currentUsers[existingUserIdx].username : usernameClean,
      nama: cleanedNama,
      nip: nipClean,
      role: guruForm.role,
      kode_guru: Number(guruForm.kode_guru),
      gelar: guruForm.gelar.trim(),
      email: emailClean,
      mapel_diampu: guruForm.mapel_diampu,
      jurusan: guruForm.jurusan,
    };

    if (existingUserIdx >= 0) {
      currentUsers[existingUserIdx] = userData;
    } else {
      currentUsers.push(userData);
    }
    StorageService.saveUsers(currentUsers);
    syncUserToFirebase(userData).catch(() => {});

    if (customPassword) {
      await StorageService.updateUserPassword(userData.id, customPassword);
    }

    onRefreshAllData();
    showSuccess(`Data Guru "${guruForm.nama}" berhasil ${guruEditKey ? 'diperbarui' : 'ditambahkan'}!`);
    resetGuruForm();
  };

  const handleDeleteGuru = (nip: string, nama: string, kodeGuru?: number) => {
    if (!window.confirm(`Yakin ingin menghapus guru "${nama}" (NIP: ${nip})?`)) return;
    const currentTeachers = StorageService.getGuruList().filter((t) =>
      kodeGuru != null ? t.kode_guru !== kodeGuru : t.nip !== nip
    );
    StorageService.saveGuruList(currentTeachers);

    const currentUsers = StorageService.getUsers().filter((u) =>
      kodeGuru != null ? u.kode_guru !== kodeGuru : u.nip !== nip
    );
    StorageService.saveUsers(currentUsers);

    onRefreshAllData();
    showSuccess(`Guru "${nama}" berhasil dihapus.`);
  };

  // ==========================================
  // 2. STATE & HANDLERS: MATA PELAJARAN
  // ==========================================
  const [mapelEditKode, setMapelEditKode] = useState<string | null>(null);
  const [mapelForm, setMapelForm] = useState<MapelItem>({
    kode: '',
    nama: '',
    kelompok: 'Kejuruan',
  });

  const handleEditMapel = (m: MapelItem) => {
    setMapelEditKode(m.kode);
    setMapelForm({ ...m });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSaveMapel = (e: React.FormEvent) => {
    e.preventDefault();
    if (!mapelForm.kode.trim() || !mapelForm.nama.trim()) {
      showError('Kode dan Nama Mapel wajib diisi');
      return;
    }

    const currentMapel = [...StorageService.getMapelList()];
    const itemData: MapelItem = {
      kode: mapelForm.kode.trim().toUpperCase(),
      nama: mapelForm.nama.trim(),
      kelompok: mapelForm.kelompok || 'Kejuruan',
    };

    if (mapelEditKode) {
      const idx = currentMapel.findIndex((m) => m.kode.toUpperCase() === mapelEditKode.toUpperCase());
      if (idx >= 0) currentMapel[idx] = itemData;
      else currentMapel.push(itemData);
    } else {
      const existingIdx = currentMapel.findIndex((m) => m.kode.toUpperCase() === itemData.kode);
      if (existingIdx >= 0) {
        currentMapel[existingIdx] = { ...currentMapel[existingIdx], ...itemData };
      } else {
        currentMapel.push(itemData);
      }
    }

    StorageService.saveMapelList(currentMapel);
    onRefreshAllData();
    showSuccess(`Mata Pelajaran "${itemData.nama}" berhasil disimpan!`);
    setMapelEditKode(null);
    setMapelForm({ kode: '', nama: '', kelompok: 'Kejuruan' });
  };

  const handleDeleteMapel = (kode: string, nama: string) => {
    if (!window.confirm(`Yakin ingin menghapus Mapel "${nama}" (${kode})?`)) return;
    const currentMapel = StorageService.getMapelList().filter((m) => m.kode !== kode);
    StorageService.saveMapelList(currentMapel);
    onRefreshAllData();
    showSuccess(`Mapel "${nama}" berhasil dihapus.`);
  };

  // ==========================================
  // 3. STATE & HANDLERS: KELAS
  // ==========================================
  const [kelasEditId, setKelasEditId] = useState<string | null>(null);
  const [kelasForm, setKelasForm] = useState<KelasItem>({
    id: '',
    nama: '',
    jurusan: 'TKJ',
    tingkat: 'X',
    jumlah_siswa: 36,
  });

  const handleEditKelas = (k: KelasItem) => {
    setKelasEditId(k.id);
    setKelasForm({ ...k });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSaveKelas = (e: React.FormEvent) => {
    e.preventDefault();
    if (!kelasForm.nama.trim()) {
      showError('Nama kelas wajib diisi');
      return;
    }

    const currentKelas = [...StorageService.getKelasList()];
    const idClean = kelasEditId || `CLS-${kelasForm.nama.toUpperCase().replace(/\s+/g, '-')}`;
    const itemData: KelasItem = {
      id: idClean,
      nama: kelasForm.nama.trim().toUpperCase(),
      jurusan: kelasForm.jurusan,
      tingkat: kelasForm.tingkat,
      jumlah_siswa: Number(kelasForm.jumlah_siswa) || 36,
    };

    if (kelasEditId) {
      const idx = currentKelas.findIndex((k) => k.id === kelasEditId);
      if (idx >= 0) currentKelas[idx] = itemData;
      else currentKelas.push(itemData);
    } else {
      const existingIdx = currentKelas.findIndex(
        (k) => k.id === itemData.id || k.nama.toUpperCase() === itemData.nama
      );
      if (existingIdx >= 0) {
        currentKelas[existingIdx] = { ...currentKelas[existingIdx], ...itemData, id: currentKelas[existingIdx].id };
      } else {
        currentKelas.push(itemData);
      }
    }

    StorageService.saveKelasList(currentKelas);
    onRefreshAllData();
    showSuccess(`Kelas "${itemData.nama}" berhasil disimpan!`);
    setKelasEditId(null);
    setKelasForm({ id: '', nama: '', jurusan: 'TKJ', tingkat: 'X', jumlah_siswa: 36 });
  };

  const handleDeleteKelas = (id: string, nama: string) => {
    if (!window.confirm(`Yakin ingin menghapus kelas "${nama}"?`)) return;
    const currentKelas = StorageService.getKelasList().filter((k) => k.id !== id);
    StorageService.saveKelasList(currentKelas);
    onRefreshAllData();
    showSuccess(`Kelas "${nama}" berhasil dihapus.`);
  };

  // ==========================================
  // 4. STATE & HANDLERS: JADWAL MENGAJAR
  // ==========================================
  const [jadwalEditId, setJadwalEditId] = useState<string | null>(null);
  const [jadwalForm, setJadwalForm] = useState<JadwalMengajar>({
    id: '',
    guru_nip: teachers[0]?.nip || '',
    guru_nama: teachers[0]?.nama || '',
    hari: 'Senin',
    jam_ke: 'Jam 1 - 4 (07.00 - 09.40)',
    kelas: kelasList[0]?.nama || 'X TKJ 1',
    mapel_kode: mapelList[0]?.kode || 'INF',
    mapel_nama: mapelList[0]?.nama || 'Informatika',
    materi_pokok: '',
    cp: '',
    tp: '',
    atp: '',
  });

  const handleEditJadwal = (j: JadwalMengajar) => {
    setJadwalEditId(j.id);
    setJadwalForm({ ...j });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSaveJadwal = (e: React.FormEvent) => {
    e.preventDefault();
    const currentJadwal = [...StorageService.getJadwalList()];
    const selectedGuru = teachers.find((t) => t.nip === jadwalForm.guru_nip);
    const selectedMapel = mapelList.find((m) => m.kode === jadwalForm.mapel_kode);
    const fallbackCptp = cptpList.find(
      (c) => c.mapel_kode.toUpperCase() === (jadwalForm.mapel_kode || '').toUpperCase()
    );

    const idClean = jadwalEditId || `JADWAL-${Date.now()}`;
    const itemData: JadwalMengajar = {
      ...jadwalForm,
      id: idClean,
      guru_nip: StorageService.cleanNip(jadwalForm.guru_nip),
      guru_nama: selectedGuru?.nama || jadwalForm.guru_nama,
      mapel_nama: selectedMapel?.nama || jadwalForm.mapel_nama,
      cp: jadwalForm.cp?.trim() || fallbackCptp?.cp || '',
      tp: jadwalForm.tp?.trim() || fallbackCptp?.tp || '',
      atp: jadwalForm.atp?.trim() || fallbackCptp?.atp || '',
    };

    if (jadwalEditId) {
      const idx = currentJadwal.findIndex((j) => j.id === jadwalEditId);
      if (idx >= 0) currentJadwal[idx] = itemData;
      else currentJadwal.push(itemData);
    } else {
      currentJadwal.push(itemData);
    }

    StorageService.saveJadwalList(currentJadwal);
    onRefreshAllData();
    showSuccess(`Jadwal "${itemData.mapel_nama} - ${itemData.kelas}" berhasil disimpan!`);
    setJadwalEditId(null);
  };

  const handleDeleteJadwal = (id: string) => {
    if (!window.confirm('Yakin ingin menghapus jadwal mengajar ini?')) return;
    const currentJadwal = StorageService.getJadwalList().filter((j) => j.id !== id);
    StorageService.saveJadwalList(currentJadwal);
    onRefreshAllData();
    showSuccess('Jadwal mengajar berhasil dihapus.');
  };

  // ==========================================
  // 5. STATE & HANDLERS: BANK CP, TP & MATERI
  // ==========================================
  const [cptpEditId, setCptpEditId] = useState<string | null>(null);
  const [cptpFilterMapel, setCptpFilterMapel] = useState<string>('all');
  const [cptpSearch, setCptpSearch] = useState<string>('');
  const [isAtpAutoMode, setIsAtpAutoMode] = useState<boolean>(true);
  const [cptpForm, setCptpForm] = useState<KurikulumCPTP>({
    id: '',
    mapel_kode: mapelList[0]?.kode || 'MPKK',
    fase: 'F',
    elemen: '',
    materi_pokok: '',
    cp: '',
    tp: '',
    atp: '',
  });

  const updateCptpField = (patch: Partial<KurikulumCPTP>) => {
    setCptpForm((prev) => {
      const next = { ...prev, ...patch };
      if (patch.tp !== undefined && isAtpAutoMode) {
        next.atp = generateATPFromTP(next.tp);
      }
      return next;
    });
  };

  const tpAnalysis = analyzeTPForATP(cptpForm.tp);

  const handleGenerateAutoATP = () => {
    const generated = generateATPFromTP(cptpForm.tp);

    if (generated) {
      setIsAtpAutoMode(true);
      setCptpForm((prev) => ({ ...prev, atp: generated }));
      return;
    }

    showError('Isi Tujuan Pembelajaran (TP) terlebih dahulu untuk membuat ATP otomatis.');
  };

  const resetCptpForm = () => {
    setCptpEditId(null);
    setIsAtpAutoMode(true);
    setCptpForm({
      id: '',
      mapel_kode: mapelList[0]?.kode || 'MPKK',
      fase: 'F',
      elemen: '',
      materi_pokok: '',
      cp: '',
      tp: '',
      atp: '',
    });
  };

  const handleEditCPTP = (item: KurikulumCPTP) => {
    setCptpEditId(item.id);
    setIsAtpAutoMode(!item.atp || !item.atp.trim());
    setCptpForm({ ...item });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSaveCPTP = (e: React.FormEvent) => {
    e.preventDefault();
    if (!cptpForm.materi_pokok?.trim() && !cptpForm.cp?.trim() && !cptpForm.tp?.trim()) {
      showError('Harap lengkapi minimal Materi Pokok, CP, atau TP.');
      return;
    }
    const currentList = [...StorageService.getCPTPList()];
    const cleanId =
      cptpEditId ||
      `CPTP-CUSTOM-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    const trimmedAtp = (cptpForm.atp || '').trim();
    const finalAtp = trimmedAtp || generateATPFromTP(cptpForm.tp);

    const payload: KurikulumCPTP = {
      ...cptpForm,
      id: cleanId,
      materi_pokok: (cptpForm.materi_pokok || '').trim(),
      elemen: (cptpForm.elemen || '').trim(),
      cp: (cptpForm.cp || '').trim(),
      tp: (cptpForm.tp || '').trim(),
      atp: finalAtp,
    };

    if (cptpEditId) {
      const idx = currentList.findIndex((c) => c.id === cptpEditId);
      if (idx >= 0) currentList[idx] = payload;
      else currentList.push(payload);
    } else {
      currentList.push(payload);
    }

    StorageService.saveCPTPList(currentList);
    syncCPTPToFirebase(payload).catch(() => {});
    onRefreshAllData();
    showSuccess(`Item Kurikulum & Materi "${payload.materi_pokok || payload.elemen || payload.id}" berhasil disimpan!`);
    resetCptpForm();
  };

  const handleDeleteCPTP = (id: string) => {
    if (!window.confirm('Yakin ingin menghapus item CP/TP/Materi ini dari bank kurikulum?')) return;
    const currentList = StorageService.getCPTPList().filter((c) => c.id !== id);
    StorageService.saveCPTPList(currentList);
    deleteCPTPFromFirebase(id).catch(() => {});
    if (SEED_CPTP_IDS.has(id)) {
      const deletedSeeds = addDeletedSeedCptpIds([id]);
      const updatedCfg = StorageService.saveConfig({ deleted_cptp_ids: deletedSeeds });
      onUpdateConfig(updatedCfg);
    }
    onRefreshAllData();
    showSuccess('Item CP/TP/Materi berhasil dihapus.');
  };

  // ==========================================
  // 6. STATE & HANDLERS: IDENTITAS SEKOLAH
  // ==========================================
  const [sekolahForm, setSekolahForm] = useState({
    sekolah: config.sekolah || 'SMKN 1 Sidayu Gresik',
    kepala_sekolah: cleanDuplicateGelar(config.kepala_sekolah || 'Arni Sulistyowati, S.Pd., M.Pd'),
    nip_kepala_sekolah: config.nip_kepala_sekolah || '197208311997022004',
    tahun_ajaran: config.tahun_ajaran || '2026/2027',
    semester: config.semester || 'Ganjil',
  });

  useEffect(() => {
    setSekolahForm({
      sekolah: config.sekolah || 'SMKN 1 Sidayu Gresik',
      kepala_sekolah: cleanDuplicateGelar(config.kepala_sekolah || 'Arni Sulistyowati, S.Pd., M.Pd'),
      nip_kepala_sekolah: config.nip_kepala_sekolah || '197208311997022004',
      tahun_ajaran: config.tahun_ajaran || '2026/2027',
      semester: config.semester || 'Ganjil',
    });
  }, [
    config.sekolah,
    config.kepala_sekolah,
    config.nip_kepala_sekolah,
    config.tahun_ajaran,
    config.semester,
  ]);

  const handleSaveSekolah = (e: React.FormEvent) => {
    e.preventDefault();
    const updated = StorageService.saveConfig({
      sekolah: sekolahForm.sekolah.trim(),
      kepala_sekolah: cleanDuplicateGelar(sekolahForm.kepala_sekolah.trim()),
      nip_kepala_sekolah: formatNip(sekolahForm.nip_kepala_sekolah),
      tahun_ajaran: sekolahForm.tahun_ajaran.trim(),
      semester: sekolahForm.semester,
    });
    onUpdateConfig(updated);
    onRefreshAllData();
    showSuccess('Identitas Sekolah & Kepala Sekolah berhasil diperbarui!');
  };

  // ==========================================
  // 7. KONTEKS & HANDLER IMPOR TEMPLATE EXCEL/CSV
  // ==========================================
  const importContext: MasterImportContext = {
    teachers,
    users,
    mapelList,
    kelasList,
    jadwalList,
    cptpList,
    config,
  };

  // Helpers untuk membandingkan perubahan field saat impor template (poin 1-4)
  const strEq = (a?: string, b?: string) => (a || '').trim() === (b || '').trim();
  const listEq = (a?: string[], b?: string[], upper = false) => {
    const norm = (arr?: string[]) =>
      Array.from(
        new Set(
          (arr || [])
            .map((v) => (upper ? v.trim().toUpperCase() : v.trim().toLowerCase()))
            .filter(Boolean)
        )
      ).sort();
    const na = norm(a);
    const nb = norm(b);
    return na.length === nb.length && na.every((val, idx) => val === nb[idx]);
  };

  const handleConfirmClearAll = () => {
    if (!clearConfirmTarget) return;
    if (clearConfirmTarget === 'guru') {
      const count = StorageService.getGuruList().length;
      StorageService.clearGuruList();
      resetGuruForm();
      setGuruForm((prev) => ({ ...prev, kode_guru: 1 }));
      onRefreshAllData();
      showSuccess(`${count} data guru berhasil dibersihkan. Akun Admin & Kepsek tetap aman.`);
    } else if (clearConfirmTarget === 'mapel') {
      const count = StorageService.getMapelList().length;
      StorageService.clearMapelList();
      setMapelEditKode(null);
      setMapelForm({ kode: '', nama: '', kelompok: 'Kejuruan' });
      onRefreshAllData();
      showSuccess(`${count} data mata pelajaran berhasil dibersihkan.`);
    } else if (clearConfirmTarget === 'kelas') {
      const count = StorageService.getKelasList().length;
      StorageService.clearKelasList();
      setKelasEditId(null);
      setKelasForm({ id: '', nama: '', jurusan: 'TKJ', tingkat: 'X', jumlah_siswa: 36 });
      onRefreshAllData();
      showSuccess(`${count} data kelas berhasil dibersihkan.`);
    } else if (clearConfirmTarget === 'jadwal') {
      const count = StorageService.getJadwalList().length;
      StorageService.clearJadwalList();
      setJadwalEditId(null);
      onRefreshAllData();
      showSuccess(`${count} jadwal mengajar berhasil dibersihkan.`);
    } else if (clearConfirmTarget === 'cptp') {
      const currentList = StorageService.getCPTPList();
      const count = currentList.length;
      const allIdsToDelete = Array.from(
        new Set([...currentList.map((c) => c.id), ...Array.from(SEED_CPTP_IDS)])
      );
      const deletedSeeds = addDeletedSeedCptpIds(Array.from(SEED_CPTP_IDS));
      const updatedCfg = StorageService.saveConfig({ deleted_cptp_ids: deletedSeeds });
      StorageService.saveCPTPList([]);
      deleteCPTPBatchFromFirebase(allIdsToDelete).catch(() => {});
      resetCptpForm();
      onUpdateConfig(updatedCfg);
      onRefreshAllData();
      showSuccess(`${count} data Bank CP, TP & Materi berhasil dibersihkan.`);
    }
    setClearConfirmTarget(null);
  };

  const handleImportGuru = async (
    rows: Array<Record<string, unknown>>,
    mode: ImportMode
  ): Promise<ImportApplySummary> => {
    const items = rows as unknown as ParsedGuruImport[];
    const currentTeachers = [...StorageService.getGuruList()];
    const currentUsers = [...StorageService.getUsers()];
    const beforeTotal = currentTeachers.length;
    const usersToSync: User[] = [];
    const passwordsToUpdate: Array<{ userId: string; password: string }> = [];
    let added = 0;
    let updatedCount = 0;
    let unchanged = 0;
    let skipped = 0;

    for (const item of items) {
      const provided = new Set(item._providedFields || ['kode_guru', 'nama', 'gelar', 'nip', 'email', 'role', 'mapel_diampu', 'jurusan']);
      const nipClean = StorageService.cleanNip(item.nip);
      const cleanedNama = cleanDuplicateGelar(item.nama);

      const existingGuruIdx = currentTeachers.findIndex(
        (t) =>
          (provided.has('kode_guru') && t.kode_guru === item.kode_guru) ||
          (provided.has('nip') && nipClean !== '-' && StorageService.cleanNip(t.nip) === nipClean) ||
          (!provided.has('kode_guru') &&
            (!provided.has('nip') || nipClean === '-') &&
            cleanDuplicateGelar(t.nama).toLowerCase() === cleanedNama.toLowerCase())
      );

      if (existingGuruIdx >= 0) {
        if (mode === 'append') {
          skipped += 1;
          continue;
        }

        const existingGuru = currentTeachers[existingGuruIdx];
        const nextGuru: Guru = { ...existingGuru };
        let guruChanged = false;

        if (provided.has('kode_guru') && Number(existingGuru.kode_guru) !== Number(item.kode_guru)) {
          nextGuru.kode_guru = item.kode_guru;
          guruChanged = true;
        }
        if (provided.has('nama') && !strEq(existingGuru.nama, cleanedNama)) {
          nextGuru.nama = cleanedNama;
          guruChanged = true;
        }
        if (provided.has('gelar') && !strEq(existingGuru.gelar, item.gelar)) {
          nextGuru.gelar = item.gelar.trim();
          guruChanged = true;
        }
        if (provided.has('nip') && !strEq(StorageService.cleanNip(existingGuru.nip), nipClean)) {
          nextGuru.nip = nipClean;
          guruChanged = true;
        }
        if (provided.has('email') && !strEq(existingGuru.email, item.email)) {
          nextGuru.email = item.email.trim();
          guruChanged = true;
        }
        if (provided.has('mapel_diampu') && !listEq(existingGuru.mapel_diampu, item.mapel_diampu, true)) {
          nextGuru.mapel_diampu = item.mapel_diampu;
          guruChanged = true;
        }
        if (provided.has('jurusan') && !listEq(existingGuru.jurusan, item.jurusan, false)) {
          nextGuru.jurusan = item.jurusan;
          guruChanged = true;
        }

        const existingGuruNipClean = StorageService.cleanNip(existingGuru.nip);
        const existingUserIdx = currentUsers.findIndex(
          (u) =>
            (u.kode_guru != null && u.kode_guru === existingGuru.kode_guru) ||
            (existingGuruNipClean !== '-' && StorageService.cleanNip(u.nip) === existingGuruNipClean) ||
            (provided.has('nip') && nipClean !== '-' && StorageService.cleanNip(u.nip) === nipClean)
        );

        let userChanged = false;
        let nextUser: User;
        if (existingUserIdx >= 0) {
          const existingUser = currentUsers[existingUserIdx];
          nextUser = { ...existingUser };
          if (nextUser.kode_guru !== nextGuru.kode_guru) {
            nextUser.kode_guru = nextGuru.kode_guru;
            userChanged = true;
          }
          if (!strEq(nextUser.nama, nextGuru.nama)) {
            nextUser.nama = nextGuru.nama;
            userChanged = true;
          }
          if (provided.has('gelar') && !strEq(nextUser.gelar, nextGuru.gelar)) {
            nextUser.gelar = nextGuru.gelar;
            userChanged = true;
          }
          if (!strEq(StorageService.cleanNip(nextUser.nip), StorageService.cleanNip(nextGuru.nip))) {
            nextUser.nip = StorageService.cleanNip(nextGuru.nip);
            userChanged = true;
          }
          if (provided.has('email') && !strEq(nextUser.email, nextGuru.email)) {
            nextUser.email = nextGuru.email;
            userChanged = true;
          }
          if (provided.has('role') && nextUser.role !== item.role) {
            nextUser.role = item.role;
            userChanged = true;
          }
          if (provided.has('mapel_diampu') && !listEq(nextUser.mapel_diampu, nextGuru.mapel_diampu, true)) {
            nextUser.mapel_diampu = nextGuru.mapel_diampu;
            userChanged = true;
          }
          if (provided.has('jurusan') && !listEq(nextUser.jurusan, nextGuru.jurusan, false)) {
            nextUser.jurusan = nextGuru.jurusan;
            userChanged = true;
          }
        } else {
          const usernameClean = nextGuru.nama.toLowerCase().replace(/[^a-z0-9]/g, '.').replace(/\.+/g, '.');
          nextUser = {
            id: `USR-GURU-${String(nextGuru.kode_guru).padStart(2, '0')}`,
            username: usernameClean,
            nama: nextGuru.nama,
            nip: StorageService.cleanNip(nextGuru.nip),
            role: item.role,
            kode_guru: nextGuru.kode_guru,
            gelar: nextGuru.gelar,
            email: nextGuru.email,
            mapel_diampu: nextGuru.mapel_diampu || [],
            jurusan: nextGuru.jurusan || ['Semua'],
          };
          userChanged = true;
        }

        const hasPasswordUpdate = Boolean(item.password && item.password.length >= 6);

        if (!guruChanged && !userChanged && !hasPasswordUpdate) {
          unchanged += 1;
          continue;
        }

        if (guruChanged) {
          currentTeachers[existingGuruIdx] = nextGuru;
        }
        if (userChanged) {
          if (existingUserIdx >= 0) currentUsers[existingUserIdx] = nextUser;
          else currentUsers.push(nextUser);
          usersToSync.push(nextUser);
        }
        if (hasPasswordUpdate && item.password) {
          passwordsToUpdate.push({ userId: nextUser.id, password: item.password });
        }
        updatedCount += 1;
        continue;
      }

      // Data Guru Baru
      const guruData: Guru = {
        kode_guru: item.kode_guru,
        nama: cleanedNama,
        nip: nipClean,
        email: item.email,
        gelar: item.gelar,
        mapel_diampu: item.mapel_diampu,
        jurusan: item.jurusan,
      };
      currentTeachers.push(guruData);
      added += 1;

      const usernameClean = guruData.nama.toLowerCase().replace(/[^a-z0-9]/g, '.').replace(/\.+/g, '.');
      const existingUserIdx = currentUsers.findIndex(
        (u) =>
          (u.kode_guru != null && u.kode_guru === guruData.kode_guru) ||
          (nipClean !== '-' && StorageService.cleanNip(u.nip) === nipClean)
      );

      const userData: User = {
        id:
          existingUserIdx >= 0
            ? currentUsers[existingUserIdx].id
            : `USR-GURU-${String(guruData.kode_guru).padStart(2, '0')}`,
        username: existingUserIdx >= 0 ? currentUsers[existingUserIdx].username : usernameClean,
        nama: guruData.nama,
        nip: nipClean,
        role: item.role,
        kode_guru: guruData.kode_guru,
        gelar: guruData.gelar,
        email: guruData.email,
        mapel_diampu:
          guruData.mapel_diampu.length > 0
            ? guruData.mapel_diampu
            : existingUserIdx >= 0
            ? currentUsers[existingUserIdx].mapel_diampu
            : [],
        jurusan: guruData.jurusan,
      };

      if (existingUserIdx >= 0) currentUsers[existingUserIdx] = userData;
      else currentUsers.push(userData);
      usersToSync.push(userData);

      if (item.password && item.password.length >= 6) {
        passwordsToUpdate.push({ userId: userData.id, password: item.password });
      }
    }

    const afterTotal = currentTeachers.length;
    if (added > 0 || updatedCount > 0) {
      StorageService.saveGuruList(currentTeachers);
      StorageService.saveUsers(currentUsers);
    }

    // Sync only new/changed users to Firestore in small chunks
    for (let i = 0; i < usersToSync.length; i += 5) {
      await Promise.allSettled(usersToSync.slice(i, i + 5).map((u) => syncUserToFirebase(u)));
    }
    for (const p of passwordsToUpdate) {
      await StorageService.updateUserPassword(p.userId, p.password);
    }

    const maxCode =
      currentTeachers.length > 0 ? Math.max(...currentTeachers.map((t) => Number(t.kode_guru) || 0)) + 1 : 1;
    setGuruForm((prev) => ({ ...prev, kode_guru: maxCode }));
    onRefreshAllData();
    const unchangedPart = unchanged > 0 ? `, ${unchanged} sama tidak diubah` : '';
    const skippedPart = skipped > 0 ? `, ${skipped} dilewati` : '';
    showSuccess(
      `Impor Guru selesai: +${added} baru, ${updatedCount} diperbarui${unchangedPart}${skippedPart} (Total: ${beforeTotal} → ${afterTotal}).`
    );
    return { added, updated: updatedCount, unchanged, skipped, beforeTotal, afterTotal };
  };

  const handleImportMapel = (
    rows: Array<Record<string, unknown>>,
    mode: ImportMode
  ): ImportApplySummary => {
    const items = rows as unknown as Array<MapelItem & { _providedFields?: string[] }>;
    const currentMapel = [...StorageService.getMapelList()];
    const beforeTotal = currentMapel.length;
    let added = 0;
    let updatedCount = 0;
    let unchanged = 0;
    let skipped = 0;

    for (const item of items) {
      const provided = new Set(item._providedFields || ['kode', 'nama', 'kelompok', 'jurusan', 'fase']);
      const kodeUpper = item.kode.trim().toUpperCase();
      const idx = currentMapel.findIndex((m) => m.kode.toUpperCase() === kodeUpper);

      if (idx >= 0) {
        if (mode === 'append') {
          skipped += 1;
          continue;
        }
        const existing = currentMapel[idx];
        const next: MapelItem = { ...existing };
        let changed = false;

        if (provided.has('nama') && !strEq(existing.nama, item.nama)) {
          next.nama = item.nama.trim();
          changed = true;
        }
        if (provided.has('kelompok') && !strEq(existing.kelompok, item.kelompok)) {
          next.kelompok = item.kelompok;
          changed = true;
        }
        if (provided.has('jurusan') && !strEq(existing.jurusan, item.jurusan)) {
          next.jurusan = item.jurusan;
          changed = true;
        }
        if (provided.has('fase') && !strEq(existing.fase, item.fase)) {
          next.fase = item.fase;
          changed = true;
        }

        if (changed) {
          currentMapel[idx] = next;
          updatedCount += 1;
        } else {
          unchanged += 1;
        }
      } else {
        const { _providedFields: _ignored, ...cleanItem } = item;
        currentMapel.push({ ...cleanItem, kode: kodeUpper });
        added += 1;
      }
    }

    const afterTotal = currentMapel.length;
    if (added > 0 || updatedCount > 0) {
      StorageService.saveMapelList(currentMapel);
    }
    onRefreshAllData();
    const unchangedPart = unchanged > 0 ? `, ${unchanged} sama tidak diubah` : '';
    const skippedPart = skipped > 0 ? `, ${skipped} dilewati` : '';
    showSuccess(
      `Impor Mata Pelajaran selesai: +${added} baru, ${updatedCount} diperbarui${unchangedPart}${skippedPart} (Total: ${beforeTotal} → ${afterTotal}).`
    );
    return { added, updated: updatedCount, unchanged, skipped, beforeTotal, afterTotal };
  };

  const handleImportKelas = (
    rows: Array<Record<string, unknown>>,
    mode: ImportMode
  ): ImportApplySummary => {
    const items = rows as unknown as Array<KelasItem & { _providedFields?: string[] }>;
    const currentKelas = [...StorageService.getKelasList()];
    const beforeTotal = currentKelas.length;
    let added = 0;
    let updatedCount = 0;
    let unchanged = 0;
    let skipped = 0;

    for (const item of items) {
      const provided = new Set(item._providedFields || ['id', 'nama', 'jurusan', 'tingkat', 'jumlah_siswa']);
      const namaUpper = item.nama.trim().toUpperCase();
      const idx = currentKelas.findIndex(
        (k) =>
          (provided.has('id') && k.id === item.id) ||
          k.nama.trim().toUpperCase() === namaUpper
      );

      if (idx >= 0) {
        if (mode === 'append') {
          skipped += 1;
          continue;
        }
        const existing = currentKelas[idx];
        const next: KelasItem = { ...existing };
        let changed = false;

        if (provided.has('nama') && !strEq(existing.nama.toUpperCase(), namaUpper)) {
          next.nama = namaUpper;
          changed = true;
        }
        if (provided.has('jurusan') && !strEq(existing.jurusan, item.jurusan)) {
          next.jurusan = item.jurusan;
          changed = true;
        }
        if (provided.has('tingkat') && !strEq(existing.tingkat, item.tingkat)) {
          next.tingkat = item.tingkat;
          changed = true;
        }
        if (provided.has('jumlah_siswa') && Number(existing.jumlah_siswa) !== Number(item.jumlah_siswa)) {
          next.jumlah_siswa = Number(item.jumlah_siswa);
          changed = true;
        }

        if (changed) {
          currentKelas[idx] = next;
          updatedCount += 1;
        } else {
          unchanged += 1;
        }
      } else {
        const { _providedFields: _ignored, ...cleanItem } = item;
        currentKelas.push({ ...cleanItem, nama: namaUpper });
        added += 1;
      }
    }

    const afterTotal = currentKelas.length;
    if (added > 0 || updatedCount > 0) {
      StorageService.saveKelasList(currentKelas);
    }
    onRefreshAllData();
    const unchangedPart = unchanged > 0 ? `, ${unchanged} sama tidak diubah` : '';
    const skippedPart = skipped > 0 ? `, ${skipped} dilewati` : '';
    showSuccess(
      `Impor Kelas selesai: +${added} baru, ${updatedCount} diperbarui${unchangedPart}${skippedPart} (Total: ${beforeTotal} → ${afterTotal}).`
    );
    return { added, updated: updatedCount, unchanged, skipped, beforeTotal, afterTotal };
  };

  const handleImportJadwal = (
    rows: Array<Record<string, unknown>>,
    mode: ImportMode
  ): ImportApplySummary => {
    const items = rows as unknown as Array<JadwalMengajar & { _providedFields?: string[] }>;
    const currentJadwal = [...StorageService.getJadwalList()];
    const beforeTotal = currentJadwal.length;
    let added = 0;
    let updatedCount = 0;
    let unchanged = 0;
    let skipped = 0;

    for (const item of items) {
      const provided = new Set(
        item._providedFields || [
          'id',
          'guru_nip',
          'guru_nama',
          'hari',
          'jam_ke',
          'kelas',
          'mapel_kode',
          'mapel_nama',
          'materi_pokok',
          'cp',
          'tp',
          'atp',
        ]
      );
      const idx = currentJadwal.findIndex(
        (j) =>
          (provided.has('id') && j.id === item.id) ||
          (j.hari === item.hari &&
            j.jam_ke.trim().toLowerCase() === item.jam_ke.trim().toLowerCase() &&
            j.kelas.trim().toUpperCase() === item.kelas.trim().toUpperCase() &&
            j.mapel_kode.trim().toUpperCase() === item.mapel_kode.trim().toUpperCase())
      );

      if (idx >= 0) {
        if (mode === 'append') {
          skipped += 1;
          continue;
        }
        const existing = currentJadwal[idx];
        const next: JadwalMengajar = { ...existing };
        let changed = false;

        if (provided.has('guru_nip') && !strEq(StorageService.cleanNip(existing.guru_nip), StorageService.cleanNip(item.guru_nip))) {
          next.guru_nip = StorageService.cleanNip(item.guru_nip);
          changed = true;
        }
        if (provided.has('guru_nama') && !strEq(existing.guru_nama, item.guru_nama)) {
          next.guru_nama = item.guru_nama;
          changed = true;
        }
        if (provided.has('hari') && existing.hari !== item.hari) {
          next.hari = item.hari;
          changed = true;
        }
        if (provided.has('jam_ke') && !strEq(existing.jam_ke, item.jam_ke)) {
          next.jam_ke = item.jam_ke;
          changed = true;
        }
        if (provided.has('kelas') && !strEq(existing.kelas.toUpperCase(), item.kelas.toUpperCase())) {
          next.kelas = item.kelas.toUpperCase();
          changed = true;
        }
        if (provided.has('mapel_kode') && !strEq(existing.mapel_kode.toUpperCase(), item.mapel_kode.toUpperCase())) {
          next.mapel_kode = item.mapel_kode.toUpperCase();
          changed = true;
        }
        if (provided.has('mapel_nama') && !strEq(existing.mapel_nama, item.mapel_nama)) {
          next.mapel_nama = item.mapel_nama;
          changed = true;
        }
        if (provided.has('materi_pokok') && !strEq(existing.materi_pokok, item.materi_pokok)) {
          next.materi_pokok = item.materi_pokok;
          changed = true;
        }
        if (provided.has('cp') && !strEq(existing.cp, item.cp)) {
          next.cp = item.cp;
          changed = true;
        }
        if (provided.has('tp') && !strEq(existing.tp, item.tp)) {
          next.tp = item.tp;
          changed = true;
        }
        if (provided.has('atp') && !strEq(existing.atp, item.atp)) {
          next.atp = item.atp;
          changed = true;
        }

        if (changed) {
          currentJadwal[idx] = next;
          updatedCount += 1;
        } else {
          unchanged += 1;
        }
      } else {
        const { _providedFields: _ignored, ...cleanItem } = item;
        currentJadwal.push(cleanItem);
        added += 1;
      }
    }

    const afterTotal = currentJadwal.length;
    if (added > 0 || updatedCount > 0) {
      StorageService.saveJadwalList(currentJadwal);
    }
    onRefreshAllData();
    const unchangedPart = unchanged > 0 ? `, ${unchanged} sama tidak diubah` : '';
    const skippedPart = skipped > 0 ? `, ${skipped} dilewati` : '';
    showSuccess(
      `Impor Jadwal Mengajar selesai: +${added} baru, ${updatedCount} diperbarui${unchangedPart}${skippedPart} (Total: ${beforeTotal} → ${afterTotal}).`
    );
    return { added, updated: updatedCount, unchanged, skipped, beforeTotal, afterTotal };
  };

  const handleImportCPTP = async (
    rows: Array<Record<string, unknown>>,
    mode: ImportMode
  ): Promise<ImportApplySummary> => {
    const items = rows as unknown as KurikulumCPTP[];
    const currentList = [...StorageService.getCPTPList()];
    const beforeTotal = currentList.length;
    const toSync: KurikulumCPTP[] = [];
    let added = 0;
    let updatedCount = 0;
    let skipped = 0;

    const makeFingerprint = (c: KurikulumCPTP) =>
      [
        (c.mapel_kode || '').trim().toUpperCase(),
        (c.fase || 'F').trim().toUpperCase(),
        (c.elemen || '').trim().toLowerCase(),
        (c.materi_pokok || '').trim().toLowerCase(),
        (c.cp || '').trim().toLowerCase(),
        (c.tp || '').trim().toLowerCase(),
      ].join('||');

    const existingSignatures = new Set(currentList.map(makeFingerprint));
    const existingIds = new Set(currentList.map((c) => c.id));

    items.forEach((item, index) => {
      const sig = makeFingerprint(item);

      if (mode === 'append') {
        // Skip only exact identical duplicates; keep all initial/existing data untouched and add new rows
        if (existingSignatures.has(sig)) {
          skipped += 1;
          return;
        }
        const safeMapel = (item.mapel_kode || 'UMUM').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
        const uniqueId =
          item.id && !existingIds.has(item.id)
            ? item.id
            : `CPTP-IMP-${safeMapel || 'UMUM'}-${Date.now()}-${index}-${Math.random()
                .toString(36)
                .slice(2, 6)
                .toUpperCase()}`;

        const nextItem: KurikulumCPTP = { ...item, id: uniqueId };
        currentList.push(nextItem);
        toSync.push(nextItem);
        existingIds.add(uniqueId);
        existingSignatures.add(sig);
        added += 1;
        return;
      }

      // mode === 'upsert': update matched existing item, append new items, keep unmatched existing data intact
      const idx = currentList.findIndex(
        (c) =>
          c.id === item.id ||
          (c.mapel_kode.toUpperCase() === item.mapel_kode.toUpperCase() &&
            (c.materi_pokok || '').trim().toLowerCase() !== '' &&
            (c.materi_pokok || '').trim().toLowerCase() === (item.materi_pokok || '').trim().toLowerCase())
      );
      if (idx >= 0) {
        const merged: KurikulumCPTP = { ...currentList[idx], ...item, id: currentList[idx].id };
        currentList[idx] = merged;
        toSync.push(merged);
        existingSignatures.add(makeFingerprint(merged));
        updatedCount += 1;
      } else {
        const safeMapel = (item.mapel_kode || 'UMUM').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
        const uniqueId =
          item.id && !existingIds.has(item.id)
            ? item.id
            : `CPTP-IMP-${safeMapel || 'UMUM'}-${Date.now()}-${index}-${Math.random()
                .toString(36)
                .slice(2, 6)
                .toUpperCase()}`;
        const nextItem: KurikulumCPTP = { ...item, id: uniqueId };
        currentList.push(nextItem);
        toSync.push(nextItem);
        existingIds.add(uniqueId);
        existingSignatures.add(sig);
        added += 1;
      }
    });

    const afterTotal = currentList.length;
    StorageService.saveCPTPList(currentList);
    if (toSync.length > 0) {
      await syncCPTPBatchToFirebase(toSync).catch(() => {});
    }
    onRefreshAllData();
    const skippedPart = skipped > 0 ? `, ${skipped} duplikat dilewati` : '';
    showSuccess(
      `Bank CP/TP diperbarui: +${added} ditambah, ${updatedCount} diperbarui${skippedPart} (Total: ${beforeTotal} → ${afterTotal}).`
    );
    return { added, updated: updatedCount, skipped, beforeTotal, afterTotal };
  };

  const handleImportSekolah = (rows: Array<Record<string, unknown>>) => {
    const first = rows[0] as unknown as ParsedSekolahImport | undefined;
    if (!first) return;
    const updated = StorageService.saveConfig({
      sekolah: first.sekolah.trim(),
      kepala_sekolah: cleanDuplicateGelar(first.kepala_sekolah.trim()),
      nip_kepala_sekolah: formatNip(first.nip_kepala_sekolah),
      tahun_ajaran: first.tahun_ajaran.trim(),
      semester: first.semester,
    });
    setSekolahForm({
      sekolah: updated.sekolah,
      kepala_sekolah: cleanDuplicateGelar(updated.kepala_sekolah),
      nip_kepala_sekolah: updated.nip_kepala_sekolah,
      tahun_ajaran: updated.tahun_ajaran || '2026/2027',
      semester: updated.semester || 'Ganjil',
    });
    onUpdateConfig(updated);
    onRefreshAllData();
    showSuccess('Identitas Sekolah & Kepala Sekolah berhasil diimpor dari template!');
  };

  return (
    <div className="space-y-6 pb-20 max-w-7xl mx-auto font-sans">
      {/* Toast Alert */}
      {successToast && (
        <div className="fixed top-20 right-6 z-50 p-4 rounded-2xl bg-emerald-600 text-white shadow-xl flex items-center gap-2 text-xs font-bold animate-in fade-in slide-in-from-top-4">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{successToast}</span>
        </div>
      )}

      {errorToast && (
        <div className="fixed top-20 right-6 z-50 p-4 rounded-2xl bg-rose-600 text-white shadow-xl flex items-center gap-2 text-xs font-bold animate-in fade-in slide-in-from-top-4">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorToast}</span>
        </div>
      )}

      {/* Header Banner */}
      <div className="bg-gradient-to-r from-amber-600 via-orange-600 to-amber-700 rounded-3xl p-6 sm:p-8 text-white shadow-lg">
        <div className="max-w-3xl">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/20 backdrop-blur-md text-xs font-bold mb-3 border border-white/20">
            <Sparkles className="w-3.5 h-3.5 text-amber-200" />
            <span>Pusat Input &amp; Perbaruan Data Master Sistem</span>
          </div>
          <h2 className="text-2xl sm:text-3xl font-black tracking-tight">
            Input &amp; Perbarui Data Master
          </h2>
          <p className="text-xs sm:text-sm text-amber-100 mt-1.5 leading-relaxed">
            Formulir resmi Administrator Kurikulum untuk menambah atau memperbarui data guru, mata pelajaran, kelas, jadwal mengajar, Bank CP/TP, dan identitas sekolah secara manual maupun melalui impor template Excel/CSV.
          </p>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 bg-white p-2 rounded-2xl border border-slate-200 shadow-xs">
        <button
          onClick={() => setActiveSection('guru')}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
            activeSection === 'guru'
              ? 'bg-amber-600 text-white shadow-sm'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
          }`}
        >
          <Users className="w-4 h-4" />
          <span>1. Guru &amp; Akun ({teachers.length})</span>
        </button>

        <button
          onClick={() => setActiveSection('mapel')}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
            activeSection === 'mapel'
              ? 'bg-amber-600 text-white shadow-sm'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
          }`}
        >
          <BookOpen className="w-4 h-4" />
          <span>2. Mata Pelajaran ({mapelList.length})</span>
        </button>

        <button
          onClick={() => setActiveSection('kelas')}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
            activeSection === 'kelas'
              ? 'bg-amber-600 text-white shadow-sm'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
          }`}
        >
          <Layers className="w-4 h-4" />
          <span>3. Kelas ({kelasList.length})</span>
        </button>

        <button
          onClick={() => setActiveSection('jadwal')}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
            activeSection === 'jadwal'
              ? 'bg-amber-600 text-white shadow-sm'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
          }`}
        >
          <Calendar className="w-4 h-4" />
          <span>4. Jadwal Mengajar ({jadwalList.length})</span>
        </button>

        <button
          onClick={() => setActiveSection('cptp')}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
            activeSection === 'cptp'
              ? 'bg-amber-600 text-white shadow-sm'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
          }`}
        >
          <Award className="w-4 h-4" />
          <span>5. Bank CP, TP &amp; Materi ({cptpList.length})</span>
        </button>

        <button
          onClick={() => setActiveSection('sekolah')}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
            activeSection === 'sekolah'
              ? 'bg-amber-600 text-white shadow-sm'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
          }`}
        >
          <Settings className="w-4 h-4" />
          <span>6. Identitas Sekolah &amp; Kepsek</span>
        </button>
      </div>

      {/* ========================================================================= */}
      {/* 1. SECTION: GURU & AKUN                                                   */}
      {/* ========================================================================= */}
      {activeSection === 'guru' && (
        <div className="space-y-6">
          <MasterDataImportPanel
            section="guru"
            context={importContext}
            onApplyImport={handleImportGuru}
            onNotifyError={showError}
          />
          {/* Form Input Guru */}
          <div className="bg-white rounded-3xl p-6 sm:p-7 border border-slate-200 shadow-xs space-y-5">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center font-bold">
                  <Users className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-slate-900">
                    {guruEditId ? 'Edit Data Guru' : 'Tambah / Input Guru Baru'}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {guruEditId ? `Memperbarui data guru NIP: ${guruEditId}` : 'Menambahkan dewan guru baru ke dalam database dan sistem login.'}
                  </p>
                </div>
              </div>

              {guruEditId && (
                <button
                  type="button"
                  onClick={resetGuruForm}
                  className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-100"
                >
                  Batal Edit / Tambah Baru
                </button>
              )}
            </div>

            <form onSubmit={handleSaveGuru} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Nomor Kode Guru (1 s.d. 99) *
                  </label>
                  <input
                    type="number"
                    value={guruForm.kode_guru}
                    onChange={(e) => setGuruForm({ ...guruForm, kode_guru: Number(e.target.value) })}
                    required
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold focus:ring-2 focus:ring-amber-500 font-mono"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Nama Lengkap Guru (Tanpa Gelar) *
                  </label>
                  <input
                    type="text"
                    value={guruForm.nama}
                    onChange={(e) => setGuruForm({ ...guruForm, nama: e.target.value })}
                    placeholder="Contoh: Ahmad Heru Wahyu Wibowo"
                    required
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold focus:ring-2 focus:ring-amber-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Gelar Akademik
                  </label>
                  <input
                    type="text"
                    value={guruForm.gelar}
                    onChange={(e) => setGuruForm({ ...guruForm, gelar: e.target.value })}
                    placeholder="Contoh: S.Pd, S.Kom, Gr."
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold focus:ring-2 focus:ring-amber-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Nomor Induk Pegawai (NIP) *
                  </label>
                  <input
                    type="text"
                    value={guruForm.nip}
                    onChange={(e) => setGuruForm({ ...guruForm, nip: e.target.value })}
                    onBlur={() => setGuruForm({ ...guruForm, nip: formatNip(guruForm.nip) })}
                    placeholder="Contoh: 198312162024211002 atau -"
                    required
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold focus:ring-2 focus:ring-amber-500 font-mono tracking-wide"
                  />
                  <p className="text-[10px] text-slate-400 mt-1">
                    Format angka tanpa spasi (karakter non-numerik dan spasi dibersihkan otomatis).
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Email Resmi
                  </label>
                  <input
                    type="email"
                    value={guruForm.email}
                    onChange={(e) => setGuruForm({ ...guruForm, email: e.target.value })}
                    placeholder="Contoh: ahmad.wibowo@smkn1sidayu.sch.id"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold focus:ring-2 focus:ring-amber-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Hak Akses / Role Akun
                  </label>
                  <select
                    value={guruForm.role}
                    onChange={(e) => setGuruForm({ ...guruForm, role: e.target.value as UserRole })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold focus:ring-2 focus:ring-amber-500 capitalize"
                  >
                    <option value="guru">Guru Mata Pelajaran</option>
                    <option value="kepsek">Kepala Sekolah</option>
                    <option value="admin">Administrator Kurikulum</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Kata Sandi Akun {guruEditKey ? '(Opsional - Ubah Sandi)' : '(Opsional)'}
                  </label>
                  <input
                    type="password"
                    value={guruForm.password}
                    onChange={(e) => setGuruForm({ ...guruForm, password: e.target.value })}
                    placeholder={guruEditKey ? 'Kosongkan agar sandi tidak berubah' : 'Min. 6 karakter (kosongkan untuk sandi awal)'}
                    autoComplete="new-password"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold focus:ring-2 focus:ring-amber-500 font-mono"
                  />
                  <p className="text-[10px] text-slate-400 mt-0.5">
                    {guruEditKey
                      ? 'Biarkan kosong agar kata sandi pengguna saat ini tetap aman dan tidak berubah.'
                      : 'Kosongkan untuk sandi awal guru, atau isi minimal 6 karakter.'}
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Mata Pelajaran yang Diampu (Pilih):
                  </label>
                  <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto p-2 bg-slate-50 border border-slate-200 rounded-xl">
                    {mapelList.map((m) => {
                      const isChecked = guruForm.mapel_diampu.includes(m.kode);
                      return (
                        <button
                          key={m.kode}
                          type="button"
                          onClick={() => {
                            if (isChecked) {
                              setGuruForm({ ...guruForm, mapel_diampu: guruForm.mapel_diampu.filter((c) => c !== m.kode) });
                            } else {
                              setGuruForm({ ...guruForm, mapel_diampu: [...guruForm.mapel_diampu, m.kode] });
                            }
                          }}
                          className={`px-2 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                            isChecked
                              ? 'bg-emerald-600 text-white shadow-2xs'
                              : 'bg-white text-slate-700 border border-slate-200 hover:border-emerald-400'
                          }`}
                        >
                          {m.kode} - {m.nama}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="submit"
                  className="px-6 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold transition-all shadow-md flex items-center gap-2 cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  <span>{guruEditId ? 'Simpan Perubahan Guru' : 'Simpan Guru Baru'}</span>
                </button>
              </div>
            </form>
          </div>

          {/* Tabel Daftar Guru yang Ada */}
          <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-extrabold text-slate-900">
                Daftar Dewan Guru &amp; Akun Terdaftar ({teachers.length} Guru)
              </h4>
              <button
                type="button"
                disabled={teachers.length === 0}
                onClick={() => setClearConfirmTarget('guru')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 disabled:opacity-40 disabled:cursor-not-allowed text-rose-700 border border-rose-200 text-xs font-bold transition-colors cursor-pointer"
                title="Bersihkan semua data guru sekaligus"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Bersihkan Semua Data</span>
              </button>
            </div>

            <div className="overflow-x-auto border border-slate-200 rounded-2xl max-h-96 overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-100 text-slate-800 font-bold sticky top-0 uppercase text-[10px]">
                  <tr className="border-b border-slate-200">
                    <th className="p-3 w-14 text-center">Kode</th>
                    <th className="p-3">Nama Lengkap</th>
                    <th className="p-3">NIP</th>
                    <th className="p-3">Mapel Diampu</th>
                    <th className="p-3 w-32 text-center">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {teachers.map((t) => (
                    <tr key={t.nip + t.kode_guru} className="hover:bg-slate-50">
                      <td className="p-3 text-center font-mono font-bold bg-slate-50/50">#{t.kode_guru}</td>
                      <td className="p-3">
                        <span className="font-bold text-slate-900 block">{formatNamaDenganGelar(t.nama, t.gelar)}</span>
                        <span className="text-[10px] text-slate-400 font-mono">{t.email}</span>
                      </td>
                      <td className="p-3 font-mono text-slate-700">{t.nip}</td>
                      <td className="p-3">
                        <div className="flex flex-wrap gap-1">
                          {(t.mapel_diampu || ['-']).map((m) => (
                            <span key={m} className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 font-bold text-[10px] border border-emerald-100">
                              {m}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="p-3 text-center">
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleEditGuru(t)}
                            className="p-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 transition-colors cursor-pointer"
                            title="Edit data guru"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteGuru(t.nip, t.nama, t.kode_guru)}
                            className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 transition-colors cursor-pointer"
                            title="Hapus guru"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 2. SECTION: MATA PELAJARAN                                                */}
      {/* ========================================================================= */}
      {activeSection === 'mapel' && (
        <div className="space-y-6">
          <MasterDataImportPanel
            section="mapel"
            context={importContext}
            onApplyImport={handleImportMapel}
            onNotifyError={showError}
          />
          <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-xs space-y-4">
            <h3 className="text-base font-extrabold text-slate-900">
              {mapelEditKode ? 'Edit Mata Pelajaran' : 'Tambah Mata Pelajaran Baru'}
            </h3>

            <form onSubmit={handleSaveMapel} className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Kode Mapel *</label>
                <input
                  type="text"
                  value={mapelForm.kode}
                  onChange={(e) => setMapelForm({ ...mapelForm, kode: e.target.value.toUpperCase() })}
                  placeholder="Contoh: KKA"
                  required
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono font-bold uppercase"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-slate-700 mb-1">Nama Mata Pelajaran *</label>
                <input
                  type="text"
                  value={mapelForm.nama}
                  onChange={(e) => setMapelForm({ ...mapelForm, nama: e.target.value })}
                  placeholder="Contoh: Koding dan Kecerdasan Artifisial"
                  required
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Kelompok</label>
                <select
                  value={mapelForm.kelompok}
                  onChange={(e) => setMapelForm({ ...mapelForm, kelompok: e.target.value as MapelItem['kelompok'] })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold"
                >
                  <option value="Umum">Umum</option>
                  <option value="Kejuruan">Kejuruan</option>
                  <option value="Bimbingan">Bimbingan</option>
                </select>
              </div>

              <div className="sm:col-span-4 flex justify-end gap-2 pt-2">
                {mapelEditKode && (
                  <button
                    type="button"
                    onClick={() => {
                      setMapelEditKode(null);
                      setMapelForm({ kode: '', nama: '', kelompok: 'Kejuruan' });
                    }}
                    className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50"
                  >
                    Batal
                  </button>
                )}
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shadow-sm flex items-center gap-1.5"
                >
                  <Save className="w-4 h-4" />
                  <span>Simpan Mata Pelajaran</span>
                </button>
              </div>
            </form>
          </div>

          <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-extrabold text-slate-900">
                Daftar Mata Pelajaran Terdaftar ({mapelList.length} Mapel)
              </h4>
              <button
                type="button"
                disabled={mapelList.length === 0}
                onClick={() => setClearConfirmTarget('mapel')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 disabled:opacity-40 disabled:cursor-not-allowed text-rose-700 border border-rose-200 text-xs font-bold transition-colors cursor-pointer"
                title="Bersihkan semua data mata pelajaran sekaligus"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Bersihkan Semua Data</span>
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {mapelList.map((m) => (
                <div key={m.kode} className="p-3.5 rounded-2xl border border-slate-200 bg-slate-50 flex items-center justify-between">
                  <div>
                    <span className="px-2 py-0.5 rounded bg-emerald-600 text-white font-mono font-bold text-[10px]">
                      {m.kode}
                    </span>
                    <h5 className="font-extrabold text-xs text-slate-900 mt-1">{m.nama}</h5>
                    <span className="text-[10px] text-slate-500">{m.kelompok || 'Kejuruan'}</span>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleEditMapel(m)}
                      className="p-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 hover:text-emerald-600"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteMapel(m.kode, m.nama)}
                      className="p-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 hover:text-rose-600"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 3. SECTION: KELAS                                                         */}
      {/* ========================================================================= */}
      {activeSection === 'kelas' && (
        <div className="space-y-6">
          <MasterDataImportPanel
            section="kelas"
            context={importContext}
            onApplyImport={handleImportKelas}
            onNotifyError={showError}
          />
          <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-xs space-y-4">
            <h3 className="text-base font-extrabold text-slate-900">
              {kelasEditId ? 'Edit Kelas' : 'Tambah Kelas Baru'}
            </h3>

            <form onSubmit={handleSaveKelas} className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Nama Kelas *</label>
                <input
                  type="text"
                  value={kelasForm.nama}
                  onChange={(e) => setKelasForm({ ...kelasForm, nama: e.target.value })}
                  placeholder="Contoh: X TKJ 3"
                  required
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold uppercase"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Jurusan</label>
                <select
                  value={kelasForm.jurusan}
                  onChange={(e) => setKelasForm({ ...kelasForm, jurusan: e.target.value as KelasItem['jurusan'] })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold"
                >
                  <option value="TKJ">TKJ (Teknik Komputer &amp; Jaringan)</option>
                  <option value="TKR">TKR (Teknik Kendaraan Ringan)</option>
                  <option value="APHPi">APHPi (Agribisnis Pengolahan Hasil Perikanan)</option>
                  <option value="TITL">TITL (Teknik Instalasi Tenaga Listrik)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Tingkat</label>
                <select
                  value={kelasForm.tingkat}
                  onChange={(e) => setKelasForm({ ...kelasForm, tingkat: e.target.value as KelasItem['tingkat'] })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold"
                >
                  <option value="X">Kelas X</option>
                  <option value="XI">Kelas XI</option>
                  <option value="XII">Kelas XII</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Jumlah Siswa</label>
                <input
                  type="number"
                  value={kelasForm.jumlah_siswa}
                  onChange={(e) => setKelasForm({ ...kelasForm, jumlah_siswa: Number(e.target.value) })}
                  required
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold"
                />
              </div>

              <div className="sm:col-span-4 flex justify-end gap-2 pt-2">
                {kelasEditId && (
                  <button
                    type="button"
                    onClick={() => {
                      setKelasEditId(null);
                      setKelasForm({ id: '', nama: '', jurusan: 'TKJ', tingkat: 'X', jumlah_siswa: 36 });
                    }}
                    className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50"
                  >
                    Batal
                  </button>
                )}
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shadow-sm flex items-center gap-1.5"
                >
                  <Save className="w-4 h-4" />
                  <span>Simpan Kelas</span>
                </button>
              </div>
            </form>
          </div>

          <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-extrabold text-slate-900">
                Daftar Kelas Terdaftar ({kelasList.length} Kelas)
              </h4>
              <button
                type="button"
                disabled={kelasList.length === 0}
                onClick={() => setClearConfirmTarget('kelas')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 disabled:opacity-40 disabled:cursor-not-allowed text-rose-700 border border-rose-200 text-xs font-bold transition-colors cursor-pointer"
                title="Bersihkan semua data kelas sekaligus"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Bersihkan Semua Data</span>
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
              {kelasList.map((k) => (
                <div key={k.id} className="p-3.5 rounded-2xl border border-slate-200 bg-slate-50 flex items-center justify-between">
                  <div>
                    <h5 className="font-extrabold text-sm text-slate-900">{k.nama}</h5>
                    <span className="text-[10px] text-emerald-700 font-bold">{k.jurusan} • Tingkat {k.tingkat}</span>
                    <span className="block text-[10px] text-slate-500">{k.jumlah_siswa} Siswa</span>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleEditKelas(k)}
                      className="p-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 hover:text-emerald-600"
                    >
                      <Edit2 className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteKelas(k.id, k.nama)}
                      className="p-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 hover:text-rose-600"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 4. SECTION: JADWAL MENGAJAR                                               */}
      {/* ========================================================================= */}
      {activeSection === 'jadwal' && (
        <div className="space-y-6">
          <MasterDataImportPanel
            section="jadwal"
            context={importContext}
            onApplyImport={handleImportJadwal}
            onNotifyError={showError}
          />
          <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-xs space-y-4">
            <h3 className="text-base font-extrabold text-slate-900">
              {jadwalEditId ? 'Edit Jadwal Mengajar' : 'Tambah Jadwal Mengajar Baru'}
            </h3>

            <form onSubmit={handleSaveJadwal} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Guru Pengampu *</label>
                  <select
                    value={jadwalForm.guru_nip}
                    onChange={(e) => {
                      const g = teachers.find((t) => t.nip === e.target.value);
                      setJadwalForm({
                        ...jadwalForm,
                        guru_nip: e.target.value,
                        guru_nama: g ? g.nama : '',
                      });
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold"
                  >
                    {teachers.map((t) => (
                      <option key={`${t.kode_guru}-${t.nip}`} value={t.nip}>
                        #{t.kode_guru} {t.nama}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Hari *</label>
                  <select
                    value={jadwalForm.hari}
                    onChange={(e) => setJadwalForm({ ...jadwalForm, hari: e.target.value as JadwalMengajar['hari'] })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold"
                  >
                    {(['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat'] as const).map((h) => (
                      <option key={h} value={h}>{h}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Kelas *</label>
                  <select
                    value={jadwalForm.kelas}
                    onChange={(e) => setJadwalForm({ ...jadwalForm, kelas: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold"
                  >
                    {kelasList.map((k) => (
                      <option key={k.id} value={k.nama}>{k.nama}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Mata Pelajaran *</label>
                  <select
                    value={jadwalForm.mapel_kode}
                    onChange={(e) => {
                      const m = mapelList.find((item) => item.kode === e.target.value);
                      setJadwalForm({
                        ...jadwalForm,
                        mapel_kode: e.target.value,
                        mapel_nama: m ? m.nama : '',
                      });
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold"
                  >
                    {mapelList.map((m) => (
                      <option key={m.kode} value={m.kode}>
                        {m.kode} - {m.nama}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Jam Pelajaran &amp; Waktu *</label>
                  <input
                    type="text"
                    value={jadwalForm.jam_ke}
                    onChange={(e) => setJadwalForm({ ...jadwalForm, jam_ke: e.target.value })}
                    placeholder="Contoh: Jam 1 - 4 (07.00 - 09.40)"
                    required
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Materi Pokok Default</label>
                <input
                  type="text"
                  value={jadwalForm.materi_pokok || ''}
                  onChange={(e) => setJadwalForm({ ...jadwalForm, materi_pokok: e.target.value })}
                  placeholder="Contoh: Konfigurasi VLAN dan Routing Dinamis"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                {jadwalEditId && (
                  <button
                    type="button"
                    onClick={() => setJadwalEditId(null)}
                    className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50"
                  >
                    Batal
                  </button>
                )}
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shadow-sm flex items-center gap-1.5"
                >
                  <Save className="w-4 h-4" />
                  <span>Simpan Jadwal Mengajar</span>
                </button>
              </div>
            </form>
          </div>

          <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-extrabold text-slate-900">
                Daftar Jadwal Mengajar Terdaftar ({jadwalList.length} Jadwal)
              </h4>
              <button
                type="button"
                disabled={jadwalList.length === 0}
                onClick={() => setClearConfirmTarget('jadwal')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 disabled:opacity-40 disabled:cursor-not-allowed text-rose-700 border border-rose-200 text-xs font-bold transition-colors cursor-pointer"
                title="Bersihkan semua jadwal mengajar sekaligus"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Bersihkan Semua Data</span>
              </button>
            </div>
            <div className="overflow-x-auto border border-slate-200 rounded-2xl max-h-96 overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-100 text-slate-800 font-bold sticky top-0 uppercase text-[10px]">
                  <tr className="border-b border-slate-200">
                    <th className="p-3">Hari &amp; Jam</th>
                    <th className="p-3">Kelas</th>
                    <th className="p-3">Mata Pelajaran</th>
                    <th className="p-3">Guru Pengampu</th>
                    <th className="p-3 w-28 text-center">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {jadwalList.map((j) => (
                    <tr key={j.id} className="hover:bg-slate-50">
                      <td className="p-3 font-semibold text-slate-900">
                        <span className="font-bold block">{j.hari}</span>
                        <span className="text-[10px] text-slate-500 font-mono">{j.jam_ke}</span>
                      </td>
                      <td className="p-3 font-bold text-emerald-700">{j.kelas}</td>
                      <td className="p-3">
                        <span className="font-bold text-slate-900 block">{j.mapel_nama}</span>
                        <span className="text-[10px] text-slate-400 font-mono">{j.mapel_kode}</span>
                      </td>
                      <td className="p-3 font-medium text-slate-800">{j.guru_nama}</td>
                      <td className="p-3 text-center">
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleEditJadwal(j)}
                            className="p-1.5 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                            title="Edit jadwal"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteJadwal(j.id)}
                            className="p-1.5 rounded-lg bg-rose-50 text-rose-700 hover:bg-rose-100"
                            title="Hapus jadwal"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 5. SECTION: BANK CP, TP & MATERI POKOK                                    */}
      {/* ========================================================================= */}
      {activeSection === 'cptp' && (
        <div className="space-y-6">
          <MasterDataImportPanel
            section="cptp"
            context={importContext}
            onApplyImport={handleImportCPTP}
            onNotifyError={showError}
            defaultMode="append"
            autoApplyDefault
          />
          {/* Form Input CP/TP & Materi */}
          <div className="bg-white rounded-3xl p-6 sm:p-7 border border-slate-200 shadow-xs space-y-5">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center font-bold">
                  <Award className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-slate-900">
                    {cptpEditId ? 'Edit Bank CP, TP & Materi' : 'Tambah Bank CP, TP & Materi Baru'}
                  </h3>
                  <p className="text-xs text-slate-500">
                    Materi dan CP/TP yang dimasukkan di sini dapat langsung dipilih oleh Guru tanpa mengetik manual saat mengisi jurnal.
                  </p>
                </div>
              </div>
            </div>

            <form onSubmit={handleSaveCPTP} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-sm sm:text-xs font-bold text-slate-700 mb-1">Mata Pelajaran *</label>
                  <select
                    value={cptpForm.mapel_kode}
                    onChange={(e) => setCptpForm({ ...cptpForm, mapel_kode: e.target.value })}
                    className="w-full min-h-[44px] sm:min-h-0 px-3 py-2.5 sm:py-2 rounded-xl border border-slate-300 sm:border-slate-200 text-base sm:text-xs font-semibold text-slate-900 bg-white"
                  >
                    {mapelList.map((m) => (
                      <option key={m.kode} value={m.kode}>
                        {m.kode} - {m.nama}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-sm sm:text-xs font-bold text-slate-700 mb-1">Fase Kurikulum</label>
                  <select
                    value={cptpForm.fase}
                    onChange={(e) => setCptpForm({ ...cptpForm, fase: e.target.value as any })}
                    className="w-full min-h-[44px] sm:min-h-0 px-3 py-2.5 sm:py-2 rounded-xl border border-slate-300 sm:border-slate-200 text-base sm:text-xs font-semibold text-slate-900 bg-white"
                  >
                    <option value="E">Fase E (Kelas X)</option>
                    <option value="F">Fase F (Kelas XI &amp; XII)</option>
                    <option value="E/F">Fase E/F (Semua Tingkat)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-sm sm:text-xs font-bold text-slate-700 mb-1">Elemen Kurikulum</label>
                  <input
                    type="text"
                    value={cptpForm.elemen}
                    onChange={(e) => updateCptpField({ elemen: e.target.value })}
                    placeholder="Contoh: Perencanaan & Pengalamatan Jaringan"
                    className="w-full min-h-[44px] sm:min-h-0 px-3 py-2.5 sm:py-2 rounded-xl border border-slate-300 sm:border-slate-200 text-base sm:text-xs font-semibold text-slate-900 bg-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-sm sm:text-xs font-bold text-slate-700 mb-1">
                  Materi Pokok Pembelajaran (Akan Muncul Otomatis untuk Guru) *
                </label>
                <input
                  type="text"
                  value={cptpForm.materi_pokok || ''}
                  onChange={(e) => updateCptpField({ materi_pokok: e.target.value })}
                  placeholder="Contoh: Konfigurasi VLAN & Inter-VLAN Routing pada Switch Manageable"
                  required
                  className="w-full min-h-[44px] sm:min-h-0 px-3 py-2.5 sm:py-2 rounded-xl border border-slate-300 sm:border-slate-200 text-base sm:text-xs font-bold text-emerald-950 bg-white"
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm sm:text-xs font-bold text-slate-700 mb-1">
                    Capaian Pembelajaran (CP) *
                  </label>
                  <textarea
                    rows={3}
                    value={cptpForm.cp}
                    onChange={(e) => updateCptpField({ cp: e.target.value })}
                    placeholder="Contoh: Peserta didik mampu merencanakan topologi dan arsitektur jaringan..."
                    required
                    className="w-full p-3 rounded-xl border border-slate-300 sm:border-slate-200 text-sm sm:text-xs text-slate-900 leading-relaxed bg-white"
                  />
                </div>

                <div>
                  <label className="block text-sm sm:text-xs font-bold text-slate-700 mb-1">
                    Tujuan Pembelajaran (TP) *
                  </label>
                  <textarea
                    rows={3}
                    value={cptpForm.tp}
                    onChange={(e) => updateCptpField({ tp: e.target.value })}
                    placeholder="Contoh: 1. Mengkonfigurasi VLAN dan Trunking. 2. Troubleshooting koneksi..."
                    required
                    className="w-full p-3 rounded-xl border border-slate-300 sm:border-slate-200 text-sm sm:text-xs text-slate-900 leading-relaxed bg-white"
                  />
                </div>
              </div>

              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                  <div className="flex items-center gap-2">
                    <label className="block text-xs font-bold text-slate-700">
                      Alur Tujuan Pembelajaran (ATP) / Tahapan Belajar
                    </label>
                    {isAtpAutoMode && cptpForm.atp && (
                      <span className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold">
                        Otomatis Mindmap 1 Baris
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={handleGenerateAutoATP}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-[11px] font-bold transition-colors cursor-pointer"
                    title="Susun mindmap ATP singkat 1 baris dari Bedah TP (KKO + Lingkup Materi)"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-amber-600" />
                    <span>Buat Otomatis dari TP</span>
                  </button>
                </div>

                {tpAnalysis.tahapan.length > 0 && (
                  <div className="mb-2 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200/80 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-slate-600">
                      <span>
                        <strong className="text-slate-700">KKO:</strong>{' '}
                        {tpAnalysis.kompetensi.map((k) => `${k.verb} (${k.category})`).join(', ')}
                      </span>
                      <span className="text-slate-300">•</span>
                      <span>
                        <strong className="text-slate-700">Materi:</strong>{' '}
                        {tpAnalysis.lingkupMateri.join(' • ')}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {tpAnalysis.tahapan.map((t, idx) => (
                        <React.Fragment key={t.tahap}>
                          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-amber-200/80 shadow-2xs text-[10.5px]">
                            <span className="font-extrabold text-amber-800 whitespace-nowrap">
                              Tahap {t.tahap} ({t.label}):
                            </span>
                            <span className="text-slate-700 font-medium">{t.uraian}</span>
                          </div>
                          {idx < tpAnalysis.tahapan.length - 1 && (
                            <span className="text-amber-600 font-black text-xs px-0.5 select-none">
                              --&gt;
                            </span>
                          )}
                        </React.Fragment>
                      ))}
                    </div>
                  </div>
                )}

                <input
                  type="text"
                  value={cptpForm.atp}
                  onChange={(e) => {
                    const val = e.target.value;
                    setIsAtpAutoMode(val.trim() === '');
                    setCptpForm((prev) => ({ ...prev, atp: val }));
                  }}
                  placeholder="Contoh: Tahap 1 (Konsep): Dasar VLAN --> Tahap 2 (Pendalaman): Cara kerja switch --> Tahap 3 (Penerapan): Mengkonfigurasi & uji"
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-xs font-medium text-slate-800"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                {cptpEditId && (
                  <button
                    type="button"
                    onClick={resetCptpForm}
                    className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
                  >
                    Batal
                  </button>
                )}
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shadow-sm flex items-center gap-1.5 cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  <span>{cptpEditId ? 'Simpan Perubahan CP/TP' : 'Tambahkan ke Bank CP & Materi'}</span>
                </button>
              </div>
            </form>
          </div>

          {/* List of CP/TP and Materi */}
          <div className="bg-white rounded-3xl p-4 sm:p-6 border border-slate-200 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h4 className="text-base sm:text-sm font-extrabold text-slate-900">
                  Daftar Bank CP, TP &amp; Materi Pembelajaran ({cptpList.length} Item Tersedia)
                </h4>
                <p className="text-sm sm:text-xs text-slate-600 sm:text-slate-500">
                  Semua materi di bawah ini siap dipilih instan oleh Guru tanpa mengetik ulang.
                </p>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                <select
                  value={cptpFilterMapel}
                  onChange={(e) => setCptpFilterMapel(e.target.value)}
                  className="min-h-[44px] sm:min-h-0 px-3 py-2 sm:py-1.5 rounded-xl border border-slate-300 sm:border-slate-200 text-base sm:text-xs font-bold bg-slate-50 text-slate-900"
                >
                  <option value="all">Semua Mata Pelajaran</option>
                  {mapelList.map((m) => (
                    <option key={m.kode} value={m.kode}>
                      {m.kode} - {m.nama}
                    </option>
                  ))}
                </select>

                <div className="relative">
                  <input
                    type="text"
                    value={cptpSearch}
                    onChange={(e) => setCptpSearch(e.target.value)}
                    placeholder="Cari materi / CP..."
                    className="min-h-[44px] sm:min-h-0 pl-8 sm:pl-7 pr-3 py-2 sm:py-1.5 rounded-xl border border-slate-300 sm:border-slate-200 text-base sm:text-xs w-full sm:w-48 bg-white text-slate-900"
                  />
                  <Search className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-slate-400 absolute left-2.5 sm:left-2 top-3 sm:top-2.5" />
                </div>

                <button
                  type="button"
                  disabled={cptpList.length === 0}
                  onClick={() => setClearConfirmTarget('cptp')}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-0 px-3 py-2 sm:py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 disabled:opacity-40 disabled:cursor-not-allowed text-rose-700 border border-rose-200 text-xs font-bold whitespace-nowrap transition-colors cursor-pointer"
                  title="Bersihkan semua data Bank CP, TP & Materi sekaligus"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Bersihkan Semua Data</span>
                </button>
              </div>
            </div>

            <div className="space-y-5 max-h-[560px] overflow-y-auto pr-1">
              {(() => {
                const filteredCptp = cptpList.filter((item) => {
                  if (cptpFilterMapel !== 'all' && item.mapel_kode !== cptpFilterMapel) return false;
                  if (cptpSearch) {
                    const q = cptpSearch.toLowerCase();
                    return (
                      (item.materi_pokok || '').toLowerCase().includes(q) ||
                      resolveCanonicalElemen(item).toLowerCase().includes(q) ||
                      item.elemen.toLowerCase().includes(q) ||
                      item.cp.toLowerCase().includes(q) ||
                      item.tp.toLowerCase().includes(q) ||
                      item.mapel_kode.toLowerCase().includes(q)
                    );
                  }
                  return true;
                });

                if (filteredCptp.length === 0) {
                  return (
                    <div className="text-center py-8 text-sm sm:text-xs text-slate-500">
                      Tidak ada data CP/TP yang sesuai dengan filter atau pencarian.
                    </div>
                  );
                }

                const groupedByMapel = groupCptpByMapelAndElemen(filteredCptp, mapelList);

                return groupedByMapel.map((mapelGroup) => (
                  <div key={mapelGroup.mapel_kode} className="space-y-3">
                    {cptpFilterMapel === 'all' && (
                      <div className="flex items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-slate-900 text-white">
                        <span className="text-xs font-extrabold">
                          {mapelGroup.mapel_kode} - {mapelGroup.mapel_nama}
                        </span>
                        <span className="text-[11px] font-semibold text-slate-300 tabular-nums">
                          {mapelGroup.totalItems} Item
                        </span>
                      </div>
                    )}

                    {mapelGroup.elemenGroups.map((elemenGroup) => (
                      <div key={`${mapelGroup.mapel_kode}-${elemenGroup.elemen}`} className="space-y-2.5">
                        <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-emerald-50/90 border border-emerald-200/80">
                          <span className="text-xs font-extrabold text-emerald-950">
                            Elemen: {elemenGroup.elemen}
                          </span>
                          <span className="text-[11px] font-bold text-emerald-700 tabular-nums shrink-0">
                            {elemenGroup.items.length} Materi
                          </span>
                        </div>

                        {elemenGroup.items.map((item) => {
                          const mapelObj = mapelList.find((m) => m.kode === item.mapel_kode);
                          return (
                            <div
                              key={item.id}
                              className="p-4 rounded-2xl border border-slate-200 bg-slate-50/60 hover:bg-slate-50 transition-all space-y-2.5"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="px-2 py-0.5 rounded-lg bg-emerald-100 text-emerald-800 text-xs sm:text-[11px] font-bold">
                                    {mapelObj ? `${item.mapel_kode} - ${mapelObj.nama}` : item.mapel_kode}
                                  </span>
                                  <span className="px-2 py-0.5 rounded-lg bg-purple-100 text-purple-800 text-xs sm:text-[10px] font-bold">
                                    Fase {item.fase}
                                  </span>
                                  <span className="text-[13px] sm:text-xs font-semibold text-slate-700 sm:text-slate-600 leading-snug">
                                    • Elemen: {elemenGroup.elemen}
                                  </span>
                                </div>

                                <div className="flex items-center gap-1.5 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => handleEditCPTP(item)}
                                    className="p-2 sm:p-1.5 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100 cursor-pointer"
                                    title="Edit CP/TP & Materi"
                                  >
                                    <Edit2 className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteCPTP(item.id)}
                                    className="p-2 sm:p-1.5 rounded-lg bg-rose-50 text-rose-700 hover:bg-rose-100 cursor-pointer"
                                    title="Hapus"
                                  >
                                    <Trash2 className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                                  </button>
                                </div>
                              </div>

                              {item.materi_pokok && (
                                <div>
                                  <span className="text-[11px] sm:text-[10px] font-bold uppercase tracking-wider text-slate-500 sm:text-slate-400 block">
                                    Materi Pokok:
                                  </span>
                                  <p className="text-[15px] sm:text-xs font-extrabold text-emerald-950 leading-snug">
                                    {item.materi_pokok}
                                  </p>
                                </div>
                              )}

                              <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
                                <div className="p-3 sm:p-2.5 rounded-xl bg-white border border-slate-200">
                                  <span className="text-[11px] sm:text-[10px] font-bold uppercase tracking-wider text-emerald-700 block mb-0.5">
                                    Capaian Pembelajaran (CP):
                                  </span>
                                  <p className="text-[13px] sm:text-[11px] text-slate-800 sm:text-slate-700 leading-relaxed line-clamp-3">
                                    {item.cp}
                                  </p>
                                </div>

                                <div className="p-3 sm:p-2.5 rounded-xl bg-white border border-slate-200">
                                  <span className="text-[11px] sm:text-[10px] font-bold uppercase tracking-wider text-purple-700 block mb-0.5">
                                    Tujuan Pembelajaran (TP):
                                  </span>
                                  <p className="text-[13px] sm:text-[11px] text-slate-800 sm:text-slate-700 leading-relaxed line-clamp-3 whitespace-pre-line">
                                    {item.tp}
                                  </p>
                                </div>
                              </div>

                              {item.atp && (
                                <div className="text-[13px] sm:text-[11px] text-slate-600 sm:text-slate-500 font-mono leading-relaxed">
                                  <strong className="text-slate-800 sm:text-slate-700">ATP:</strong> {item.atp}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                ));
              })()}
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 6. SECTION: IDENTITAS SEKOLAH & KEPALA SEKOLAH                            */}
      {/* ========================================================================= */}
      {activeSection === 'sekolah' && (
        <div className="space-y-6">
          <MasterDataImportPanel
            section="sekolah"
            context={importContext}
            onApplyImport={handleImportSekolah}
            onNotifyError={showError}
            singleRecord
          />
          <div className="bg-white rounded-3xl p-6 sm:p-7 border border-slate-200 shadow-xs space-y-5">
          <div className="flex items-center gap-2.5 pb-3 border-b border-slate-100">
            <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center font-bold">
              <Settings className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-slate-900">
                Perbarui Identitas Sekolah &amp; Kepala Sekolah
              </h3>
              <p className="text-xs text-slate-500">
                Data ini akan otomatis tercantum pada kop surat cetak, tanda tangan resmi, dan rekapitulasi jurnal.
              </p>
            </div>
          </div>

          <form onSubmit={handleSaveSekolah} className="space-y-4 max-w-2xl">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Nama Sekolah Resmi *
              </label>
              <input
                type="text"
                value={sekolahForm.sekolah}
                onChange={(e) => setSekolahForm({ ...sekolahForm, sekolah: e.target.value })}
                required
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Nama Kepala Sekolah (Lengkap dengan Gelar) *
                </label>
                <input
                  type="text"
                  value={sekolahForm.kepala_sekolah}
                  onChange={(e) => setSekolahForm({ ...sekolahForm, kepala_sekolah: e.target.value })}
                  required
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  NIP Kepala Sekolah *
                </label>
                <input
                  type="text"
                  value={sekolahForm.nip_kepala_sekolah}
                  onChange={(e) => setSekolahForm({ ...sekolahForm, nip_kepala_sekolah: e.target.value })}
                  onBlur={() => setSekolahForm({ ...sekolahForm, nip_kepala_sekolah: formatNip(sekolahForm.nip_kepala_sekolah) })}
                  placeholder="Contoh: 197208311997022004"
                  required
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-mono font-semibold tracking-wide"
                />
                <p className="text-[10px] text-slate-400 mt-1">
                  Format angka tanpa spasi (spasi dan karakter non-numerik dibersihkan otomatis).
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Tahun Ajaran Aktif
                </label>
                <input
                  type="text"
                  value={sekolahForm.tahun_ajaran}
                  onChange={(e) => setSekolahForm({ ...sekolahForm, tahun_ajaran: e.target.value })}
                  placeholder="Contoh: 2026/2027"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Semester Aktif
                </label>
                <select
                  value={sekolahForm.semester}
                  onChange={(e) => setSekolahForm({ ...sekolahForm, semester: e.target.value as any })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold"
                >
                  <option value="Ganjil">Semester Ganjil</option>
                  <option value="Genap">Semester Genap</option>
                </select>
              </div>
            </div>

            <div className="pt-2">
              <button
                type="submit"
                className="px-6 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shadow-md flex items-center gap-2 cursor-pointer"
              >
                <Save className="w-4 h-4" />
                <span>Simpan Perubahan Identitas Sekolah</span>
              </button>
            </div>
          </form>
        </div>
        </div>
      )}

      {/* Modal Konfirmasi Bersihkan Semua Data (Poin 1-5) */}
      {clearConfirmTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-11 h-11 rounded-2xl bg-rose-100 text-rose-700 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-extrabold text-slate-900">
                  Bersihkan Semua Data{' '}
                  {clearConfirmTarget === 'guru'
                    ? 'Guru & Akun'
                    : clearConfirmTarget === 'mapel'
                    ? 'Mata Pelajaran'
                    : clearConfirmTarget === 'kelas'
                    ? 'Kelas'
                    : clearConfirmTarget === 'jadwal'
                    ? 'Jadwal Mengajar'
                    : 'Bank CP, TP & Materi'}
                  ?
                </h3>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  {clearConfirmTarget === 'guru'
                    ? `Seluruh ${teachers.length} data guru akan dihapus dari daftar sehingga Anda dapat mengimpor data baru yang bersih dari template. Akun Admin dan Kepala Sekolah tetap dipertahankan agar akses login tetap aman.`
                    : clearConfirmTarget === 'mapel'
                    ? `Seluruh ${mapelList.length} mata pelajaran akan dikosongkan. Anda dapat mengimpor ulang daftar mata pelajaran baru melalui template Excel/CSV.`
                    : clearConfirmTarget === 'kelas'
                    ? `Seluruh ${kelasList.length} data kelas akan dikosongkan. Anda dapat mengimpor ulang daftar kelas baru melalui template Excel/CSV.`
                    : clearConfirmTarget === 'jadwal'
                    ? `Seluruh ${jadwalList.length} jadwal mengajar akan dikosongkan. Anda dapat mengimpor ulang jadwal baru melalui template Excel/CSV.`
                    : `Seluruh ${cptpList.length} data Bank CP, TP & Materi akan dihapus dari daftar dan disinkronkan ke cloud. Anda dapat menambahkan atau mengimpor data baru kembali melalui template Excel/CSV.`}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setClearConfirmTarget(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleConfirmClearAll}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-sm cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Ya, Bersihkan Semua</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
