import React, { useRef, useState } from 'react';
import {
  Download,
  FileSpreadsheet,
  Upload,
  CheckCircle2,
  AlertCircle,
  X,
  Loader2,
  FileDown,
} from 'lucide-react';
import {
  ImportMode,
  ImportSection,
  MasterImportContext,
  MasterImportError,
  MasterImportResult,
  TEMPLATE_META,
  downloadMasterTemplate,
  parseUploadedMasterFile,
} from '../../utils/masterDataImport';

export interface ImportApplySummary {
  added: number;
  updated?: number;
  unchanged?: number;
  skipped?: number;
  beforeTotal?: number;
  afterTotal?: number;
}

interface MasterDataImportPanelProps {
  section: ImportSection;
  context: MasterImportContext;
  onApplyImport: (
    rows: Array<Record<string, unknown>>,
    mode: ImportMode
  ) => Promise<ImportApplySummary | void> | ImportApplySummary | void;
  onNotifyError: (msg: string) => void;
  singleRecord?: boolean;
  defaultMode?: ImportMode;
  autoApplyDefault?: boolean;
}

interface LastAutoImportReport extends ImportApplySummary {
  fileName: string;
  errors: MasterImportError[];
}

export const MasterDataImportPanel: React.FC<MasterDataImportPanelProps> = ({
  section,
  context,
  onApplyImport,
  onNotifyError,
  singleRecord = false,
  defaultMode = 'upsert',
  autoApplyDefault = false,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isParsing, setIsParsing] = useState(false);
  const [isApplying, setIsApplying] = useState(false);
  const [mode, setMode] = useState<ImportMode>(defaultMode);
  const [autoApply, setAutoApply] = useState<boolean>(autoApplyDefault);
  const [preview, setPreview] = useState<MasterImportResult | null>(null);
  const [lastReport, setLastReport] = useState<LastAutoImportReport | null>(null);

  const meta = TEMPLATE_META[section];

  const handleDownloadTemplate = () => {
    try {
      downloadMasterTemplate(section, context, false);
    } catch {
      onNotifyError('Gagal membuat file template Excel. Silakan coba lagi.');
    }
  };

  const handleExportCurrent = () => {
    try {
      downloadMasterTemplate(section, context, true);
    } catch {
      onNotifyError('Gagal mengekspor data saat ini ke Excel.');
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const ext = file.name.split('.').pop()?.toLowerCase() || '';
    if (!['xlsx', 'xls', 'csv'].includes(ext)) {
      onNotifyError('Format file harus Excel (.xlsx / .xls) atau CSV (.csv).');
      return;
    }

    setLastReport(null);
    setIsParsing(true);
    try {
      const result = await parseUploadedMasterFile(file, section, context);
      if (autoApply && !singleRecord && result.validRows.length > 0) {
        setPreview(null);
        setIsParsing(false);
        setIsApplying(true);
        try {
          const summary = await onApplyImport(result.validRows, 'append');
          setLastReport({
            fileName: result.fileName,
            errors: result.errors,
            added: summary?.added ?? result.validRows.length,
            updated: summary?.updated ?? 0,
            unchanged: summary?.unchanged ?? 0,
            skipped: summary?.skipped ?? 0,
            beforeTotal: summary?.beforeTotal,
            afterTotal: summary?.afterTotal,
          });
        } catch {
          onNotifyError('Terjadi kesalahan saat menambahkan data impor secara otomatis.');
        } finally {
          setIsApplying(false);
        }
        return;
      }
      setMode(defaultMode);
      setPreview(result);
    } catch {
      onNotifyError('File tidak dapat dibaca. Pastikan menggunakan template resmi (.xlsx / .csv).');
    } finally {
      setIsParsing(false);
    }
  };

  const handleConfirmImport = async () => {
    if (!preview || preview.validRows.length === 0) return;
    setIsApplying(true);
    try {
      const rowsToApply = singleRecord ? [preview.validRows[0]] : preview.validRows;
      const summary = await onApplyImport(rowsToApply, mode);
      if (summary) {
        setLastReport({
          fileName: preview.fileName,
          errors: preview.errors,
          ...summary,
        });
      }
      setPreview(null);
    } catch {
      onNotifyError('Terjadi kesalahan saat menerapkan data impor.');
    } finally {
      setIsApplying(false);
    }
  };

  const previewColumns = meta.headers.slice(0, 6);
  const previewRows = preview ? preview.validRows.slice(0, 8) : [];

  return (
    <div className="bg-gradient-to-br from-emerald-50 via-white to-amber-50/60 rounded-3xl p-4 sm:p-5 border border-emerald-200/90 shadow-xs space-y-4">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-xs">
            <FileSpreadsheet className="w-5 h-5" />
          </div>
          <div>
            <h4 className="text-sm font-extrabold text-slate-900">
              Impor Data Massal — {meta.title}
            </h4>
            <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
              {meta.description} Mendukung file <span className="font-bold text-slate-800">.xlsx</span>, <span className="font-bold text-slate-800">.xls</span>, dan <span className="font-bold text-slate-800">.csv</span>.
            </p>
            {autoApplyDefault && !singleRecord && (
              <label className="inline-flex items-center gap-2 mt-2 text-xs font-bold text-emerald-900 bg-emerald-100/80 border border-emerald-200 px-2.5 py-1 rounded-xl cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={autoApply}
                  onChange={(e) => setAutoApply(e.target.checked)}
                  className="accent-emerald-600 w-3.5 h-3.5"
                />
                <span>Tambah otomatis saat file dipilih (data awal tetap ada)</span>
              </label>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleDownloadTemplate}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-emerald-50 text-emerald-800 border border-emerald-300 text-xs font-bold transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Unduh Template</span>
          </button>

          <button
            type="button"
            onClick={handleExportCurrent}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 text-xs font-bold transition-colors cursor-pointer"
            title="Unduh data saat ini dalam format template agar mudah diedit lalu diimpor kembali"
          >
            <FileDown className="w-3.5 h-3.5" />
            <span>Ekspor Data</span>
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            onChange={handleFileChange}
            className="hidden"
          />
          <button
            type="button"
            disabled={isParsing || isApplying}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-bold shadow-xs transition-colors cursor-pointer"
          >
            {isParsing || isApplying ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Upload className="w-3.5 h-3.5" />
            )}
            <span>
              {isParsing
                ? 'Membaca File...'
                : isApplying
                ? 'Menambahkan...'
                : autoApply && !singleRecord
                ? 'Impor & Tambah Auto'
                : 'Impor File'}
            </span>
          </button>
        </div>
      </div>

      {/* Auto-import Result Summary */}
      {lastReport && !preview && (
        <div className="bg-white rounded-2xl border border-emerald-200 p-3.5 space-y-2 shadow-2xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span className="font-extrabold text-slate-900">
                Impor selesai: {lastReport.fileName}
              </span>
              <span className="px-2 py-0.5 rounded-lg bg-emerald-100 text-emerald-800 font-bold">
                +{lastReport.added} Ditambahkan
              </span>
              {(lastReport.updated ?? 0) > 0 && (
                <span className="px-2 py-0.5 rounded-lg bg-amber-100 text-amber-800 font-bold">
                  {lastReport.updated} Diperbarui
                </span>
              )}
              {(lastReport.unchanged ?? 0) > 0 && (
                <span className="px-2 py-0.5 rounded-lg bg-sky-100 text-sky-800 font-bold">
                  {lastReport.unchanged} Sama (Tidak Diubah)
                </span>
              )}
              {(lastReport.skipped ?? 0) > 0 && (
                <span className="px-2 py-0.5 rounded-lg bg-slate-100 text-slate-700 font-bold">
                  {lastReport.skipped} Duplikat Identik Dilewati
                </span>
              )}
              {lastReport.beforeTotal !== undefined && lastReport.afterTotal !== undefined && (
                <span className="text-slate-600 font-semibold">
                  Total data: <strong className="text-slate-900">{lastReport.beforeTotal} → {lastReport.afterTotal}</strong>
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setLastReport(null)}
              className="p-1 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer"
              title="Tutup ringkasan"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          {lastReport.errors.length > 0 && (
            <div className="bg-rose-50 border border-rose-200 rounded-xl p-2.5 space-y-1 max-h-28 overflow-y-auto">
              <div className="text-[11px] font-bold text-rose-800">
                {lastReport.errors.length} baris dilewati karena format tidak lengkap:
              </div>
              {lastReport.errors.slice(0, 10).map((err, idx) => (
                <div key={idx} className="text-[11px] text-rose-700">
                  Baris {err.row}: {err.message}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Preview Panel */}
      {preview && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-extrabold text-slate-900">Pratinjau: {preview.fileName}</span>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-100 text-emerald-800 font-bold">
                <CheckCircle2 className="w-3 h-3" />
                {preview.validRows.length} Valid
              </span>
              {preview.errors.length > 0 && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-rose-100 text-rose-800 font-bold">
                  <AlertCircle className="w-3 h-3" />
                  {preview.errors.length} Dilewati
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={() => setPreview(null)}
              className="p-1 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer"
              title="Tutup pratinjau"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {!singleRecord && preview.validRows.length > 0 && (
            <div className="flex flex-wrap items-center gap-3 text-xs bg-slate-50 px-3 py-2 rounded-xl border border-slate-200/80">
              <span className="font-bold text-slate-700">Mode Impor:</span>
              <label className="inline-flex items-center gap-1.5 cursor-pointer font-semibold text-slate-800">
                <input
                  type="radio"
                  name={`import-mode-${section}`}
                  checked={mode === 'append'}
                  onChange={() => setMode('append')}
                  className="accent-emerald-600"
                />
                <span>Tambah Baru Saja (Data Awal Tetap Ada)</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer font-semibold text-slate-800">
                <input
                  type="radio"
                  name={`import-mode-${section}`}
                  checked={mode === 'upsert'}
                  onChange={() => setMode('upsert')}
                  className="accent-emerald-600"
                />
                <span>Gabung &amp; Perbarui (Hanya Data yang Berbeda)</span>
              </label>
            </div>
          )}

          {singleRecord && preview.validRows.length > 1 && (
            <p className="text-[11px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-1.5">
              Ditemukan {preview.validRows.length} baris. Identitas sekolah akan diperbarui menggunakan baris pertama.
            </p>
          )}

          {previewRows.length > 0 && (
            <div className="overflow-x-auto border border-slate-200 rounded-xl max-h-56 overflow-y-auto">
              <table className="w-full text-left text-[11px]">
                <thead className="bg-slate-100 text-slate-700 font-bold sticky top-0 uppercase text-[10px]">
                  <tr>
                    {previewColumns.map((col) => (
                      <th key={col} className="px-2.5 py-2 whitespace-nowrap">
                        {col}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {previewRows.map((row, idx) => (
                    <tr key={idx} className="hover:bg-slate-50">
                      {previewColumns.map((col) => {
                        const raw = row[col];
                        const text = Array.isArray(raw) ? raw.join(', ') : String(raw ?? '-');
                        return (
                          <td key={col} className="px-2.5 py-1.5 max-w-[200px] truncate text-slate-800">
                            {text || '-'}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {preview.validRows.length > previewRows.length && (
            <p className="text-[11px] text-slate-500">
              Menampilkan {previewRows.length} dari {preview.validRows.length} baris valid.
            </p>
          )}

          {preview.errors.length > 0 && (
            <div className="bg-rose-50 border border-rose-200 rounded-xl p-3 space-y-1 max-h-32 overflow-y-auto">
              <div className="text-[11px] font-bold text-rose-800">Catatan baris yang dilewati:</div>
              {preview.errors.slice(0, 15).map((err, idx) => (
                <div key={idx} className="text-[11px] text-rose-700">
                  Baris {err.row}: {err.message}
                </div>
              ))}
              {preview.errors.length > 15 && (
                <div className="text-[11px] font-semibold text-rose-700">
                  ...dan {preview.errors.length - 15} baris bermasalah lainnya.
                </div>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setPreview(null)}
              className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={preview.validRows.length === 0 || isApplying}
              onClick={handleConfirmImport}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white text-xs font-bold shadow-sm cursor-pointer"
            >
              {isApplying ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
              <span>
                {isApplying
                  ? 'Menyimpan...'
                  : singleRecord
                  ? 'Terapkan Identitas Sekolah'
                  : `Konfirmasi Impor (${preview.validRows.length} Data)`}
              </span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
