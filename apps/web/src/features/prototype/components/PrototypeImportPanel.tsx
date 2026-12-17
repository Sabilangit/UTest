import { useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  FileJson,
  KeyRound,
  Link2,
  Loader2,
  Puzzle,
  Upload,
} from 'lucide-react';
import { apiFetch, ApiError } from '../../../api/client.js';
import { useToast } from '../../../components/ToastProvider.js';

interface PrototypeImportPanelProps {
  studyId: string;
  onImported: () => void;
}

interface OfflineSyncBundle {
  figmaFileKey?: string | null;
  figmaFileName?: string | null;
  screens: {
    figmaNodeId: string;
    name: string;
    orderIndex: number;
    width: number;
    height: number;
    scrollDirection?: 'none' | 'vertical';
    fixedTopPx?: number;
    fixedBottomPx?: number;
    mimeType?: 'image/png' | 'image/jpeg' | 'image/webp';
    imageBase64: string;
  }[];
  hotspots?: {
    screenFigmaNodeId: string;
    figmaNodeId?: string;
    label?: string;
    xPct: number;
    yPct: number;
    wPct: number;
    hPct: number;
    actionType?: 'navigate' | 'overlay' | 'back' | 'close_overlay';
    targetFigmaNodeId?: string | null;
    transitionType?: 'instant' | 'dissolve' | 'slide_left' | 'slide_right' | 'slide_up' | 'slide_down';
    overlayPosition?: 'center' | 'bottom' | 'top_left';
  }[];
}

function readImageDimensions(file: File): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const dims = {
        width: img.naturalWidth || 390,
        height: img.naturalHeight || 844,
      };
      URL.revokeObjectURL(url);
      resolve(dims);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve({ width: 390, height: 844 });
    };
    img.src = url;
  });
}

export function PrototypeImportPanel({ studyId, onImported }: PrototypeImportPanelProps) {
  const { toast } = useToast();
  const [tab, setTab] = useState<'plugin' | 'rest' | 'manual'>('plugin');

  // Plugin sync state
  const [syncToken, setSyncToken] = useState('');
  const [minting, setMinting] = useState(false);
  const [copiedField, setCopiedField] = useState<'url' | 'token' | null>(null);
  const [importingBundle, setImportingBundle] = useState(false);
  const [bundleProgress, setBundleProgress] = useState('');
  const jsonInputRef = useRef<HTMLInputElement | null>(null);

  // REST API state
  const [figmaUrl, setFigmaUrl] = useState('');
  const [accessToken, setAccessToken] = useState('');
  const [restImporting, setRestImporting] = useState(false);
  const [restError, setRestError] = useState<{ code: string; message: string } | null>(null);

  // Manual image upload state
  const [uploadingFiles, setUploadingFiles] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const serverUrl = window.location.origin;

  const handleMintToken = async () => {
    setMinting(true);
    try {
      const res = await apiFetch<{ syncToken: string }>(
        `/api/studies/${studyId}/prototype/sync-token`,
        { method: 'POST' },
      );
      setSyncToken(res.syncToken);
      toast('Token Sync dibuat (berlaku 15 menit)');
    } catch {
      toast('Gagal membuat Token Sync', 'error');
    } finally {
      setMinting(false);
    }
  };

  const copyText = async (field: 'url' | 'token', val: string, label: string) => {
    await navigator.clipboard.writeText(val);
    setCopiedField(field);
    window.setTimeout(() => setCopiedField(null), 1600);
    toast(label);
  };

  const handleBundleUpload = async (file: File) => {
    setImportingBundle(true);
    setBundleProgress('Membaca file...');
    try {
      const parsed = JSON.parse(await file.text()) as OfflineSyncBundle;
      if (!Array.isArray(parsed.screens) || parsed.screens.length === 0) {
        throw new Error('File tidak berisi daftar screen.');
      }

      const { syncToken: token } = await apiFetch<{ syncToken: string }>(
        `/api/studies/${studyId}/prototype/sync-token`,
        { method: 'POST' },
      );

      const authHeaders = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      };

      const initRes = await fetch('/api/public/prototype/sync/init', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          replaceExisting: true,
          figmaFileKey: parsed.figmaFileKey ?? null,
          figmaFileName: parsed.figmaFileName ?? file.name.replace(/\.json$/i, ''),
        }),
      });
      if (!initRes.ok) throw new Error('Gagal memulai sync bundle.');

      for (let i = 0; i < parsed.screens.length; i++) {
        const scr = parsed.screens[i];
        setBundleProgress(`Mengunggah screen ${i + 1}/${parsed.screens.length}...`);
        const scrRes = await fetch('/api/public/prototype/sync/screen', {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify(scr),
        });
        if (!scrRes.ok) {
          throw new Error(`Gagal mengunggah screen "${scr.name}".`);
        }
      }

      if (Array.isArray(parsed.hotspots) && parsed.hotspots.length > 0) {
        setBundleProgress('Menyimpan hotspot...');
        const hsRes = await fetch('/api/public/prototype/sync/hotspots', {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({ hotspots: parsed.hotspots }),
        });
        if (!hsRes.ok) throw new Error('Gagal menyimpan hotspot.');
      }

      toast(`${parsed.screens.length} screen berhasil diimpor`);
      onImported();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'File bundle tidak valid', 'error');
    } finally {
      setImportingBundle(false);
      setBundleProgress('');
      if (jsonInputRef.current) jsonInputRef.current.value = '';
    }
  };

  const handleRestImport = async (e: FormEvent) => {
    e.preventDefault();
    setRestError(null);
    setRestImporting(true);
    try {
      const res = await apiFetch<{ screenCount: number; hotspotCount: number }>(
        `/api/studies/${studyId}/prototype/import/figma-rest`,
        {
          method: 'POST',
          body: JSON.stringify({ figmaUrl, accessToken }),
        },
      );
      setAccessToken('');
      toast(`Berhasil impor ${res.screenCount} screen & ${res.hotspotCount} hotspot`);
      onImported();
    } catch (err) {
      if (err instanceof ApiError) {
        setRestError({ code: err.code, message: err.message });
      } else {
        setRestError({ code: 'INTERNAL_ERROR', message: 'Gagal mengimpor dari Figma.' });
      }
    } finally {
      setRestImporting(false);
    }
  };

  const handleManualFiles = async (files: FileList) => {
    setUploadingFiles(true);
    let successCount = 0;
    try {
      for (const file of Array.from(files)) {
        if (file.size > 3 * 1024 * 1024) {
          toast(`"${file.name}" melebihi batas 3 MB`, 'error');
          continue;
        }
        const dims = await readImageDimensions(file);
        const form = new FormData();
        form.append('file', file);
        form.append('name', file.name.replace(/\.[^.]+$/, ''));
        form.append('width', String(dims.width));
        form.append('height', String(dims.height));

        const res = await fetch(`/api/studies/${studyId}/prototype/screens`, {
          method: 'POST',
          credentials: 'include',
          body: form,
        });
        if (res.ok) {
          successCount++;
        }
      }
      if (successCount > 0) {
        toast(`${successCount} screen diunggah`);
        onImported();
      }
    } finally {
      setUploadingFiles(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  return (
    <div className="bg-white border border-zinc-200 rounded-lg p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-medium text-zinc-900">Impor Screen Prototype</h3>
        <div
          role="tablist"
          aria-label="Sumber impor prototype"
          className="inline-flex rounded-md border border-zinc-200 p-0.5 bg-zinc-50"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'plugin'}
            onClick={() => setTab('plugin')}
            className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded cursor-pointer ${
              tab === 'plugin'
                ? 'bg-white text-zinc-900 border border-zinc-200'
                : 'text-zinc-600 border border-transparent'
            }`}
          >
            <Puzzle className="w-3 h-3" />
            Plugin Figma
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'rest'}
            onClick={() => setTab('rest')}
            className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded cursor-pointer ${
              tab === 'rest'
                ? 'bg-white text-zinc-900 border border-zinc-200'
                : 'text-zinc-600 border border-transparent'
            }`}
          >
            <Link2 className="w-3 h-3" />
            Link Figma
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'manual'}
            onClick={() => setTab('manual')}
            className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded cursor-pointer ${
              tab === 'manual'
                ? 'bg-white text-zinc-900 border border-zinc-200'
                : 'text-zinc-600 border border-transparent'
            }`}
          >
            <Upload className="w-3 h-3" />
            Upload Gambar
          </button>
        </div>
      </div>

      {tab === 'plugin' && (
        <div className="space-y-3 text-xs">
          <div className="bg-zinc-50 border border-zinc-200 rounded-md p-3 flex flex-wrap items-center justify-between gap-2">
            <span className="text-zinc-700">
              Gratis & tanpa batas di akun Figma Starter (hotspot + scroll otomatis terbaca).
            </span>
            <button
              type="button"
              onClick={handleMintToken}
              disabled={minting}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-zinc-900 text-white font-medium hover:bg-zinc-800 disabled:opacity-50 cursor-pointer shrink-0"
            >
              {minting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <KeyRound className="w-3.5 h-3.5" />
              )}
              {syncToken ? 'Buat Token Baru' : 'Buat Token Sync'}
            </button>
          </div>

          {syncToken && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-medium text-zinc-600 mb-1">
                  URL Server UTest
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    readOnly
                    value={serverUrl}
                    className="flex-1 min-w-0 px-2.5 py-1.5 font-mono text-xs bg-zinc-50 border border-zinc-200 rounded-md"
                  />
                  <button
                    type="button"
                    onClick={() => copyText('url', serverUrl, 'URL Server disalin')}
                    className="px-2.5 py-1.5 border border-zinc-200 rounded-md bg-white hover:bg-zinc-50 cursor-pointer"
                    aria-label="Salin URL Server"
                  >
                    {copiedField === 'url' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-700" />
                    ) : (
                      <Copy className="w-3.5 h-3.5 text-zinc-600" />
                    )}
                  </button>
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-zinc-600 mb-1">
                  Token Sync (15 menit)
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    readOnly
                    value={syncToken}
                    className="flex-1 min-w-0 px-2.5 py-1.5 font-mono text-xs bg-zinc-50 border border-zinc-200 rounded-md"
                  />
                  <button
                    type="button"
                    onClick={() => copyText('token', syncToken, 'Token Sync disalin')}
                    className="px-2.5 py-1.5 border border-zinc-200 rounded-md bg-white hover:bg-zinc-50 cursor-pointer"
                    aria-label="Salin Token Sync"
                  >
                    {copiedField === 'token' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-700" />
                    ) : (
                      <Copy className="w-3.5 h-3.5 text-zinc-600" />
                    )}
                  </button>
                </div>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-zinc-100">
            <span className="text-[11px] text-zinc-500 font-mono">
              Figma: Plugins → Development → Import plugin from manifest (packages/figma-plugin/manifest.json)
            </span>

            <input
              ref={jsonInputRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleBundleUpload(f);
              }}
            />
            <button
              type="button"
              disabled={importingBundle}
              onClick={() => jsonInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 font-medium cursor-pointer disabled:opacity-50"
            >
              {importingBundle ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  {bundleProgress || 'Mengimpor...'}
                </>
              ) : (
                <>
                  <FileJson className="w-3.5 h-3.5" />
                  Impor File (.utest-proto.json)
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {tab === 'rest' && (
        <form onSubmit={handleRestImport} className="space-y-3 text-xs">
          {restError && (
            <div
              role="alert"
              className="px-3 py-2.5 rounded-md bg-amber-50 border border-amber-200 text-amber-900 space-y-2"
            >
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <span>{restError.message}</span>
              </div>
              {restError.code === 'FIGMA_RATE_LIMIT' && (
                <button
                  type="button"
                  onClick={() => setTab('plugin')}
                  className="px-2.5 py-1 rounded bg-zinc-900 text-white font-medium cursor-pointer"
                >
                  Pindah ke Plugin Figma
                </button>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="figma-rest-url"
                className="block font-medium text-zinc-700 mb-1"
              >
                Link File / Prototype Figma
              </label>
              <input
                id="figma-rest-url"
                type="url"
                required
                value={figmaUrl}
                onChange={(e) => setFigmaUrl(e.target.value)}
                placeholder="https://www.figma.com/design/..."
                className="w-full px-3 py-2 text-xs font-mono border border-zinc-200 rounded-md"
              />
            </div>
            <div>
              <label
                htmlFor="figma-rest-token"
                className="block font-medium text-zinc-700 mb-1"
              >
                Personal Access Token
              </label>
              <input
                id="figma-rest-token"
                type="password"
                required
                value={accessToken}
                onChange={(e) => setAccessToken(e.target.value)}
                placeholder="figd_... (tidak disimpan di server)"
                className="w-full px-3 py-2 text-xs font-mono border border-zinc-200 rounded-md"
              />
            </div>
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-zinc-500">
              Cocok untuk akun Figma Pro / Education / Organization.
            </span>
            <button
              type="submit"
              disabled={restImporting}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-zinc-900 text-white font-medium hover:bg-zinc-800 disabled:opacity-50 cursor-pointer"
            >
              {restImporting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {restImporting ? 'Mengimpor...' : 'Impor dari Link'}
            </button>
          </div>
        </form>
      )}

      {tab === 'manual' && (
        <div className="space-y-2.5 text-xs">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) {
                void handleManualFiles(e.target.files);
              }
            }}
          />
          <button
            type="button"
            disabled={uploadingFiles}
            onClick={() => fileInputRef.current?.click()}
            className="w-full border border-dashed border-zinc-300 rounded-lg py-6 px-4 text-center hover:bg-zinc-50 transition-colors cursor-pointer disabled:opacity-50 flex flex-col items-center gap-2"
          >
            {uploadingFiles ? (
              <Loader2 className="w-5 h-5 animate-spin text-zinc-500" />
            ) : (
              <Upload className="w-5 h-5 text-zinc-400" />
            )}
            <span className="font-medium text-zinc-800">
              {uploadingFiles ? 'Mengunggah screen...' : 'Pilih PNG / JPG / WebP (bisa banyak)'}
            </span>
            <span className="text-[11px] text-zinc-500">Maksimal 3 MB per gambar</span>
          </button>
        </div>
      )}
    </div>
  );
}
