import * as XLSX from 'xlsx';
import {
  JurnalPembelajaran,
  User,
  Guru,
  KelasItem,
  MapelItem,
  JadwalMengajar,
  KurikulumCPTP,
  AppConfig,
  UserRole,
  DeepLearningData,
} from '../types';
import {
  INITIAL_CONFIG,
  INITIAL_USERS,
  INITIAL_GURU,
  INITIAL_KELAS,
  INITIAL_MAPEL,
  INITIAL_CP_TP,
  INITIAL_JADWAL,
  INITIAL_JURNAL,
} from '../data/initialDatabase';
import { DEFAULT_LOGO_SIDAYU, DEFAULT_LOGO_JATIM } from '../data/defaultLogos';
import {
  syncJurnalToFirebase,
  syncJurnalsBatchToFirebase,
  syncUserToFirebase,
  syncConfigToFirebase,
  sanitizeJurnalForFirestore,
  sanitizeSafeHttpsUrl,
  sanitizeSpreadsheetId,
  deleteJurnalsFromFirebase,
  deleteAllJurnalsFromFirebase,
  getDeletedSeedIds,
  addDeletedSeedIds,
  SEED_JURNAL_IDS,
  getDeletedSeedCptpIds,
  SEED_CPTP_IDS,
  isLegacyNonLampiranCptp,
  syncCredentialToFirebase,
  fetchCredentialFromFirebase,
  getPendingCredentialSyncQueue,
  flushPendingCredentialSyncs,
  pickPreservedDokumentasi,
  deleteJurnalPhotosFromFirebase,
} from './firebaseService';
import { GasService } from './gasService';
import { formatNip, normalizeNip } from '../utils/nipFormatter';
import { cleanDuplicateGelar } from '../utils/nameFormatter';
import {
  UserCredentialRecord,
  hashPassword,
  verifyPasswordHash,
  getInitialDefaultPasswordForRole,
} from '../utils/passwordCrypto';
import {
  generateAutoSupervisiDeepLearning,
  generateAutoSupervisiPayload,
} from '../utils/narrativeGenerator';

const STORAGE_KEYS = {
  CONFIG: 'ejurnal_config_v1',
  USERS: 'ejurnal_users_v1',
  CREDENTIALS: 'ejurnal_credentials_v1',
  ACTIVE_SESSION: 'ejurnal_active_session_v1',
  GURU: 'ejurnal_guru_v1',
  KELAS: 'ejurnal_kelas_v1',
  MAPEL: 'ejurnal_mapel_v1',
  CP_TP: 'ejurnal_cptp_v1',
  JADWAL: 'ejurnal_jadwal_v1',
  JURNAL: 'ejurnal_jurnal_v1',
  LOCK: 'ejurnal_lock_service_v1',
  DRAFT_PREFIX: 'ejurnal_draft_',
};

export class StorageService {
  /**
   * Fungsi utilitas untuk secara otomatis membersihkan NIP dari semua karakter non-numerik
   * (termasuk spasi, titik, strip) sebelum menyimpan atau menampilkan data guru
   * agar data NIP selalu konsisten tanpa spasi di seluruh aplikasi.
   */
  static cleanNip(nip?: string | null): string {
    if (!nip) return '-';
    const raw = String(nip).trim();
    if (raw === '' || raw === '-' || raw === 'null' || raw === 'undefined') return '-';
    const cleaned = raw.replace(/\D/g, '');
    return cleaned || '-';
  }

  // App Config
  static getConfig(): AppConfig {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.CONFIG);
      const parsed = data ? { ...INITIAL_CONFIG, ...JSON.parse(data) } : INITIAL_CONFIG;
      if (parsed.kepala_sekolah) {
        parsed.kepala_sekolah = cleanDuplicateGelar(parsed.kepala_sekolah);
      }
      if (parsed.nip_kepala_sekolah) {
        parsed.nip_kepala_sekolah = StorageService.cleanNip(parsed.nip_kepala_sekolah);
      }
      if (!parsed.logo_url || parsed.logo_url.startsWith('/src/') || parsed.logo_url.includes('179238')) {
        parsed.logo_url = DEFAULT_LOGO_SIDAYU;
      }
      if (
        !parsed.logo_jatim_url ||
        parsed.logo_jatim_url.startsWith('/src/') ||
        parsed.logo_jatim_url.includes('179238') ||
        parsed.logo_jatim_url.includes('1792571087556') ||
        parsed.logo_jatim_url === '/assets/jatim.svg'
      ) {
        parsed.logo_jatim_url = DEFAULT_LOGO_JATIM;
      }
      if (!parsed.qr_code_ttd_url) parsed.qr_code_ttd_url = '/assets/ttd-jurnal.svg';
      if (!parsed.gas_web_app_url || parsed.gas_web_app_url.includes('SMKN1SIDAYU_EJURNAL_EXEC')) {
        parsed.gas_web_app_url = 'https://script.google.com/macros/s/AKfycbwH6z7XqpyrIy6MuA0cYfHybjT7VCMTlWYJZMcH-q7ub2peuh4fPr26yGVmpXTY5YbR/exec';
      } else {
        const safeGas = sanitizeSafeHttpsUrl(parsed.gas_web_app_url);
        parsed.gas_web_app_url = safeGas || INITIAL_CONFIG.gas_web_app_url;
      }
      parsed.spreadsheet_id = sanitizeSpreadsheetId(parsed.spreadsheet_id);
      return parsed;
    } catch {
      return INITIAL_CONFIG;
    }
  }

  static saveConfig(config: Partial<AppConfig>, syncToCloud = true): AppConfig {
    const current = this.getConfig();
    const updated = { ...current, ...config };
    if (updated.kepala_sekolah) {
      updated.kepala_sekolah = cleanDuplicateGelar(updated.kepala_sekolah);
    }
    if (updated.nip_kepala_sekolah) {
      updated.nip_kepala_sekolah = StorageService.cleanNip(updated.nip_kepala_sekolah);
    }
    if (config.gas_web_app_url !== undefined) {
      updated.gas_web_app_url = sanitizeSafeHttpsUrl(config.gas_web_app_url);
    }
    if (config.spreadsheet_id !== undefined) {
      updated.spreadsheet_id = sanitizeSpreadsheetId(config.spreadsheet_id);
    }
    localStorage.setItem(STORAGE_KEYS.CONFIG, JSON.stringify(updated));
    if (syncToCloud) {
      syncConfigToFirebase(updated).catch(() => {});
    }
    return updated;
  }

  static getCredentialsMap(): Record<string, UserCredentialRecord> {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.CREDENTIALS);
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }

  static saveCredentialsMap(map: Record<string, UserCredentialRecord>): void {
    try {
      localStorage.setItem(STORAGE_KEYS.CREDENTIALS, JSON.stringify(map));
    } catch {}
  }

  static hasCustomPassword(userId: string): boolean {
    const creds = this.getCredentialsMap();
    if (creds[userId]?.is_custom_password) return true;
    const pending = getPendingCredentialSyncQueue();
    return Boolean(pending[userId]?.is_custom_password);
  }

  private static stripPasswordField(user: User & { password?: string }): User {
    const { password: _ignored, ...rest } = user;
    return {
      ...rest,
      nama: cleanDuplicateGelar(rest.nama) || rest.nama,
      nip: StorageService.cleanNip(rest.nip),
    };
  }

  static async migrateLegacyPlaintextPasswords(): Promise<void> {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.USERS);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Array<User & { password?: string }>;
      if (!Array.isArray(parsed)) return;

      let usersHadPlaintext = false;
      const credsMap = this.getCredentialsMap();
      let credsChanged = false;
      const recordsToSync: UserCredentialRecord[] = [];

      for (const u of parsed) {
        if (!u || !u.id) continue;
        if (typeof u.password === 'string' && u.password.length > 0) {
          usersHadPlaintext = true;
          const legacyPass = u.password.trim();
          const defaultPass = getInitialDefaultPasswordForRole(u.role);
          if (legacyPass && legacyPass !== defaultPass && !credsMap[u.id]?.is_custom_password) {
            const hashed = await hashPassword(legacyPass);
            const record: UserCredentialRecord = {
              id: u.id,
              password_hash: hashed.hash,
              password_salt: hashed.salt,
              password_algo: hashed.algo,
              is_custom_password: true,
              updated_at: new Date().toISOString(),
            };
            credsMap[u.id] = record;
            credsChanged = true;
            recordsToSync.push(record);
          }
        }
      }

      if (credsChanged) {
        this.saveCredentialsMap(credsMap);
      }

      if (usersHadPlaintext) {
        const sanitizedUsers = parsed.map((u) => this.stripPasswordField(u));
        localStorage.setItem(STORAGE_KEYS.USERS, JSON.stringify(sanitizedUsers));
      }

      for (const rec of recordsToSync) {
        syncCredentialToFirebase(rec).catch(() => {});
      }
      flushPendingCredentialSyncs().catch(() => {});
    } catch {}
  }

  static async syncUserCredential(userId: string): Promise<UserCredentialRecord | null> {
    if (!userId) return null;
    const credsMap = this.getCredentialsMap();
    const pendingQueue = getPendingCredentialSyncQueue();
    const localCred = pendingQueue[userId] || credsMap[userId] || null;
    const remoteCred = await fetchCredentialFromFirebase(userId);

    if (localCred && remoteCred) {
      const localTs = Date.parse(localCred.updated_at || '') || 0;
      const remoteTs = Date.parse(remoteCred.updated_at || '') || 0;
      if (userId in pendingQueue && localTs >= remoteTs) {
        syncCredentialToFirebase(localCred).catch(() => {});
        return localCred;
      }
      if (remoteTs >= localTs) {
        credsMap[userId] = remoteCred;
        this.saveCredentialsMap(credsMap);
        return remoteCred;
      }
      syncCredentialToFirebase(localCred).catch(() => {});
      return localCred;
    }

    if (remoteCred) {
      credsMap[userId] = remoteCred;
      this.saveCredentialsMap(credsMap);
      return remoteCred;
    }

    if (localCred) {
      syncCredentialToFirebase(localCred).catch(() => {});
      return localCred;
    }

    return null;
  }

  // Users & Session Management
  static getUsers(): User[] {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.USERS);
      let users: Array<User & { password?: string }> = INITIAL_USERS;
      if (data) {
        const parsed = JSON.parse(data) as Array<User & { password?: string }>;
        if (Array.isArray(parsed) && parsed.length > 0) {
          // Ensure core Admin & Kepsek accounts are always present if an older/partial list was saved
          const existingIds = new Set(parsed.map((u) => u.id));
          const missingSystemUsers = INITIAL_USERS.filter(
            (initUser) => (initUser.role === 'admin' || initUser.role === 'kepsek') && !existingIds.has(initUser.id)
          );
          users = missingSystemUsers.length > 0 ? [...missingSystemUsers, ...parsed] : parsed;
        }
      }

      const verified = users.map((u) => this.stripPasswordField(u));
      if (!data) {
        localStorage.setItem(STORAGE_KEYS.USERS, JSON.stringify(verified));
      }
      return verified;
    } catch {
      return INITIAL_USERS.map((u) => this.stripPasswordField(u));
    }
  }

  static saveUsers(users: User[]): void {
    const cleaned = users.map((u) => this.stripPasswordField(u as User & { password?: string }));
    localStorage.setItem(STORAGE_KEYS.USERS, JSON.stringify(cleaned));
  }

  static getActiveSession(): User | null {
    try {
      const sessionId = localStorage.getItem(STORAGE_KEYS.ACTIVE_SESSION);
      if (!sessionId) return null;
      const users = this.getUsers();
      return users.find((u) => u.id === sessionId || u.username === sessionId) || null;
    } catch {
      return null;
    }
  }

  static setActiveSession(user: User | null): void {
    if (!user) {
      localStorage.removeItem(STORAGE_KEYS.ACTIVE_SESSION);
    } else {
      localStorage.setItem(STORAGE_KEYS.ACTIVE_SESSION, user.id);
    }
  }

  static async authenticate(
    identifier: string,
    passwordInput: string
  ): Promise<{ success: boolean; user?: User; message?: string }> {
    const cleanIdent = identifier.trim().toLowerCase();
    const cleanDigits = identifier.replace(/\D/g, '');
    const cleanPass = passwordInput.trim();

    if (!cleanIdent) {
      return { success: false, message: 'Harap masukkan Nama, Username, NIP, atau Kode Guru Anda.' };
    }
    if (!cleanPass) {
      return { success: false, message: 'Harap masukkan Kata Sandi Anda.' };
    }

    // Pastikan migrasi sandi lama selesai sebelum verifikasi
    await this.migrateLegacyPlaintextPasswords();

    const users = this.getUsers();

    // Helper untuk membersihkan gelar akademis (S.Pd, M.Pd, S.Ag, dll) agar pencarian nama fleksibel
    const normalizeName = (name: string) => {
      return name
        .toLowerCase()
        .replace(/,\s*(s\.pd|m\.pd|s\.ag|s\.kom|s\.t|m\.t|s\.si|m\.si|s\.e|m\.m|gr|s\.sos)\.?/gi, '')
        .replace(/\b(dra|drs|h|hj|ir)\.?\b/gi, '')
        .replace(/[^a-z0-9]/g, ' ')
        .trim();
    };

    const identNormalized = normalizeName(cleanIdent);

    const matchedUser = users.find((u) => {
      const uUsername = u.username.toLowerCase();
      const uEmail = u.email.toLowerCase();
      const uEmailPrefix = uEmail.split('@')[0];
      const uNipDigits = u.nip.replace(/\D/g, '');
      const uKode = u.kode_guru ? String(u.kode_guru) : '';
      const uId = u.id.toLowerCase();
      const uNama = u.nama.toLowerCase();
      const uNamaNormalized = normalizeName(u.nama);

      // 1. Cocok dengan Username atau ID atau Email resmi
      if (
        uUsername === cleanIdent ||
        uId === cleanIdent ||
        uEmail === cleanIdent ||
        uEmailPrefix === cleanIdent
      ) {
        return true;
      }

      // 2. Cocok dengan Kode Guru (#59, 59, kode 59, guru 59)
      if (uKode) {
        if (
          cleanIdent === uKode ||
          cleanIdent === `#${uKode}` ||
          cleanIdent === `kode ${uKode}` ||
          cleanIdent === `guru ${uKode}`
        ) {
          return true;
        }
        if (cleanDigits && cleanDigits === uKode) {
          return true;
        }
      }

      // 3. Cocok dengan NIP (lengkap atau angka saja)
      if (cleanDigits.length >= 4 && uNipDigits) {
        if (uNipDigits === cleanDigits || uNipDigits.includes(cleanDigits) || cleanDigits.includes(uNipDigits)) {
          return true;
        }
      }

      // 4. Cocok dengan Nama Lengkap atau Bagian Nama Guru
      if (uNama === cleanIdent || uNamaNormalized === identNormalized) {
        return true;
      }

      if (cleanIdent.length >= 3) {
        if (uNama.includes(cleanIdent) || uNamaNormalized.includes(identNormalized)) {
          return true;
        }
        const identWords = identNormalized.split(/\s+/).filter((w) => w.length >= 3);
        const nameWords = uNamaNormalized.split(/\s+/).filter((w) => w.length >= 3);
        if (
          identWords.length > 0 &&
          identWords.every((iw) => nameWords.some((nw) => nw.startsWith(iw) || iw.startsWith(nw)))
        ) {
          return true;
        }
      }

      // 5. Cocok dengan email prefix (misal email belajar.id)
      if (cleanIdent.includes('@')) {
        const inputPrefix = cleanIdent.split('@')[0].replace(/[^a-z0-9]/g, '');
        const uPrefix = uEmailPrefix.replace(/[^a-z0-9]/g, '');
        if (inputPrefix.length >= 4 && (uPrefix.includes(inputPrefix) || inputPrefix.includes(uPrefix))) {
          return true;
        }
      }

      return false;
    });

    if (!matchedUser) {
      return {
        success: false,
        message: 'Identitas atau kata sandi tidak sesuai. Periksa kembali NIP, Username, atau kata sandi Anda.',
      };
    }

    // Sinkronkan kredensial terbaru dari cloud (Firestore) sebelum memverifikasi
    const credentialRecord = await this.syncUserCredential(matchedUser.id);

    let isMatch = false;
    if (credentialRecord) {
      // Hanya sandi yang tersimpan pada hash terenkripsi yang diterima (tidak ada sandi statis/backdoor)
      isMatch = await verifyPasswordHash(
        cleanPass,
        credentialRecord.password_hash,
        credentialRecord.password_salt
      );
    } else {
      // Pengguna belum pernah mengubah sandi awal: hanya sandi awal peran masing-masing yang berlaku
      const initialDefaultPass = getInitialDefaultPasswordForRole(matchedUser.role);
      isMatch = cleanPass === initialDefaultPass;
    }

    if (!isMatch) {
      return {
        success: false,
        message: 'Identitas atau kata sandi tidak sesuai. Jika lupa kata sandi, hubungi Administrator Kurikulum.',
      };
    }

    // Persist active session
    this.setActiveSession(matchedUser);
    return { success: true, user: matchedUser };
  }

  static async verifyUserPassword(userId: string, passwordInput: string): Promise<boolean> {
    const cleanPass = passwordInput.trim();
    if (!cleanPass || !userId) return false;
    const users = this.getUsers();
    const user = users.find((u) => u.id === userId);
    if (!user) return false;

    const credentialRecord = await this.syncUserCredential(userId);
    if (credentialRecord) {
      return verifyPasswordHash(
        cleanPass,
        credentialRecord.password_hash,
        credentialRecord.password_salt
      );
    }
    return cleanPass === getInitialDefaultPasswordForRole(user.role);
  }

  static async updateUserPassword(
    userId: string,
    newPassword: string
  ): Promise<{ success: boolean; message: string }> {
    const cleanNew = newPassword ? newPassword.trim() : '';
    if (!cleanNew || cleanNew.length < 6) {
      return { success: false, message: 'Kata sandi baru minimal 6 karakter.' };
    }
    const users = this.getUsers();
    const idx = users.findIndex((u) => u.id === userId);
    if (idx < 0) {
      return { success: false, message: 'Pengguna tidak ditemukan.' };
    }

    const hashed = await hashPassword(cleanNew);
    const record: UserCredentialRecord = {
      id: userId,
      password_hash: hashed.hash,
      password_salt: hashed.salt,
      password_algo: hashed.algo,
      is_custom_password: true,
      updated_at: new Date().toISOString(),
    };

    const credsMap = this.getCredentialsMap();
    credsMap[userId] = record;
    this.saveCredentialsMap(credsMap);
    // Pastikan tidak ada properti password plaintext tertinggal di users localStorage
    this.saveUsers(users);

    await syncCredentialToFirebase(record);

    return {
      success: true,
      message: 'Kata sandi baru berhasil disimpan permanen dan disinkronkan.',
    };
  }

  static async resetUserPassword(userId: string): Promise<{ success: boolean; defaultPassword: string }> {
    const users = this.getUsers();
    const idx = users.findIndex((u) => u.id === userId);
    if (idx >= 0) {
      const defaultPass = getInitialDefaultPasswordForRole(users[idx].role);
      const hashed = await hashPassword(defaultPass);
      const record: UserCredentialRecord = {
        id: userId,
        password_hash: hashed.hash,
        password_salt: hashed.salt,
        password_algo: hashed.algo,
        is_custom_password: false,
        updated_at: new Date().toISOString(),
      };
      const credsMap = this.getCredentialsMap();
      credsMap[userId] = record;
      this.saveCredentialsMap(credsMap);
      this.saveUsers(users);
      await syncCredentialToFirebase(record);
      return { success: true, defaultPassword: defaultPass };
    }
    return { success: false, defaultPassword: 'guru123' };
  }

  static updateUserRole(userId: string, newRole: UserRole): boolean {
    const users = this.getUsers();
    const idx = users.findIndex((u) => u.id === userId);
    if (idx >= 0) {
      const updatedUser: User = { ...users[idx], role: newRole };
      users[idx] = updatedUser;
      this.saveUsers(users);
      syncUserToFirebase(updatedUser).catch(() => {});
      return true;
    }
    return false;
  }

  static updateGuruMapel(
    target: { userId?: string; kodeGuru?: number; nip?: string; email?: string },
    newMapels: string[]
  ): { success: boolean; updatedUser?: User; updatedTeacher?: Guru } {
    const normalizedMapels = Array.from(new Set(newMapels.map((m) => m.trim()).filter(Boolean)));
    const cleanTargetNip = target.nip ? StorageService.cleanNip(target.nip) : '';
    const hasValidNip = Boolean(cleanTargetNip && cleanTargetNip !== '-');
    const cleanEmail = target.email ? target.email.trim().toLowerCase() : '';

    // 1. Update Users list
    const users = this.getUsers();
    let updatedUser: User | undefined;
    const nextUsers = users.map((u) => {
      const matchById = Boolean(target.userId && u.id === target.userId);
      const matchByKode = Boolean(target.kodeGuru != null && u.kode_guru === target.kodeGuru);
      const matchByNip = Boolean(hasValidNip && StorageService.cleanNip(u.nip) === cleanTargetNip);
      const matchByEmail = Boolean(cleanEmail && u.email && u.email.toLowerCase() === cleanEmail);

      if (matchById || matchByKode || matchByNip || matchByEmail) {
        const nextUser: User = { ...u, mapel_diampu: [...normalizedMapels] };
        updatedUser = nextUser;
        return nextUser;
      }
      return u;
    });

    if (updatedUser) {
      this.saveUsers(nextUsers);
    }

    // 2. Update Teachers list (Guru)
    const teachers = this.getGuruList();
    let updatedTeacher: Guru | undefined;
    const resolvedKode = target.kodeGuru ?? updatedUser?.kode_guru;
    const resolvedNip = hasValidNip
      ? cleanTargetNip
      : updatedUser?.nip && StorageService.cleanNip(updatedUser.nip) !== '-'
      ? StorageService.cleanNip(updatedUser.nip)
      : '';
    const resolvedEmail = cleanEmail || updatedUser?.email?.toLowerCase() || '';

    const nextTeachers = teachers.map((t) => {
      const matchByKode = Boolean(resolvedKode != null && t.kode_guru === resolvedKode);
      const matchByNip = Boolean(resolvedNip && resolvedNip !== '-' && StorageService.cleanNip(t.nip) === resolvedNip);
      const matchByEmail = Boolean(resolvedEmail && t.email && t.email.toLowerCase() === resolvedEmail);

      if (matchByKode || matchByNip || matchByEmail) {
        const nextTeacher: Guru = { ...t, mapel_diampu: [...normalizedMapels] };
        updatedTeacher = nextTeacher;
        return nextTeacher;
      }
      return t;
    });

    if (updatedTeacher) {
      this.saveGuruList(nextTeachers);
    }

    // 3. Non-blocking sync to Firestore & Google Apps Script
    if (updatedUser) {
      syncUserToFirebase(updatedUser).catch(() => {});
    }

    const cfg = this.getConfig();
    if (cfg.gas_web_app_url && cfg.gas_web_app_url.startsWith('http')) {
      GasService.updateGuruMapel(cfg.gas_web_app_url, {
        userId: updatedUser?.id || target.userId,
        kode_guru: resolvedKode,
        nip: resolvedNip || target.nip,
        mapels: normalizedMapels,
      }).catch(() => {});
    }

    return {
      success: Boolean(updatedUser || updatedTeacher),
      updatedUser,
      updatedTeacher,
    };
  }

  // Cleared-section flags so cleared Guru/Mapel lists stay empty or accept <60 / <15 imported records
  private static readonly CLEARED_SECTIONS_KEY = 'ejurnal_cleared_sections_v1';

  private static getClearedSections(): Record<string, boolean> {
    try {
      const raw = localStorage.getItem(StorageService.CLEARED_SECTIONS_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  }

  private static setSectionCleared(section: 'guru' | 'mapel', cleared: boolean): void {
    const current = StorageService.getClearedSections();
    if (cleared) current[section] = true;
    else delete current[section];
    localStorage.setItem(StorageService.CLEARED_SECTIONS_KEY, JSON.stringify(current));
  }

  static isGuruCleared(): boolean {
    return Boolean(StorageService.getClearedSections().guru);
  }

  // Guru
  static getGuruList(): Guru[] {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.GURU);
      const isCleared = Boolean(StorageService.getClearedSections().guru);
      let list = INITIAL_GURU;
      let modified = false;
      if (data) {
        const parsed: Guru[] = JSON.parse(data);
        if (Array.isArray(parsed) && (isCleared || parsed.length >= 60)) {
          list = parsed;
        }
      }
      const cleaned = list.map((g) => {
        const cleanVal = StorageService.cleanNip(g.nip);
        if (cleanVal !== g.nip) modified = true;
        return { ...g, nip: cleanVal };
      });
      if (modified || !data) {
        localStorage.setItem(STORAGE_KEYS.GURU, JSON.stringify(cleaned));
      }
      return cleaned;
    } catch {
      return INITIAL_GURU.map((g) => ({ ...g, nip: StorageService.cleanNip(g.nip) }));
    }
  }

  static saveGuruList(guru: Guru[]): void {
    const cleaned = guru.map((g) => ({ ...g, nip: StorageService.cleanNip(g.nip) }));
    localStorage.setItem(STORAGE_KEYS.GURU, JSON.stringify(cleaned));
  }

  static clearGuruList(): void {
    StorageService.setSectionCleared('guru', true);
    localStorage.setItem(STORAGE_KEYS.GURU, JSON.stringify([]));
    // Keep core Admin & Kepsek accounts so login/supervision access cannot be locked out
    const preservedUsers = StorageService.getUsers().filter(
      (u) => u.role === 'admin' || u.role === 'kepsek'
    );
    StorageService.saveUsers(preservedUsers);
  }

  // Kelas
  static getKelasList(): KelasItem[] {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.KELAS);
      return data ? JSON.parse(data) : INITIAL_KELAS;
    } catch {
      return INITIAL_KELAS;
    }
  }

  static saveKelasList(kelas: KelasItem[]): void {
    localStorage.setItem(STORAGE_KEYS.KELAS, JSON.stringify(kelas));
  }

  static clearKelasList(): void {
    localStorage.setItem(STORAGE_KEYS.KELAS, JSON.stringify([]));
  }

  // Mapel
  static getMapelList(): MapelItem[] {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.MAPEL);
      const isCleared = Boolean(StorageService.getClearedSections().mapel);
      if (data) {
        const parsed: MapelItem[] = JSON.parse(data);
        if (Array.isArray(parsed) && (isCleared || parsed.length >= 15)) {
          return parsed;
        }
      }
      localStorage.setItem(STORAGE_KEYS.MAPEL, JSON.stringify(INITIAL_MAPEL));
      return INITIAL_MAPEL;
    } catch {
      return INITIAL_MAPEL;
    }
  }

  static saveMapelList(mapel: MapelItem[]): void {
    localStorage.setItem(STORAGE_KEYS.MAPEL, JSON.stringify(mapel));
  }

  static clearMapelList(): void {
    StorageService.setSectionCleared('mapel', true);
    localStorage.setItem(STORAGE_KEYS.MAPEL, JSON.stringify([]));
  }

  // CP / TP / ATP
  static getCPTPList(): KurikulumCPTP[] {
    const deletedSeeds = new Set(getDeletedSeedCptpIds());
    try {
      const data = localStorage.getItem(STORAGE_KEYS.CP_TP);
      if (data) {
        const parsedRaw: KurikulumCPTP[] = JSON.parse(data);
        let modified = false;
        const parsed = parsedRaw.filter((item) => {
          if (!item?.id) return false;
          if (isLegacyNonLampiranCptp(item)) {
            modified = true;
            return false;
          }
          if (SEED_CPTP_IDS.has(item.id) && deletedSeeds.has(item.id)) {
            modified = true;
            return false;
          }
          return true;
        });
        const existingIds = new Set(parsed.map((p) => p.id));
        INITIAL_CP_TP.forEach((init) => {
          if (!existingIds.has(init.id) && !deletedSeeds.has(init.id)) {
            parsed.push(init);
            modified = true;
          }
        });
        if (modified) {
          localStorage.setItem(STORAGE_KEYS.CP_TP, JSON.stringify(parsed));
        }
        return parsed;
      }
      const initialFiltered = INITIAL_CP_TP.filter((init) => !deletedSeeds.has(init.id));
      localStorage.setItem(STORAGE_KEYS.CP_TP, JSON.stringify(initialFiltered));
      return initialFiltered;
    } catch {
      return INITIAL_CP_TP.filter((init) => !deletedSeeds.has(init.id));
    }
  }

  static saveCPTPList(cptp: KurikulumCPTP[]): void {
    localStorage.setItem(STORAGE_KEYS.CP_TP, JSON.stringify(cptp));
  }

  // Jadwal
  static getJadwalList(): JadwalMengajar[] {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.JADWAL);
      if (!data) return INITIAL_JADWAL;
      const parsed: JadwalMengajar[] = JSON.parse(data);
      const updatedInfSeed = INITIAL_JADWAL.find((j) => j.id === 'JDW-06');
      let modified = false;
      const migrated = parsed.map((j) => {
        if (
          j.id === 'JDW-06' &&
          j.mapel_kode === 'INF' &&
          updatedInfSeed &&
          ((j.materi_pokok || '').toLowerCase().includes('fiber optik') ||
            (j.materi_pokok || '').toLowerCase().includes('k3lh') ||
            (j.cp || '').toLowerCase().includes('serat optik'))
        ) {
          modified = true;
          return updatedInfSeed;
        }
        return j;
      });
      if (modified) {
        localStorage.setItem(STORAGE_KEYS.JADWAL, JSON.stringify(migrated));
      }
      return migrated;
    } catch {
      return INITIAL_JADWAL;
    }
  }

  static saveJadwalList(jadwal: JadwalMengajar[]): void {
    localStorage.setItem(STORAGE_KEYS.JADWAL, JSON.stringify(jadwal));
  }

  static clearJadwalList(): void {
    localStorage.setItem(STORAGE_KEYS.JADWAL, JSON.stringify([]));
  }

  // Jurnal Pembelajaran
  static getJurnalList(): JurnalPembelajaran[] {
    const deletedSeeds = new Set(getDeletedSeedIds());
    try {
      const data = localStorage.getItem(STORAGE_KEYS.JURNAL);
      if (!data) {
        const initialCleaned = INITIAL_JURNAL
          .filter((j) => !deletedSeeds.has(j.id))
          .map((j) => ({ ...j, guru_nip: StorageService.cleanNip(j.guru_nip) }));
        localStorage.setItem(STORAGE_KEYS.JURNAL, JSON.stringify(initialCleaned));
        return initialCleaned;
      }
      const list: JurnalPembelajaran[] = JSON.parse(data);
      let modified = false;
      const cleaned = list
        .filter((j) => {
          if (j?.id && SEED_JURNAL_IDS.has(j.id) && deletedSeeds.has(j.id)) {
            modified = true;
            return false;
          }
          return true;
        })
        .map((j) => {
          const cleanVal = StorageService.cleanNip(j.guru_nip);
          if (cleanVal !== j.guru_nip) modified = true;
          const cleanGuruNama = cleanDuplicateGelar(j.guru_nama) || j.guru_nama;
          if (cleanGuruNama !== j.guru_nama) modified = true;
          const cleanValidatorNama = j.validator_nama
            ? cleanDuplicateGelar(j.validator_nama)
            : j.validator_nama;
          if (cleanValidatorNama !== j.validator_nama) modified = true;
          // Sanitasi foto base64/blob jika ada sisa data lama agar LocalStorage & Firestore selalu ringan
          let docClean = Array.isArray(j.dokumentasi) ? j.dokumentasi : [];
          if (docClean.some((d) => !d || d.startsWith('data:image') || d.startsWith('blob:'))) {
            modified = true;
            docClean = docClean.filter((d) => Boolean(d) && !d.startsWith('data:image') && !d.startsWith('blob:'));
          }
          return {
            ...j,
            guru_nip: cleanVal,
            guru_nama: cleanGuruNama,
            ...(cleanValidatorNama ? { validator_nama: cleanValidatorNama } : {}),
            dokumentasi: docClean,
          };
        });
      if (modified) {
        try {
          localStorage.setItem(STORAGE_KEYS.JURNAL, JSON.stringify(cleaned));
        } catch {}
      }
      return cleaned;
    } catch {
      return INITIAL_JURNAL
        .filter((j) => !deletedSeeds.has(j.id))
        .map((j) => ({ ...j, guru_nip: StorageService.cleanNip(j.guru_nip) }));
    }
  }

  static saveJurnalList(jurnal: JurnalPembelajaran[]): void {
    const cleaned = jurnal.map((j) => {
      // Pastikan HANYA URL foto yang valid disimpan, tidak menyimpan data raw Base64/blob di LocalStorage/Firestore
      const docClean = (j.dokumentasi || []).filter(
        (d) => Boolean(d) && !d.startsWith('data:image') && !d.startsWith('blob:')
      );
      return {
        ...j,
        guru_nip: StorageService.cleanNip(j.guru_nip),
        guru_nama: cleanDuplicateGelar(j.guru_nama) || j.guru_nama,
        ...(j.validator_nama ? { validator_nama: cleanDuplicateGelar(j.validator_nama) } : {}),
        dokumentasi: docClean,
      };
    });

    try {
      localStorage.setItem(STORAGE_KEYS.JURNAL, JSON.stringify(cleaned));
    } catch (quotaErr) {
      console.warn('[StorageService] LocalStorage kuota penuh, memprioritaskan 200 jurnal terbaru di lokal:', quotaErr);
      try {
        localStorage.setItem(STORAGE_KEYS.JURNAL, JSON.stringify(cleaned.slice(0, 200)));
      } catch {}
    }
  }

  // LockService Simulation
  static async acquireLock(holderId: string, timeoutMs: number = 10000): Promise<boolean> {
    const startTime = Date.now();
    while (Date.now() - startTime < timeoutMs) {
      try {
        const lockDataStr = localStorage.getItem(STORAGE_KEYS.LOCK);
        if (!lockDataStr) {
          const lock = {
            holder: holderId,
            acquiredAt: Date.now(),
            expiresAt: Date.now() + 5000,
          };
          localStorage.setItem(STORAGE_KEYS.LOCK, JSON.stringify(lock));
          return true;
        }
        let existing: any = null;
        try {
          existing = JSON.parse(lockDataStr);
        } catch {
          localStorage.removeItem(STORAGE_KEYS.LOCK);
          existing = null;
        }
        if (!existing || Date.now() > existing.expiresAt || existing.holder === holderId) {
          const lock = {
            holder: holderId,
            acquiredAt: Date.now(),
            expiresAt: Date.now() + 5000,
          };
          localStorage.setItem(STORAGE_KEYS.LOCK, JSON.stringify(lock));
          return true;
        }
      } catch {
        // Fallback jika localStorage lock penuh/dibatasi agar guru tetap bisa kirim jurnal
        return true;
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    return false;
  }

  static releaseLock(holderId: string): void {
    try {
      const lockDataStr = localStorage.getItem(STORAGE_KEYS.LOCK);
      if (lockDataStr) {
        const existing = JSON.parse(lockDataStr);
        if (existing?.holder === holderId) {
          localStorage.removeItem(STORAGE_KEYS.LOCK);
        }
      }
    } catch {
      try {
        localStorage.removeItem(STORAGE_KEYS.LOCK);
      } catch {}
    }
  }

  // Auto Generate Globally Unique ID (safe for 100 concurrent teachers/day)
  static generateUniqueJurnalId(teacherIdentifier?: string | number): string {
    const now = new Date();
    const yyyy = now.getFullYear();
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const dd = String(now.getDate()).padStart(2, '0');

    let teacherTag = 'G00';
    if (typeof teacherIdentifier === 'number' && Number.isFinite(teacherIdentifier)) {
      teacherTag = `G${String(teacherIdentifier).padStart(2, '0')}`;
    } else if (typeof teacherIdentifier === 'string') {
      const digits = teacherIdentifier.replace(/\D/g, '');
      if (digits.length >= 4) {
        teacherTag = digits.slice(-4);
      } else if (digits.length > 0) {
        teacherTag = `G${digits.padStart(2, '0')}`;
      }
    }

    const timePart = Date.now().toString(36).toUpperCase().slice(-5);
    const randPart = Math.random().toString(36).substring(2, 5).toUpperCase();
    return `JRN-${yyyy}${mm}${dd}-${teacherTag}-${timePart}${randPart}`;
  }

  // Save Jurnal with LockService & Duplicate Check
  static async submitJurnal(
    jurnal: JurnalPembelajaran,
    userNip: string
  ): Promise<{ success: boolean; data?: JurnalPembelajaran; error?: string }> {
    const cleanUserNip = StorageService.cleanNip(userNip);
    const lockKey = `user_${cleanUserNip !== '-' ? cleanUserNip : jurnal.guru_nama || 'guru'}`;
    const lockAcquired = await this.acquireLock(lockKey);
    if (!lockAcquired) {
      return { success: false, error: 'Sistem sedang memproses data jurnal lain. Silakan coba kembali dalam beberapa detik (LockService Busy).' };
    }

    try {
      const journals = this.getJurnalList();
      const normalizedGuruNip = StorageService.cleanNip(jurnal.guru_nip);

      // Duplicate check: Same guru, same kelas, same tanggal, same mapel
      const existingDuplicate = journals.find((j) => {
        const sameTeacher =
          j.guru_nip && j.guru_nip !== '-' && normalizedGuruNip !== '-'
            ? j.guru_nip === normalizedGuruNip
            : j.guru_nama === jurnal.guru_nama;
        return (
          j.id !== jurnal.id &&
          sameTeacher &&
          j.kelas === jurnal.kelas &&
          j.tanggal === jurnal.tanggal &&
          j.mapel === jurnal.mapel &&
          j.status !== 'Draft'
        );
      });

      if (existingDuplicate && jurnal.status !== 'Draft') {
        return {
          success: false,
          error: `Peringatan duplikasi: Jurnal untuk kelas ${jurnal.kelas} tanggal ${jurnal.tanggal} pada mapel ${jurnal.mapel} sudah pernah dikirim (ID: ${existingDuplicate.id}).`,
        };
      }

      const { _syncedAt: _dropSyncedAt, ...cleanDoc } = sanitizeJurnalForFirestore({
        ...jurnal,
        guru_nip: normalizedGuruNip,
        timestamp: new Date().toISOString(),
        last_saved_by: cleanUserNip,
        qr_token: jurnal.qr_token || `SMKN1SIDAYU-VAL-${jurnal.id}-${Date.now().toString(36).toUpperCase()}`,
      });
      const finalized: JurnalPembelajaran = cleanDoc;

      const existingIndex = journals.findIndex((j) => j.id === finalized.id);
      if (existingIndex >= 0) {
        journals[existingIndex] = finalized;
      } else {
        journals.unshift(finalized);
      }

      this.saveJurnalList(journals);

      // Attempt immediate Firestore write (capped at 3.5s so slow networks fall back cleanly to offline retry queue)
      await Promise.race([
        syncJurnalToFirebase(finalized),
        new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 3500)),
      ]);

      try {
        this.clearDraft(userNip, jurnal.jadwal_id || jurnal.kelas);
      } catch {}
      return { success: true, data: finalized };
    } catch (e: any) {
      return { success: false, error: e?.message || 'Gagal menyimpan jurnal ke database.' };
    } finally {
      this.releaseLock(lockKey);
    }
  }

  private static mergeSourceJournals(
    localList: JurnalPembelajaran[],
    sourceJournals?: JurnalPembelajaran[]
  ): JurnalPembelajaran[] {
    if (!sourceJournals || sourceJournals.length === 0) return localList;
    const map = new Map<string, JurnalPembelajaran>();
    for (const item of localList) {
      if (item?.id) map.set(item.id, item);
    }
    for (const item of sourceJournals) {
      if (!item?.id) continue;
      const existing = map.get(item.id);
      if (!existing) {
        map.set(item.id, item);
      } else {
        const existingTs = new Date(
          (existing as JurnalPembelajaran & { _syncedAt?: string })._syncedAt || existing.timestamp || 0
        ).getTime();
        const sourceTs = new Date(
          (item as JurnalPembelajaran & { _syncedAt?: string })._syncedAt || item.timestamp || 0
        ).getTime();
        const primary = sourceTs >= existingTs ? item : existing;
        const secondary = sourceTs >= existingTs ? existing : item;
        map.set(item.id, {
          ...primary,
          dokumentasi: pickPreservedDokumentasi(primary.dokumentasi, secondary.dokumentasi),
        });
      }
    }
    return Array.from(map.values());
  }

  // Update Status / Validasi by Kepala Sekolah
  static updateJurnalValidasi(
    jurnalId: string,
    status: 'Disetujui' | 'Revisi',
    catatanSupervisi: string,
    kepsekNama: string,
    supervisiDeepLearning?: DeepLearningData,
    sourceJournals?: JurnalPembelajaran[]
  ): { success: boolean; allJournals?: JurnalPembelajaran[]; error?: string } {
    try {
      const list = this.mergeSourceJournals(this.getJurnalList(), sourceJournals);
      const idx = list.findIndex((j) => j.id === jurnalId);
      if (idx === -1) {
        return { success: false, error: 'Jurnal tidak ditemukan' };
      }

      const now = new Date();
      const nowIso = now.toISOString();
      const dateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')} WIB`;

      const resolvedSupervisiDL =
        supervisiDeepLearning ||
        list[idx].supervisi_deep_learning ||
        generateAutoSupervisiDeepLearning(list[idx]);

      const sourceMatch = sourceJournals?.find((s) => s.id === jurnalId);
      const preservedDokumentasi = pickPreservedDokumentasi(
        list[idx].dokumentasi,
        sourceMatch?.dokumentasi
      );

      list[idx] = {
        ...list[idx],
        dokumentasi: preservedDokumentasi,
        status,
        catatan_supervisi: catatanSupervisi,
        supervisi_deep_learning: resolvedSupervisiDL,
        tanggal_validasi: dateStr,
        validator_nama: cleanDuplicateGelar(kepsekNama),
        qr_token: `SMKN1SIDAYU-VAL-${jurnalId}-${status === 'Disetujui' ? 'VERIFIED' : 'REVISION'}`,
        _syncedAt: nowIso,
      } as JurnalPembelajaran;

      this.saveJurnalList(list);
      syncJurnalToFirebase(list[idx]).catch(() => {});
      return { success: true, allJournals: list };
    } catch (e: any) {
      return { success: false, error: e?.message };
    }
  }

  // Batch Update Status / Validasi Semua Jurnal by Kepala Sekolah (Custom/Uniform Note)
  static batchUpdateJurnalValidasi(
    jurnalIds: string[],
    status: 'Disetujui' | 'Revisi',
    catatanSupervisi: string,
    kepsekNama: string,
    supervisiDeepLearning?: DeepLearningData,
    sourceJournals?: JurnalPembelajaran[]
  ): { success: boolean; updatedCount: number; allJournals?: JurnalPembelajaran[]; error?: string } {
    try {
      const list = this.mergeSourceJournals(this.getJurnalList(), sourceJournals);
      const idSet = new Set(jurnalIds);
      const sourceMap = new Map<string, JurnalPembelajaran>(
        (sourceJournals || []).filter((s) => Boolean(s?.id)).map((s) => [s.id, s])
      );
      const updatedItems: JurnalPembelajaran[] = [];
      const now = new Date();
      const nowIso = now.toISOString();
      const dateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')} WIB`;

      for (let i = 0; i < list.length; i++) {
        if (idSet.has(list[i].id)) {
          const resolvedSupervisiDL =
            supervisiDeepLearning ||
            list[i].supervisi_deep_learning ||
            generateAutoSupervisiDeepLearning(list[i]);

          const preservedDokumentasi = pickPreservedDokumentasi(
            list[i].dokumentasi,
            sourceMap.get(list[i].id)?.dokumentasi
          );

          list[i] = {
            ...list[i],
            dokumentasi: preservedDokumentasi,
            status,
            catatan_supervisi:
              catatanSupervisi ||
              generateAutoSupervisiPayload(list[i], updatedItems.length).catatan_supervisi,
            supervisi_deep_learning: resolvedSupervisiDL,
            tanggal_validasi: dateStr,
            validator_nama: cleanDuplicateGelar(kepsekNama),
            qr_token: `SMKN1SIDAYU-VAL-${list[i].id}-${status === 'Disetujui' ? 'VERIFIED' : 'REVISION'}`,
            _syncedAt: nowIso,
          } as JurnalPembelajaran;
          updatedItems.push(list[i]);
        }
      }

      this.saveJurnalList(list);
      if (updatedItems.length > 0) {
        syncJurnalsBatchToFirebase(updatedItems).catch(() => {});
      }
      return { success: true, updatedCount: updatedItems.length, allJournals: list };
    } catch (e: any) {
      return { success: false, updatedCount: 0, error: e?.message };
    }
  }

  // Batch Auto-Generative Validation 1-Klik by Kepala Sekolah (Unik & Kontekstual Per Jurnal)
  static batchAutoValidateJurnals(
    jurnalIds: string[],
    kepsekNama: string,
    sourceJournals?: JurnalPembelajaran[]
  ): {
    success: boolean;
    updatedCount: number;
    updatedItems: JurnalPembelajaran[];
    allJournals?: JurnalPembelajaran[];
    error?: string;
  } {
    try {
      const list = this.mergeSourceJournals(this.getJurnalList(), sourceJournals);
      const idSet = new Set(jurnalIds);
      const sourceMap = new Map<string, JurnalPembelajaran>(
        (sourceJournals || []).filter((s) => Boolean(s?.id)).map((s) => [s.id, s])
      );
      const updatedItems: JurnalPembelajaran[] = [];
      const now = new Date();
      const nowIso = now.toISOString();
      const dateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')} WIB`;

      for (let i = 0; i < list.length; i++) {
        if (idSet.has(list[i].id)) {
          const payload = generateAutoSupervisiPayload(list[i], updatedItems.length);
          const preservedDokumentasi = pickPreservedDokumentasi(
            list[i].dokumentasi,
            sourceMap.get(list[i].id)?.dokumentasi
          );
          list[i] = {
            ...list[i],
            dokumentasi: preservedDokumentasi,
            status: 'Disetujui',
            catatan_supervisi: payload.catatan_supervisi,
            supervisi_deep_learning: payload.supervisi_deep_learning,
            tanggal_validasi: dateStr,
            validator_nama: cleanDuplicateGelar(kepsekNama),
            qr_token: `SMKN1SIDAYU-VAL-${list[i].id}-VERIFIED`,
            _syncedAt: nowIso,
          } as JurnalPembelajaran;
          updatedItems.push(list[i]);
        }
      }

      this.saveJurnalList(list);
      if (updatedItems.length > 0) {
        syncJurnalsBatchToFirebase(updatedItems).catch(() => {});
      }
      return {
        success: true,
        updatedCount: updatedItems.length,
        updatedItems,
        allJournals: list,
      };
    } catch (e: any) {
      return { success: false, updatedCount: 0, updatedItems: [], error: e?.message };
    }
  }

  // Delete selected journals across localStorage & Firestore (Admin cleanup)
  static async deleteJurnals(
    jurnalIds: string[]
  ): Promise<{ success: boolean; deletedCount: number; error?: string }> {
    try {
      if (!jurnalIds || jurnalIds.length === 0) {
        return { success: true, deletedCount: 0 };
      }
      const idSet = new Set(jurnalIds);
      const list = this.getJurnalList();
      const remaining = list.filter((j) => !idSet.has(j.id));
      const localRemoved = list.length - remaining.length;

      this.saveJurnalList(remaining);

      const deletedSeeds = jurnalIds.filter((id) => SEED_JURNAL_IDS.has(id));
      if (deletedSeeds.length > 0) {
        const nextSeeds = addDeletedSeedIds(deletedSeeds);
        this.saveConfig({ deleted_seed_ids: nextSeeds }, true);
      }

      deleteJurnalPhotosFromFirebase(jurnalIds).catch(() => {});
      const cloudRes = await deleteJurnalsFromFirebase(jurnalIds);
      if (cloudRes.error) {
        return {
          success: false,
          deletedCount: localRemoved,
          error: `Terhapus di perangkat ini, namun sinkronisasi hapus cloud terkendala: ${cloudRes.error}`,
        };
      }

      return { success: true, deletedCount: Math.max(localRemoved, cloudRes.deletedCount) };
    } catch (e: any) {
      return { success: false, deletedCount: 0, error: e?.message || 'Gagal menghapus jurnal.' };
    }
  }

  // Delete ALL journals from all teachers across localStorage & Firestore (Admin cleanup)
  static async deleteAllJurnals(): Promise<{ success: boolean; deletedCount: number; error?: string }> {
    try {
      const currentCount = this.getJurnalList().length;
      this.saveJurnalList([]);

      const allSeeds = Array.from(SEED_JURNAL_IDS);
      const nextSeeds = addDeletedSeedIds(allSeeds);
      this.saveConfig({ deleted_seed_ids: nextSeeds }, true);

      const cloudRes = await deleteAllJurnalsFromFirebase();
      if (cloudRes.error) {
        return {
          success: false,
          deletedCount: currentCount,
          error: `Data lokal dibersihkan, namun penghapusan cloud terkendala: ${cloudRes.error}`,
        };
      }

      return { success: true, deletedCount: Math.max(currentCount, cloudRes.deletedCount) };
    } catch (e: any) {
      return { success: false, deletedCount: 0, error: e?.message || 'Gagal membersihkan seluruh jurnal.' };
    }
  }

  // Draft Management
  static saveDraft(userNip: string, contextKey: string, draftData: Partial<JurnalPembelajaran>): void {
    const key = `${STORAGE_KEYS.DRAFT_PREFIX}${userNip}_${contextKey}`;
    const payload = {
      data: draftData,
      savedAt: new Date().toISOString(),
    };
    localStorage.setItem(key, JSON.stringify(payload));
  }

  static getDraft(userNip: string, contextKey: string): { data: Partial<JurnalPembelajaran>; savedAt: string } | null {
    try {
      const key = `${STORAGE_KEYS.DRAFT_PREFIX}${userNip}_${contextKey}`;
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  static clearDraft(userNip: string, contextKey: string): void {
    const key = `${STORAGE_KEYS.DRAFT_PREFIX}${userNip}_${contextKey}`;
    localStorage.removeItem(key);
  }

  // Multi-sheet Excel (.xlsx) Exporter
  static exportToExcel(journals: JurnalPembelajaran[], config: AppConfig): void {
    const wb = XLSX.utils.book_new();

    // 1. Sheet Rekap Jurnal
    const rekapJurnalData = journals.map((j, index) => ({
      No: index + 1,
      'ID Jurnal': j.id,
      Tanggal: j.tanggal,
      'Alokasi Waktu': j.alokasi_waktu || '-',
      Guru: j.guru_nama,
      NIP: j.guru_nip,
      Kelas: j.kelas,
      Mapel: j.mapel,
      Materi: j.materi,
      'Mindful Learning': j.deep_learning.mindful,
      'Meaningful Learning': j.deep_learning.meaningful,
      'Joyful Learning': j.deep_learning.joyful,
      Ketercapaian: j.refleksi.ketercapaian,
      Kendala: j.refleksi.kendala,
      'Tindak Lanjut': j.refleksi.tindak_lanjut,
      Status: j.status,
      'Catatan Supervisi': j.catatan_supervisi || '-',
    }));
    const wsRekap = XLSX.utils.json_to_sheet(rekapJurnalData);
    XLSX.utils.book_append_sheet(wb, wsRekap, 'Sheet Rekap Jurnal');

    // 2. Sheet Kehadiran
    const kehadiranData = journals.map((j, index) => ({
      No: index + 1,
      'ID Jurnal': j.id,
      Tanggal: j.tanggal,
      Kelas: j.kelas,
      Mapel: j.mapel,
      'Siswa Hadir': j.kehadiran.hadir,
      Sakit: j.kehadiran.sakit,
      Izin: j.kehadiran.izin,
      Alpa: j.kehadiran.alpa,
      'Total Siswa': j.kehadiran.total,
      'Persentase Hadir (%)': j.kehadiran.total > 0 ? ((j.kehadiran.hadir / j.kehadiran.total) * 100).toFixed(1) + '%' : '0%',
      Keterangan: j.kehadiran.keterangan || '-',
    }));
    const wsKehadiran = XLSX.utils.json_to_sheet(kehadiranData);
    XLSX.utils.book_append_sheet(wb, wsKehadiran, 'Sheet Kehadiran');

    // 3. Sheet Validasi
    const validasiData = journals.map((j, index) => ({
      No: index + 1,
      'ID Jurnal': j.id,
      Tanggal: j.tanggal,
      Guru: j.guru_nama,
      Kelas: j.kelas,
      Status: j.status,
      'Tanggal Validasi': j.tanggal_validasi || '-',
      'Nama Validator': j.validator_nama || '-',
      'Catatan Supervisi': j.catatan_supervisi || '-',
      'Token QR Verifikasi': j.qr_token || '-',
    }));
    const wsValidasi = XLSX.utils.json_to_sheet(validasiData);
    XLSX.utils.book_append_sheet(wb, wsValidasi, 'Sheet Validasi');

    // 4. Sheet TP (Capaian & Tujuan Pembelajaran)
    const tpData = journals.map((j, index) => ({
      No: index + 1,
      'ID Jurnal': j.id,
      Kelas: j.kelas,
      Mapel: j.mapel,
      'Capaian Pembelajaran (CP)': j.cp,
      'Tujuan Pembelajaran (TP)': j.tp,
      'Alur Tujuan Pembelajaran (ATP)': j.atp,
    }));
    const wsTP = XLSX.utils.json_to_sheet(tpData);
    XLSX.utils.book_append_sheet(wb, wsTP, 'Sheet TP');

    // 5. Sheet Aktivitas
    const aktivitasData = journals.map((j, index) => ({
      No: index + 1,
      'ID Jurnal': j.id,
      Tanggal: j.tanggal,
      Kelas: j.kelas,
      Mapel: j.mapel,
      'Aktivitas Terlaksana': j.aktivitas.join(', '),
      'Jumlah Aktivitas': j.aktivitas.length,
      'Refleksi Guru': j.refleksi.narasi_refleksi,
      'Jumlah Dokumentasi': (j.dokumentasi || []).length,
    }));
    const wsAktivitas = XLSX.utils.json_to_sheet(aktivitasData);
    XLSX.utils.book_append_sheet(wb, wsAktivitas, 'Sheet Aktivitas');

    const fileName = `E-Jurnal_SMKN1SIDAYU_${new Date().toISOString().slice(0, 10)}.xlsx`;
    XLSX.writeFile(wb, fileName);
  }

  static resetToDefaults(): void {
    localStorage.removeItem(StorageService.CLEARED_SECTIONS_KEY);
    localStorage.setItem(STORAGE_KEYS.CONFIG, JSON.stringify(INITIAL_CONFIG));
    localStorage.setItem(STORAGE_KEYS.USERS, JSON.stringify(INITIAL_USERS));
    localStorage.removeItem(STORAGE_KEYS.CREDENTIALS);
    localStorage.setItem(STORAGE_KEYS.GURU, JSON.stringify(INITIAL_GURU));
    localStorage.setItem(STORAGE_KEYS.KELAS, JSON.stringify(INITIAL_KELAS));
    localStorage.setItem(STORAGE_KEYS.MAPEL, JSON.stringify(INITIAL_MAPEL));
    localStorage.setItem(STORAGE_KEYS.CP_TP, JSON.stringify(INITIAL_CP_TP));
    localStorage.setItem(STORAGE_KEYS.JADWAL, JSON.stringify(INITIAL_JADWAL));
    localStorage.setItem(STORAGE_KEYS.JURNAL, JSON.stringify(INITIAL_JURNAL));
  }
}
