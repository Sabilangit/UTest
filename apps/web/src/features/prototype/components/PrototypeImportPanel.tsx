import { useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  FileJson,
  KeyRound,
  Link2,
  Loader2,
  Puzzle,
  Search,
  Upload,
} from 'lucide-react';
import {
  mergeFigmaDiagnostics,
  sanitizeFigmaNodeId,
  type FigmaImportDiagnostic,
  type FigmaImportPlan,
  type FigmaPageFramesResult,
  type FigmaPlanFrame,
  type FigmaPlanHotspot,
  type PrototypeActionPayload,
  type PrototypeActionType,
  type PrototypeOverlayPosition,
  type PrototypeScreenKind,
  type PrototypeScreenMeta,
  type PrototypeScrollDirection,
  type PrototypeTransitionType,
  type PrototypeTriggerConfig,
  type PrototypeTriggerType,
  type PrototypeVariableModesMap,
  type PrototypeVariableValue,
} from '@utest/shared';
import { apiFetch, ApiError } from '../../../api/client.js';
import { useToast } from '../../../components/ToastProvider.js';
import { TabList } from '../../../components/ui/index.js';
import { FigmaDiagnosticsBox } from './FigmaDiagnosticsBox.js';

interface PrototypeImportPanelProps {
  studyId: string;
  existingTaskCount?: number;
  lastDiagnostics?: FigmaImportDiagnostic[];
  onImported: () => void | Promise<unknown>;
}

interface OfflineSyncBundle {
  figmaFileKey?: string | null;
  figmaFileName?: string | null;
  flowStartFigmaNodeIds?: string[];
  initialVariables?: Record<string, PrototypeVariableValue>;
  variableModes?: PrototypeVariableModesMap;
  diagnostics?: FigmaImportDiagnostic[];
  screens: {
    figmaNodeId: string;
    name: string;
    orderIndex: number;
    width: number;
    height: number;
    scrollDirection?: PrototypeScrollDirection;
    fixedTopPx?: number;
    fixedBottomPx?: number;
    screenKind?: PrototypeScreenKind;
    screenMeta?: PrototypeScreenMeta;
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
    zIndex?: number;
    triggerType?: PrototypeTriggerType;
    triggerConfig?: PrototypeTriggerConfig;
    actionType?: PrototypeActionType;
    actionPayload?: PrototypeActionPayload;
    targetFigmaNodeId?: string | null;
    transitionType?: PrototypeTransitionType;
    overlayPosition?: PrototypeOverlayPosition;
  }[];
}

function buildScreenGroupedChunks<T extends { screenFigmaNodeId: string }>(
  screenIds: string[],
  hotspots: T[],
  maxPerChunk: number,
): { screenIds: string[]; hotspots: T[] }[] {
  const byScreen = new Map<string, T[]>();
  for (const id of screenIds) byScreen.set(id, []);
  for (const h of hotspots) {
    const list = byScreen.get(h.screenFigmaNodeId);
    if (list) list.push(h);
    else byScreen.set(h.screenFigmaNodeId, [h]);
  }

  const chunks: { screenIds: string[]; hotspots: T[] }[] = [];
  let curScreenIds: string[] = [];
  let curHotspots: T[] = [];

  for (const [screenId, list] of byScreen.entries()) {
    if (list.length > maxPerChunk) {
      if (curScreenIds.length > 0) {
        chunks.push({ screenIds: curScreenIds, hotspots: curHotspots });
        curScreenIds = [];
        curHotspots = [];
      }
      for (let i = 0; i < list.length; i += maxPerChunk) {
        chunks.push({ screenIds: [], hotspots: list.slice(i, i + maxPerChunk) });
      }
      continue;
    }
    if (curHotspots.length > 0 && curHotspots.length + list.length > maxPerChunk) {
      chunks.push({ screenIds: curScreenIds, hotspots: curHotspots });
      curScreenIds = [];
      curHotspots = [];
    }
    curScreenIds.push(screenId);
    curHotspots.push(...list);
  }

  if (curScreenIds.length > 0 || curHotspots.length > 0) {
    chunks.push({ screenIds: curScreenIds, hotspots: curHotspots });
  }
  return chunks;
}

class CancelledImportError extends Error {}

const HOTSPOT_CHUNK_SIZE = 200;
const RENDER_CHUNK_SIZE = 20;
const BATCH_SAVE_SIZE = 5;
const FINALIZE_HOTSPOT_CHUNK = 250;

function pauseMs(ms: number) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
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

export function PrototypeImportPanel({
  studyId,
  existingTaskCount = 0,
  lastDiagnostics = [],
  onImported,
}: PrototypeImportPanelProps) {
  const { toast } = useToast();
  const [tab, setTab] = useState<'plugin' | 'rest' | 'manual'>('plugin');
  const [importDiagnostics, setImportDiagnostics] = useState<FigmaImportDiagnostic[] | null>(null);
  const [clearingDiagnostics, setClearingDiagnostics] = useState(false);

  const handleClearDiagnostics = async () => {
    setClearingDiagnostics(true);
    try {
      await apiFetch(`/api/studies/${studyId}/prototype/config`, {
        method: 'PATCH',
        body: JSON.stringify({ lastImportDiagnostics: [] }),
      });
      setImportDiagnostics(null);
      await onImported();
      toast('Notifikasi diagnostik dibersihkan');
    } catch (err) {
      toast(
        err instanceof ApiError ? err.message : 'Gagal membersihkan notifikasi diagnostik',
        'error',
      );
    } finally {
      setClearingDiagnostics(false);
    }
  };

  // Plugin sync state
  const [syncToken, setSyncToken] = useState('');
  const [minting, setMinting] = useState(false);
  const [copiedField, setCopiedField] = useState<'url' | 'token' | null>(null);
  const [importingBundle, setImportingBundle] = useState(false);
  const [bundleProgress, setBundleProgress] = useState('');
  const jsonInputRef = useRef<HTMLInputElement | null>(null);

  // Lazy-depth chunked REST API state
  const [figmaUrl, setFigmaUrl] = useState('');
  const [accessToken, setAccessToken] = useState('');
  const [loadingPlan, setLoadingPlan] = useState(false);
  const [loadingPageFrames, setLoadingPageFrames] = useState(false);
  const [figmaPlan, setFigmaPlan] = useState<FigmaImportPlan | null>(null);
  const [pageFramesMap, setPageFramesMap] = useState<Record<string, FigmaPlanFrame[]>>({});
  const [selectedPageId, setSelectedPageId] = useState('');
  const [selectedNodeIds, setSelectedNodeIds] = useState<Set<string>>(() => new Set());
  const [frameSearch, setFrameSearch] = useState('');
  const [importingPlan, setImportingPlan] = useState(false);
  const [syncMode, setSyncMode] = useState<'merge' | 'replace'>('merge');
  const [importProgress, setImportProgress] = useState<{ pct: number; label: string } | null>(null);
  const [canCancelImport, setCanCancelImport] = useState(true);
  const [restError, setRestError] = useState<{ code: string; message: string } | null>(null);
  const cancelImportRef = useRef(false);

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
          replaceExisting: syncMode === 'replace',
          syncMode,
          figmaFileKey: parsed.figmaFileKey ?? null,
          figmaFileName: parsed.figmaFileName ?? file.name.replace(/\.json$/i, ''),
          flowStartFigmaNodeIds: Array.isArray(parsed.flowStartFigmaNodeIds)
            ? parsed.flowStartFigmaNodeIds
            : [],
          initialVariables: parsed.initialVariables ?? {},
          variableModes: parsed.variableModes ?? {},
        }),
      });
      if (!initRes.ok) throw new Error('Gagal memulai sync bundle.');

      const uploadedNodeIds: string[] = [];
      const failedScreenNames: string[] = [];
      for (let i = 0; i < parsed.screens.length; i++) {
        const scr = parsed.screens[i];
        const safeNodeId = sanitizeFigmaNodeId(scr.figmaNodeId);
        setBundleProgress(`Mengunggah screen ${i + 1}/${parsed.screens.length}...`);
        const scrRes = await fetch('/api/public/prototype/sync/screen', {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({
            ...scr,
            figmaNodeId: safeNodeId,
            width: Math.max(1, Math.min(4096, Math.round(scr.width))),
            height: Math.max(1, Math.min(16000, Math.round(scr.height))),
            syncMode,
          }),
        });
        if (!scrRes.ok) {
          const errJson = await scrRes.json().catch(() => null);
          const reason =
            typeof errJson?.message === 'string' ? errJson.message : `HTTP ${scrRes.status}`;
          failedScreenNames.push(`${scr.name} (${reason})`);
          continue;
        }
        uploadedNodeIds.push(safeNodeId);
      }

      if (uploadedNodeIds.length === 0) {
        throw new Error('Semua screen di file JSON gagal diunggah.');
      }

      const uploadedSet = new Set(uploadedNodeIds);
      const validHotspots = (Array.isArray(parsed.hotspots) ? parsed.hotspots : [])
        .map((h) => {
          const screenId = sanitizeFigmaNodeId(h.screenFigmaNodeId);
          // Provide deterministic figmaNodeId fallback when legacy bundles omit it
          const rawHsId =
            h.figmaNodeId && h.figmaNodeId.trim()
              ? h.figmaNodeId
              : `bundle:${screenId}:${h.label || ''}:${h.xPct}:${h.yPct}:${h.wPct}:${h.hPct}`;
          return {
            ...h,
            screenFigmaNodeId: screenId,
            figmaNodeId: sanitizeFigmaNodeId(rawHsId),
            targetFigmaNodeId: h.targetFigmaNodeId
              ? sanitizeFigmaNodeId(h.targetFigmaNodeId)
              : null,
          };
        })
        .filter((h) => uploadedSet.has(h.screenFigmaNodeId));

      const baseDiagnostics = Array.isArray(parsed.diagnostics) ? parsed.diagnostics : [];
      const chunks = buildScreenGroupedChunks(
        uploadedNodeIds,
        validHotspots,
        FINALIZE_HOTSPOT_CHUNK,
      );
      let finalDiagnostics = baseDiagnostics;
      let relinkedCount = 0;

      if (chunks.length === 0) {
        setBundleProgress('Menyimpan konfigurasi...');
        const hsRes = await fetch('/api/public/prototype/sync/hotspots', {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({
            syncMode,
            replaceHotspotScreenNodeIds: syncMode === 'merge' ? uploadedNodeIds : undefined,
            hotspots: [],
            finish: true,
            flowStartFigmaNodeIds: parsed.flowStartFigmaNodeIds ?? [],
            initialVariables: parsed.initialVariables ?? {},
            variableModes: parsed.variableModes ?? {},
            diagnostics: baseDiagnostics,
          }),
        });
        if (!hsRes.ok) throw new Error('Gagal menyimpan hotspot.');
        const hsJson = await hsRes.json().catch(() => ({}));
        if (Array.isArray(hsJson.diagnostics)) finalDiagnostics = hsJson.diagnostics;
        relinkedCount = Number(hsJson.relinkedCount ?? 0);
      } else {
        let sentCount = 0;
        for (let i = 0; i < chunks.length; i++) {
          const ch = chunks[i];
          const isLast = i === chunks.length - 1;
          sentCount += ch.hotspots.length;
          setBundleProgress(
            `Menyimpan hotspot ${Math.min(validHotspots.length, sentCount)}/${validHotspots.length}...`,
          );
          const hsRes = await fetch('/api/public/prototype/sync/hotspots', {
            method: 'POST',
            headers: authHeaders,
            body: JSON.stringify({
              syncMode,
              replaceHotspotScreenNodeIds:
                syncMode === 'merge' && ch.screenIds.length > 0 ? ch.screenIds : undefined,
              hotspots: ch.hotspots,
              finish: isLast,
              flowStartFigmaNodeIds: isLast ? (parsed.flowStartFigmaNodeIds ?? []) : undefined,
              initialVariables: isLast ? (parsed.initialVariables ?? {}) : undefined,
              variableModes: isLast ? (parsed.variableModes ?? {}) : undefined,
              diagnostics: isLast ? baseDiagnostics : undefined,
            }),
          });
          if (!hsRes.ok) throw new Error('Gagal menyimpan hotspot.');
          if (isLast) {
            const hsJson = await hsRes.json().catch(() => ({}));
            if (Array.isArray(hsJson.diagnostics)) finalDiagnostics = hsJson.diagnostics;
            relinkedCount = Number(hsJson.relinkedCount ?? 0);
          }
        }
      }

      if (failedScreenNames.length > 0) {
        finalDiagnostics = mergeFigmaDiagnostics(
          [
            {
              code: 'download_failed',
              severity: 'error',
              count: failedScreenNames.length,
              message: 'Sebagian screen di file JSON gagal diunggah ke server.',
              frames: failedScreenNames.slice(0, 25),
            },
          ],
          finalDiagnostics,
        );
      }
      setImportDiagnostics(finalDiagnostics);

      toast(
        failedScreenNames.length > 0
          ? `${uploadedNodeIds.length} screen diimpor (${failedScreenNames.length} gagal)`
          : relinkedCount > 0
            ? `${uploadedNodeIds.length} screen diimpor · ${relinkedCount} hotspot tersambung ulang`
            : `${uploadedNodeIds.length} screen berhasil diimpor`,
      );
      onImported();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'File bundle tidak valid', 'error');
    } finally {
      setImportingBundle(false);
      setBundleProgress('');
      if (jsonInputRef.current) jsonInputRef.current.value = '';
    }
  };

  const handleLoadPlan = async (e: FormEvent) => {
    e.preventDefault();
    setRestError(null);
    setLoadingPlan(true);
    try {
      const plan = await apiFetch<FigmaImportPlan>(
        `/api/studies/${studyId}/prototype/import/figma-plan`,
        {
          method: 'POST',
          body: JSON.stringify({ figmaUrl, accessToken }),
        },
      );
      setFigmaPlan(plan);
      setPageFramesMap({ [plan.defaultPageId]: plan.initialPageFrames });
      setSelectedPageId(plan.defaultPageId);
      setSelectedNodeIds(new Set(plan.initialPageFrames.map((f) => f.figmaNodeId)));
      setFrameSearch('');
    } catch (err) {
      if (err instanceof ApiError) {
        setRestError({ code: err.code, message: err.message });
      } else {
        setRestError({ code: 'INTERNAL_ERROR', message: 'Gagal memuat daftar frame Figma.' });
      }
    } finally {
      setLoadingPlan(false);
    }
  };

  const handleSelectPage = async (nextPageId: string) => {
    if (!figmaPlan) return;
    setSelectedPageId(nextPageId);
    setFrameSearch('');
    setRestError(null);

    const cached = pageFramesMap[nextPageId];
    if (cached) {
      setSelectedNodeIds(new Set(cached.map((f) => f.figmaNodeId)));
      return;
    }

    if (!accessToken.trim()) {
      setRestError({
        code: 'UNAUTHORIZED',
        message: 'Token diperlukan untuk memuat frame halaman lain.',
      });
      setSelectedNodeIds(new Set());
      return;
    }

    setLoadingPageFrames(true);
    try {
      const res = await apiFetch<FigmaPageFramesResult>(
        `/api/studies/${studyId}/prototype/import/figma-page-frames`,
        {
          method: 'POST',
          body: JSON.stringify({
            fileKey: figmaPlan.fileKey,
            accessToken,
            pageId: nextPageId,
          }),
        },
      );
      setPageFramesMap((prev) => ({ ...prev, [nextPageId]: res.frames }));
      setSelectedNodeIds(new Set(res.frames.map((f) => f.figmaNodeId)));
    } catch (err) {
      if (err instanceof ApiError) {
        setRestError({ code: err.code, message: err.message });
      } else {
        setRestError({ code: 'INTERNAL_ERROR', message: 'Gagal memuat frame halaman Figma.' });
      }
      setSelectedNodeIds(new Set());
    } finally {
      setLoadingPageFrames(false);
    }
  };

  const activeFrames = selectedPageId ? pageFramesMap[selectedPageId] ?? [] : [];
  const selectedFrames = activeFrames.filter((f) => selectedNodeIds.has(f.figmaNodeId));

  const handleImportSelected = async () => {
    if (!figmaPlan || selectedFrames.length === 0) return;
    if (!accessToken.trim()) {
      setRestError({
        code: 'UNAUTHORIZED',
        message: 'Masukkan kembali Personal Access Token untuk mengekstrak & merender frame.',
      });
      return;
    }

    cancelImportRef.current = false;
    setCanCancelImport(true);
    setRestError(null);
    setImportingPlan(true);
    setImportProgress({ pct: 2, label: 'Memulai ekstraksi hotspot...' });

    let totalImported = 0;
    let totalFailed = 0;
    const failedNames: string[] = [];

    try {
      // Phase 1 (0–20%): extract hotspots, cross-page targets, interactive component variants, scroll/fixed layers
      const allHotspots: FigmaPlanHotspot[] = [];
      const overlayTargetSet = new Set<string>();
      const auxScreensMap = new Map<string, FigmaPlanFrame>();
      const screenMetaUpdates: Record<string, PrototypeScreenMeta> = {};
      let initialVariables: Record<string, PrototypeVariableValue> = {};
      let flowStartFigmaNodeIds: string[] = figmaPlan.flowStartFigmaNodeIds ?? [];
      let collectedDiagnostics: FigmaImportDiagnostic[] = figmaPlan.diagnostics ?? [];
      const hotspotChunks = Math.ceil(selectedFrames.length / HOTSPOT_CHUNK_SIZE);

      for (let i = 0; i < selectedFrames.length; i += HOTSPOT_CHUNK_SIZE) {
        if (cancelImportRef.current) throw new CancelledImportError();
        if (i > 0 && hotspotChunks > 3) await pauseMs(200);
        const chunk = selectedFrames.slice(i, i + HOTSPOT_CHUNK_SIZE);
        const res = await apiFetch<{
          hotspots: FigmaPlanHotspot[];
          overlayTargetIds: string[];
          flowStartFigmaNodeIds?: string[];
          auxiliaryScreens?: FigmaPlanFrame[];
          screenMetaUpdates?: Record<string, PrototypeScreenMeta>;
          initialVariables?: Record<string, PrototypeVariableValue>;
          diagnostics?: FigmaImportDiagnostic[];
        }>(`/api/studies/${studyId}/prototype/import/figma-hotspots`, {
          method: 'POST',
          body: JSON.stringify({
            fileKey: figmaPlan.fileKey,
            accessToken,
            pageId: selectedPageId || undefined,
            allPageIds: figmaPlan.pages.map((p) => p.id),
            nodeIds: chunk.map((f) => f.figmaNodeId),
          }),
        });
        allHotspots.push(...res.hotspots);
        for (const id of res.overlayTargetIds) overlayTargetSet.add(id);
        for (const aux of res.auxiliaryScreens ?? []) {
          if (!auxScreensMap.has(aux.figmaNodeId)) auxScreensMap.set(aux.figmaNodeId, aux);
        }
        if (res.screenMetaUpdates) {
          Object.assign(screenMetaUpdates, res.screenMetaUpdates);
        }
        if (res.initialVariables) {
          initialVariables = { ...initialVariables, ...res.initialVariables };
        }
        if (Array.isArray(res.flowStartFigmaNodeIds) && res.flowStartFigmaNodeIds.length > 0) {
          flowStartFigmaNodeIds = res.flowStartFigmaNodeIds;
        }
        collectedDiagnostics = mergeFigmaDiagnostics(collectedDiagnostics, res.diagnostics);

        const done = Math.min(selectedFrames.length, i + chunk.length);
        setImportProgress({
          pct: Math.round(2 + (done / selectedFrames.length) * 18),
          label: `Mengekstrak hotspot & komponen ${done}/${selectedFrames.length}...`,
        });
      }

      // Combine selected frames (enriched with screenMeta) + auxiliary screens (cross-page, variants, scroll/fixed layers)
      const selectedIdSet = new Set(selectedFrames.map((f) => f.figmaNodeId));
      const allFramesToImport: FigmaPlanFrame[] = [
        ...selectedFrames.map((f) => ({
          ...f,
          screenKind: f.screenKind ?? ('screen' as const),
          screenMeta: screenMetaUpdates[f.figmaNodeId] ?? f.screenMeta ?? {},
        })),
        ...Array.from(auxScreensMap.values())
          .filter((aux) => !selectedIdSet.has(aux.figmaNodeId))
          .map((aux) => ({
            ...aux,
            screenMeta: screenMetaUpdates[aux.figmaNodeId] ?? aux.screenMeta ?? {},
          })),
      ];

      // Phase 2 (20–40%): render image URLs with automatic scale retry for failed frames
      const needsPng = (f: FigmaPlanFrame) =>
        f.screenKind === 'variant' || f.screenKind === 'layer' || overlayTargetSet.has(f.figmaNodeId);

      const buckets = [
        {
          format: 'png' as const,
          scale: 1,
          frames: allFramesToImport.filter((f) => needsPng(f) && f.width >= 900),
        },
        {
          format: 'png' as const,
          scale: 1.5,
          frames: allFramesToImport.filter((f) => needsPng(f) && f.width < 900),
        },
        {
          format: 'jpg' as const,
          scale: 1,
          frames: allFramesToImport.filter((f) => !needsPng(f) && f.width >= 900),
        },
        {
          format: 'jpg' as const,
          scale: 1.5,
          frames: allFramesToImport.filter((f) => !needsPng(f) && f.width < 900),
        },
      ];

      const totalRenderChunks = buckets.reduce(
        (sum, b) => sum + Math.ceil(b.frames.length / RENDER_CHUNK_SIZE),
        0,
      );
      const imageUrlMap = new Map<string, string>();
      const frameByNodeId = new Map(allFramesToImport.map((f) => [f.figmaNodeId, f]));
      const frameNameByNodeId = new Map(allFramesToImport.map((f) => [f.figmaNodeId, f.name]));
      const failedRenderPool: FigmaPlanFrame[] = [];
      let renderedRequested = 0;
      let renderChunkSeq = 0;

      for (const bucket of buckets) {
        for (let i = 0; i < bucket.frames.length; i += RENDER_CHUNK_SIZE) {
          if (cancelImportRef.current) throw new CancelledImportError();
          if (renderChunkSeq > 0 && totalRenderChunks > 3) await pauseMs(200);
          renderChunkSeq++;
          const chunk = bucket.frames.slice(i, i + RENDER_CHUNK_SIZE);
          const { images, failedRenderIds } = await apiFetch<{
            images: Record<string, string>;
            failedRenderIds?: string[];
          }>(
            `/api/studies/${studyId}/prototype/import/figma-render-urls`,
            {
              method: 'POST',
              body: JSON.stringify({
                fileKey: figmaPlan.fileKey,
                accessToken,
                nodeIds: chunk.map((f) => f.figmaNodeId),
                format: bucket.format,
                scale: bucket.scale,
              }),
            },
          );
          for (const [nodeId, url] of Object.entries(images)) {
            imageUrlMap.set(nodeId, url);
          }
          for (const failedId of failedRenderIds ?? []) {
            const f = frameByNodeId.get(failedId);
            if (f) failedRenderPool.push(f);
          }
          renderedRequested += chunk.length;
          setImportProgress({
            pct: Math.round(20 + (renderedRequested / Math.max(1, allFramesToImport.length)) * 18),
            label: `Merender gambar ${renderedRequested}/${allFramesToImport.length}...`,
          });
        }
      }

      // Auto-retry failed renders at lower scale (0.75x -> 0.5x JPG fallback)
      if (failedRenderPool.length > 0) {
        const retryIds = failedRenderPool.map((f) => f.figmaNodeId);
        let recovered = 0;
        for (let i = 0; i < retryIds.length; i += RENDER_CHUNK_SIZE) {
          if (cancelImportRef.current) throw new CancelledImportError();
          const slice = retryIds.slice(i, i + RENDER_CHUNK_SIZE);
          const retryRes = await apiFetch<{ images: Record<string, string> }>(
            `/api/studies/${studyId}/prototype/import/figma-render-urls`,
            {
              method: 'POST',
              body: JSON.stringify({
                fileKey: figmaPlan.fileKey,
                accessToken,
                nodeIds: slice,
                format: 'jpg',
                scale: 0.75,
              }),
            },
          );
          for (const [nodeId, url] of Object.entries(retryRes.images)) {
            imageUrlMap.set(nodeId, url);
            recovered += 1;
          }
        }
        if (recovered > 0) {
          collectedDiagnostics = mergeFigmaDiagnostics(collectedDiagnostics, [
            {
              code: 'scale_retried',
              severity: 'info',
              count: recovered,
              message: `${recovered} frame besar otomatis dirender ulang pada skala lebih kecil agar tidak gagal.`,
            },
          ]);
        }
        const stillFailed = retryIds.filter((id) => !imageUrlMap.has(id));
        if (stillFailed.length > 0) {
          totalFailed += stillFailed.length;
          const missedNames = stillFailed.map((id) => frameNameByNodeId.get(id) ?? id);
          failedNames.push(...missedNames);
          collectedDiagnostics = mergeFigmaDiagnostics(collectedDiagnostics, [
            {
              code: 'render_null',
              severity: 'error',
              count: stillFailed.length,
              message:
                'Figma gagal merender sebagian frame (kemungkinan > 32 MP atau timeout di sisi Figma). Perkecil frame atau gunakan Plugin Figma.',
              frames: missedNames.slice(0, 25),
            },
          ]);
        }
      }

      const renderable = allFramesToImport
        .map((frame, idx) => ({
          frame,
          orderIndex: idx + 1,
          imageUrl: imageUrlMap.get(frame.figmaNodeId),
        }))
        .filter(
          (item): item is { frame: FigmaPlanFrame; orderIndex: number; imageUrl: string } =>
            Boolean(item.imageUrl),
        );

      if (renderable.length === 0) {
        throw new Error('Tidak ada gambar frame yang berhasil dirender oleh Figma.');
      }

      // Phase 3 (40–90%): init + save screen batches (with oversize scale retry before clearing PAT)
      if (cancelImportRef.current) throw new CancelledImportError();
      if (syncMode === 'replace') {
        setCanCancelImport(false);
      }
      setImportProgress({ pct: 41, label: 'Menyiapkan studi...' });

      await apiFetch(`/api/studies/${studyId}/prototype/import/figma-init`, {
        method: 'POST',
        body: JSON.stringify({
          replaceExisting: syncMode === 'replace',
          syncMode,
          figmaFileKey: figmaPlan.fileKey,
          figmaFileName: figmaPlan.fileName,
          flowStartFigmaNodeIds,
          initialVariables,
        }),
      });

      const sendBatchWithRetry = async (
        batch: typeof renderable,
      ): Promise<{
        importedCount: number;
        failedNodeIds: string[];
        oversizeNodeIds?: string[];
        failedFrameNames?: string[];
        diagnostics?: FigmaImportDiagnostic[];
      }> => {
        const payload = JSON.stringify({
          syncMode,
          frames: batch.map(({ frame, orderIndex, imageUrl }) => ({
            figmaNodeId: frame.figmaNodeId,
            name: frame.name,
            orderIndex,
            width: frame.width,
            height: frame.height,
            scrollDirection: frame.scrollDirection,
            screenKind: frame.screenKind ?? 'screen',
            screenMeta: frame.screenMeta ?? {},
            imageUrl,
          })),
        });
        try {
          return await apiFetch(`/api/studies/${studyId}/prototype/import/figma-batch`, {
            method: 'POST',
            body: payload,
          });
        } catch (err) {
          if (err instanceof ApiError && err.status >= 400 && err.status < 500) throw err;
          await pauseMs(1000);
          return apiFetch(`/api/studies/${studyId}/prototype/import/figma-batch`, {
            method: 'POST',
            body: payload,
          });
        }
      };

      const batchFailedNodeIds = new Set<string>();
      const oversizeRetryQueue: typeof renderable = [];
      for (let i = 0; i < renderable.length; i += BATCH_SAVE_SIZE) {
        if (syncMode === 'merge' && cancelImportRef.current) throw new CancelledImportError();
        const batch = renderable.slice(i, i + BATCH_SAVE_SIZE);
        const batchRes = await sendBatchWithRetry(batch);
        totalImported += batchRes.importedCount;
        const oversizeSet = new Set(batchRes.oversizeNodeIds ?? []);
        for (const id of batchRes.failedNodeIds) {
          if (oversizeSet.has(id)) {
            const match = batch.find((b) => b.frame.figmaNodeId === id);
            if (match) oversizeRetryQueue.push(match);
          } else {
            batchFailedNodeIds.add(id);
            totalFailed += 1;
          }
        }
        if (Array.isArray(batchRes.failedFrameNames) && oversizeSet.size === 0) {
          failedNames.push(...batchRes.failedFrameNames);
          collectedDiagnostics = mergeFigmaDiagnostics(collectedDiagnostics, batchRes.diagnostics);
        } else if (batchRes.failedNodeIds.length > oversizeSet.size) {
          collectedDiagnostics = mergeFigmaDiagnostics(collectedDiagnostics, batchRes.diagnostics);
        }

        const processed = Math.min(renderable.length, i + batch.length);
        setImportProgress({
          pct: Math.round(42 + (processed / renderable.length) * 44),
          label: `Menyimpan screen ${processed}/${renderable.length}...`,
        });
      }

      // Retry oversize (>4MB) frames at 0.5x JPG scale automatically
      if (oversizeRetryQueue.length > 0) {
        setImportProgress({
          pct: 87,
          label: `Mengompres ulang ${oversizeRetryQueue.length} frame besar...`,
        });
        const retryUrlRes = await apiFetch<{ images: Record<string, string> }>(
          `/api/studies/${studyId}/prototype/import/figma-render-urls`,
          {
            method: 'POST',
            body: JSON.stringify({
              fileKey: figmaPlan.fileKey,
              accessToken,
              nodeIds: oversizeRetryQueue.map((item) => item.frame.figmaNodeId),
              format: 'jpg',
              scale: 0.5,
            }),
          },
        );
        const retryBatch = oversizeRetryQueue
          .map((item) => ({
            ...item,
            imageUrl: retryUrlRes.images[item.frame.figmaNodeId] ?? '',
          }))
          .filter((item) => Boolean(item.imageUrl));
        let recoveredOversize = 0;
        for (let i = 0; i < retryBatch.length; i += BATCH_SAVE_SIZE) {
          const res = await sendBatchWithRetry(retryBatch.slice(i, i + BATCH_SAVE_SIZE));
          recoveredOversize += res.importedCount;
          totalImported += res.importedCount;
          for (const id of res.failedNodeIds) {
            batchFailedNodeIds.add(id);
            totalFailed += 1;
          }
          if (Array.isArray(res.failedFrameNames)) failedNames.push(...res.failedFrameNames);
          collectedDiagnostics = mergeFigmaDiagnostics(collectedDiagnostics, res.diagnostics);
        }
        if (recoveredOversize > 0) {
          collectedDiagnostics = mergeFigmaDiagnostics(collectedDiagnostics, [
            {
              code: 'scale_retried',
              severity: 'info',
              count: recoveredOversize,
              message: `${recoveredOversize} frame berukuran > 4 MB berhasil diimpor ulang pada skala 0.5x.`,
            },
          ]);
        }
      }

      // Clear PAT now that all Figma render calls are complete
      setAccessToken('');

      // Phase 4 (90–100%): finalize hotspots grouped by screen (UUID-safe merge & atomic chunks)
      const importedNodeIds = renderable
        .map((item) => item.frame.figmaNodeId)
        .filter((id) => !batchFailedNodeIds.has(id));
      const importedNodeSet = new Set(importedNodeIds);
      const filteredHotspots = allHotspots.filter((h) =>
        importedNodeSet.has(h.screenFigmaNodeId),
      );
      const chunks = buildScreenGroupedChunks(
        importedNodeIds,
        filteredHotspots,
        FINALIZE_HOTSPOT_CHUNK,
      );

      let savedHotspotCount = 0;
      let finalScreenCount = totalImported;
      let relinkedCount = 0;
      let finalDiagnostics = collectedDiagnostics;

      if (chunks.length === 0) {
        if (cancelImportRef.current) throw new CancelledImportError();
        setImportProgress({ pct: 95, label: 'Menyelesaikan impor...' });
        const finalRes = await apiFetch<{
          screenCount: number;
          hotspotCount: number;
          relinkedCount?: number;
          diagnostics?: FigmaImportDiagnostic[];
        }>(`/api/studies/${studyId}/prototype/import/figma-finalize`, {
          method: 'POST',
          body: JSON.stringify({
            figmaFileKey: figmaPlan.fileKey,
            figmaFileName: figmaPlan.fileName,
            syncMode,
            replaceHotspotScreenNodeIds: syncMode === 'merge' ? importedNodeIds : undefined,
            hotspots: [],
            finish: true,
            flowStartFigmaNodeIds,
            initialVariables,
            diagnostics: collectedDiagnostics,
          }),
        });
        finalScreenCount = finalRes.screenCount;
        relinkedCount = Number(finalRes.relinkedCount ?? 0);
        if (Array.isArray(finalRes.diagnostics)) finalDiagnostics = finalRes.diagnostics;
      } else {
        let done = 0;
        for (let i = 0; i < chunks.length; i++) {
          if (cancelImportRef.current) throw new CancelledImportError();
          const ch = chunks[i];
          const isLast = i === chunks.length - 1;
          done += ch.hotspots.length;
          setImportProgress({
            pct: Math.round(90 + (Math.min(filteredHotspots.length, done) / Math.max(1, filteredHotspots.length)) * 10),
            label: `Menyimpan hotspot ${Math.min(filteredHotspots.length, done)}/${filteredHotspots.length}...`,
          });
          const finalRes = await apiFetch<{
            screenCount: number;
            hotspotCount: number;
            relinkedCount?: number;
            diagnostics?: FigmaImportDiagnostic[];
          }>(`/api/studies/${studyId}/prototype/import/figma-finalize`, {
            method: 'POST',
            body: JSON.stringify({
              figmaFileKey: figmaPlan.fileKey,
              figmaFileName: figmaPlan.fileName,
              syncMode,
              replaceHotspotScreenNodeIds:
                syncMode === 'merge' && ch.screenIds.length > 0 ? ch.screenIds : undefined,
              hotspots: ch.hotspots,
              finish: isLast,
              flowStartFigmaNodeIds: isLast ? flowStartFigmaNodeIds : undefined,
              initialVariables: isLast ? initialVariables : undefined,
              diagnostics: isLast ? collectedDiagnostics : undefined,
            }),
          });
          finalScreenCount = finalRes.screenCount;
          savedHotspotCount += finalRes.hotspotCount;
          if (isLast) {
            relinkedCount = Number(finalRes.relinkedCount ?? 0);
            if (Array.isArray(finalRes.diagnostics)) finalDiagnostics = finalRes.diagnostics;
          }
        }
      }

      setImportDiagnostics(finalDiagnostics);
      setImportProgress({ pct: 100, label: 'Selesai' });
      setFigmaPlan(null);
      setPageFramesMap({});
      const failedSummary =
        failedNames.length > 0
          ? ` (${totalFailed} gagal: ${failedNames.slice(0, 3).join(', ')})`
          : totalFailed > 0
            ? ` (${totalFailed} gagal)`
            : '';
      const relinkSuffix = relinkedCount > 0 ? ` · ${relinkedCount} tersambung ulang` : '';
      toast(
        `Berhasil impor ${finalScreenCount} screen & ${savedHotspotCount} hotspot${relinkSuffix}${failedSummary}`,
      );
      onImported();
    } catch (err) {
      if (err instanceof CancelledImportError) {
        toast('Impor dibatalkan', 'info');
        if (totalImported > 0) onImported();
      } else if (err instanceof ApiError) {
        setRestError({ code: err.code, message: err.message });
      } else {
        setRestError({
          code: 'INTERNAL_ERROR',
          message: err instanceof Error ? err.message : 'Gagal mengimpor dari Figma.',
        });
      }
    } finally {
      setImportingPlan(false);
      setCanCancelImport(true);
      setImportProgress(null);
    }
  };

  const handleManualFiles = async (files: FileList) => {
    setUploadingFiles(true);
    let successCount = 0;
    const failedFiles: string[] = [];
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

        try {
          const res = await fetch(`/api/studies/${studyId}/prototype/screens`, {
            method: 'POST',
            credentials: 'include',
            body: form,
          });
          if (res.ok) {
            successCount++;
          } else {
            const errBody = await res.json().catch(() => null);
            const msg =
              typeof errBody?.message === 'string'
                ? errBody.message
                : `HTTP ${res.status}`;
            failedFiles.push(`${file.name} (${msg})`);
          }
        } catch {
          failedFiles.push(`${file.name} (gagal jaringan)`);
        }
      }
      if (successCount > 0) {
        toast(`${successCount} screen diunggah`);
        onImported();
      }
      if (failedFiles.length > 0) {
        toast(`Gagal unggah: ${failedFiles.slice(0, 2).join(', ')}`, 'error');
      }
    } finally {
      setUploadingFiles(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const filteredFrames = activeFrames.filter((f) =>
    frameSearch.trim()
      ? f.name.toLowerCase().includes(frameSearch.trim().toLowerCase())
      : true,
  );

  return (
    <div className="bg-ios-surface border border-ios-sep rounded-2xl p-4 sm:p-5 space-y-4 shadow-[var(--ios-shadow-card)]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-medium text-ios-ink">Impor Screen Prototype</h3>
        <TabList
          variant="segmented"
          idPrefix="proto-import"
          ariaLabel="Sumber impor prototype"
          value={tab}
          onChange={setTab}
          items={[
            {
              id: 'plugin',
              label: (
                <span className="inline-flex items-center gap-1">
                  <Puzzle className="w-3 h-3" aria-hidden="true" />
                  Plugin Figma
                </span>
              ),
            },
            {
              id: 'rest',
              label: (
                <span className="inline-flex items-center gap-1">
                  <Link2 className="w-3 h-3" aria-hidden="true" />
                  Link Figma
                </span>
              ),
            },
            {
              id: 'manual',
              label: (
                <span className="inline-flex items-center gap-1">
                  <Upload className="w-3 h-3" aria-hidden="true" />
                  Upload Gambar
                </span>
              ),
            },
          ]}
        />
      </div>

      {tab === 'plugin' && (
        <div
          id="proto-import-panel-plugin"
          role="tabpanel"
          aria-labelledby="proto-import-tab-plugin"
          className="space-y-3 text-xs"
        >
          <div className="bg-ios-fill-secondary border border-ios-sep rounded-xl p-3 flex flex-wrap items-center justify-between gap-2">
            <span className="text-ios-secondary">
              Gratis & tanpa batas di akun Figma Starter (hotspot + scroll otomatis terbaca).
            </span>
            <button
              type="button"
              onClick={handleMintToken}
              disabled={minting}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-ios-primary text-ios-primary-fg font-medium hover:bg-ios-primary-hover disabled:opacity-50 cursor-pointer shrink-0 utest-pressable"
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
                <label className="block text-[11px] font-medium text-ios-secondary mb-1">
                  URL Server UTest
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    readOnly
                    value={serverUrl}
                    className="flex-1 min-w-0 px-2.5 py-1.5 font-mono text-xs bg-ios-fill-secondary border border-ios-sep text-ios-ink rounded-xl"
                  />
                  <button
                    type="button"
                    onClick={() => copyText('url', serverUrl, 'URL Server disalin')}
                    className="px-2.5 py-1.5 border border-ios-sep rounded-xl bg-ios-surface hover:bg-ios-fill cursor-pointer utest-pressable"
                    aria-label="Salin URL Server"
                  >
                    {copiedField === 'url' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5 text-ios-secondary" />
                    )}
                  </button>
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-ios-secondary mb-1">
                  Token Sync (15 menit)
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    readOnly
                    value={syncToken}
                    className="flex-1 min-w-0 px-2.5 py-1.5 font-mono text-xs bg-ios-fill-secondary border border-ios-sep text-ios-ink rounded-xl"
                  />
                  <button
                    type="button"
                    onClick={() => copyText('token', syncToken, 'Token Sync disalin')}
                    className="px-2.5 py-1.5 border border-ios-sep rounded-xl bg-ios-surface hover:bg-ios-fill cursor-pointer utest-pressable"
                    aria-label="Salin Token Sync"
                  >
                    {copiedField === 'token' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5 text-ios-secondary" />
                    )}
                  </button>
                </div>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-ios-sep">
            <div className="flex flex-wrap items-center gap-2">
              <a
                href="/downloads/utest-figma-plugin.zip"
                download="utest-figma-plugin.zip"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-ios-primary text-ios-primary-fg hover:bg-ios-primary-hover font-medium utest-pressable"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                Unduh Plugin Figma (.zip)
              </a>
              <span className="text-[11px] text-ios-secondary">
                Ekstrak lalu impor <code className="font-mono">manifest.json</code> di Figma Desktop
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Mode impor bundle"
                disabled={importingBundle}
                value={syncMode}
                onChange={(e) => setSyncMode(e.target.value === 'replace' ? 'replace' : 'merge')}
                className="px-2 py-1.5 text-[11px] border border-ios-sep rounded-xl bg-ios-surface text-ios-ink"
              >
                <option value="merge">Perbarui (aman untuk Task)</option>
                <option value="replace">Ganti semua screen</option>
              </select>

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
                title="Unggah file .utest-proto.json hasil ekspor dari Plugin Figma"
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-ios-sep bg-ios-surface text-ios-ink hover:bg-ios-fill font-medium cursor-pointer disabled:opacity-50 utest-pressable"
              >
                {importingBundle ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    {bundleProgress || 'Mengunggah...'}
                  </>
                ) : (
                  <>
                    <FileJson className="w-3.5 h-3.5" />
                    Unggah File JSON
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {tab === 'rest' && (
        <div
          id="proto-import-panel-rest"
          role="tabpanel"
          aria-labelledby="proto-import-tab-rest"
          className="space-y-3 text-xs"
        >
          {restError && (
            <div
              role="alert"
              className="px-3 py-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-amber-900 dark:text-amber-200 space-y-2"
            >
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <span>{restError.message}</span>
              </div>
              {restError.code === 'FIGMA_RATE_LIMIT' && (
                <button
                  type="button"
                  onClick={() => setTab('plugin')}
                  className="px-2.5 py-1 rounded-lg bg-ios-primary text-ios-primary-fg font-medium cursor-pointer utest-pressable"
                >
                  Pindah ke Plugin Figma
                </button>
              )}
            </div>
          )}

          {!figmaPlan ? (
            <form onSubmit={handleLoadPlan} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="figma-rest-url"
                    className="block font-medium text-ios-secondary mb-1"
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
                    className="w-full px-3 py-2 text-xs font-mono bg-ios-surface border border-ios-sep text-ios-ink rounded-xl"
                  />
                </div>
                <div>
                  <label
                    htmlFor="figma-rest-token"
                    className="block font-medium text-ios-secondary mb-1"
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
                    className="w-full px-3 py-2 text-xs font-mono bg-ios-surface border border-ios-sep text-ios-ink rounded-xl"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-ios-secondary">
                  Cocok untuk akun Figma Pro / Education / Organization.
                </span>
                <button
                  type="submit"
                  disabled={loadingPlan}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-ios-primary text-ios-primary-fg font-medium hover:bg-ios-primary-hover disabled:opacity-50 cursor-pointer utest-pressable"
                >
                  {loadingPlan && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {loadingPlan ? 'Memuat...' : 'Muat Daftar Frame'}
                </button>
              </div>
            </form>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 bg-ios-fill-secondary border border-ios-sep rounded-xl px-3 py-2">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <span className="font-semibold text-ios-ink truncate">
                    {figmaPlan.fileName || 'File Figma'}
                  </span>
                  {figmaPlan.pages.length > 1 && (
                    <select
                      aria-label="Pilih halaman Figma"
                      disabled={importingPlan || loadingPageFrames}
                      value={selectedPageId}
                      onChange={(e) => void handleSelectPage(e.target.value)}
                      className="px-2 py-1 text-xs border border-ios-sep rounded-lg bg-ios-surface text-ios-ink disabled:opacity-50"
                    >
                      {figmaPlan.pages.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  )}
                  {loadingPageFrames && (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-ios-secondary" />
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={importingPlan || loadingPageFrames || activeFrames.length === 0}
                    onClick={() =>
                      setSelectedNodeIds(new Set(activeFrames.map((f) => f.figmaNodeId)))
                    }
                    className="text-ios-secondary hover:text-ios-ink underline cursor-pointer disabled:opacity-50"
                  >
                    Pilih semua
                  </button>
                  <button
                    type="button"
                    disabled={importingPlan || loadingPageFrames || activeFrames.length === 0}
                    onClick={() => setSelectedNodeIds(new Set())}
                    className="text-ios-secondary hover:text-ios-ink underline cursor-pointer disabled:opacity-50"
                  >
                    Kosongkan
                  </button>
                </div>
              </div>

              {activeFrames.length > 10 && (
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-ios-secondary absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    disabled={importingPlan || loadingPageFrames}
                    value={frameSearch}
                    onChange={(e) => setFrameSearch(e.target.value)}
                    placeholder="Cari frame..."
                    className="w-full pl-8 pr-3 py-1.5 text-xs bg-ios-surface border border-ios-sep text-ios-ink rounded-xl"
                  />
                </div>
              )}

              <div className="max-h-56 overflow-y-auto divide-y divide-ios-sep border border-ios-sep rounded-xl bg-ios-surface">
                {loadingPageFrames ? (
                  <div className="p-4 flex items-center justify-center gap-2 text-ios-secondary">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Memuat frame halaman...</span>
                  </div>
                ) : filteredFrames.length === 0 ? (
                  <div className="p-4 text-center text-ios-secondary">
                    {activeFrames.length === 0
                      ? 'Halaman ini tidak memiliki frame screen.'
                      : 'Frame tidak ditemukan.'}
                  </div>
                ) : (
                  filteredFrames.map((f) => {
                    const checked = selectedNodeIds.has(f.figmaNodeId);
                    return (
                      <label
                        key={f.figmaNodeId}
                        className="flex items-center gap-2.5 px-3 py-2 hover:bg-ios-fill-secondary cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          disabled={importingPlan}
                          checked={checked}
                          onChange={(e) => {
                            setSelectedNodeIds((prev) => {
                              const next = new Set(prev);
                              if (e.target.checked) next.add(f.figmaNodeId);
                              else next.delete(f.figmaNodeId);
                              return next;
                            });
                          }}
                          className="accent-zinc-900 dark:accent-zinc-100"
                        />
                        <span className="flex-1 min-w-0 truncate font-medium text-ios-ink">
                          {f.name}
                        </span>
                        {f.scrollDirection !== 'none' && (
                          <span className="px-1.5 py-0.5 text-[11px] rounded-md bg-ios-fill text-ios-secondary border border-ios-sep shrink-0">
                            {f.scrollDirection === 'horizontal'
                              ? 'Scroll X'
                              : f.scrollDirection === 'both'
                                ? 'Scroll XY'
                                : 'Scroll'}
                          </span>
                        )}
                        <span className="text-[11px] text-ios-secondary tabular-nums shrink-0">
                          {f.width}×{f.height}
                        </span>
                      </label>
                    );
                  })
                )}
              </div>

              {selectedFrames.length > 100 && !importingPlan && (
                <div className="text-[11px] text-ios-secondary tabular-nums">
                  {selectedFrames.length} screen dipilih, impor bertahap membutuhkan ~1–2 menit.
                </div>
              )}

              {importingPlan && importProgress && (
                <div className="space-y-1.5 bg-ios-fill-secondary border border-ios-sep rounded-xl p-2.5">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-medium text-ios-ink tabular-nums">
                      {importProgress.label}
                    </span>
                    {canCancelImport && (
                      <button
                        type="button"
                        onClick={() => {
                          cancelImportRef.current = true;
                        }}
                        className="text-ios-secondary hover:text-ios-ink underline cursor-pointer"
                      >
                        Batalkan
                      </button>
                    )}
                  </div>
                  <div className="h-1.5 w-full bg-ios-fill rounded-full overflow-hidden">
                    <div
                      className="h-full bg-ios-primary transition-[width] duration-200"
                      style={{ width: `${importProgress.pct}%` }}
                    />
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] text-ios-secondary tabular-nums">
                    {selectedFrames.length}/{activeFrames.length} screen dipilih
                  </span>
                  <select
                    aria-label="Mode sinkronisasi Figma"
                    disabled={importingPlan}
                    value={syncMode}
                    onChange={(e) => setSyncMode(e.target.value === 'replace' ? 'replace' : 'merge')}
                    className="px-2 py-1 text-[11px] border border-ios-sep rounded-lg bg-ios-surface text-ios-ink"
                  >
                    <option value="merge">Perbarui (aman untuk Task)</option>
                    <option value="replace">Ganti semua screen</option>
                  </select>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={importingPlan || loadingPageFrames}
                    onClick={() => {
                      setFigmaPlan(null);
                      setPageFramesMap({});
                      setRestError(null);
                    }}
                    className="px-3 py-1.5 rounded-xl border border-ios-sep bg-ios-surface text-ios-ink hover:bg-ios-fill font-medium cursor-pointer disabled:opacity-50 utest-pressable"
                  >
                    Ganti Link
                  </button>
                  <button
                    type="button"
                    disabled={
                      importingPlan || loadingPageFrames || selectedFrames.length === 0
                    }
                    onClick={() => void handleImportSelected()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-ios-primary text-ios-primary-fg font-medium hover:bg-ios-primary-hover disabled:opacity-50 cursor-pointer utest-pressable"
                  >
                    {importingPlan && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    {importingPlan
                      ? 'Mengimpor...'
                      : `Impor ${selectedFrames.length} Screen`}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {tab === 'manual' && (
        <div
          id="proto-import-panel-manual"
          role="tabpanel"
          aria-labelledby="proto-import-tab-manual"
          className="space-y-2.5 text-xs"
        >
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
            className="w-full border border-dashed border-ios-sep-strong rounded-2xl py-6 px-4 text-center hover:bg-ios-fill-secondary transition-colors cursor-pointer disabled:opacity-50 flex flex-col items-center gap-2 utest-pressable"
          >
            {uploadingFiles ? (
              <Loader2 className="w-5 h-5 animate-spin text-ios-secondary" />
            ) : (
              <Upload className="w-5 h-5 text-ios-secondary" />
            )}
            <span className="font-medium text-ios-ink">
              {uploadingFiles ? 'Mengunggah screen...' : 'Pilih PNG / JPG / WebP (bisa banyak)'}
            </span>
            <span className="text-[11px] text-ios-secondary">Maksimal 3 MB per gambar</span>
          </button>
        </div>
      )}

      {syncMode === 'replace' && existingTaskCount > 0 && tab !== 'manual' && (
        <div
          role="status"
          className="px-3 py-2 rounded-xl bg-amber-50/80 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-[11px] text-amber-900 dark:text-amber-200 flex items-start gap-2"
        >
          <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          <span>
            Mode <strong>Ganti semua screen</strong> akan menghapus screen lama dan memutus referensi pada {existingTaskCount} Task. Gunakan <strong>Perbarui</strong> agar Task tetap aman.
          </span>
        </div>
      )}

      {figmaPlan && tab === 'rest' && figmaPlan.pages.length > 1 && (
        <p className="text-[11px] text-ios-secondary">
          Impor REST memproses 1 halaman per aksi. Untuk alur lintas halaman, impor halaman lain memakai mode <strong>Perbarui</strong> agar hotspot otomatis tersambung ulang.
        </p>
      )}

      {(() => {
        const activeDiag = importDiagnostics ?? lastDiagnostics;
        const redacted = activeDiag.find((d) => d.code === 'rest_api_string_vars_redacted');
        if (!redacted) return null;
        return (
          <div
            role="status"
            className="p-3 rounded-xl bg-amber-50/90 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-[11.5px] text-amber-950 dark:text-amber-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
          >
            <div className="flex items-start gap-2 min-w-0">
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <p className="font-semibold">
                  Prototype ini memakai Variabel Teks ({redacted.count.toLocaleString('id-ID')} aksi)
                </p>
                <p className="text-[11px] text-amber-900/90 dark:text-amber-200/90">
                  Figma REST API (Link + PAT) mengosongkan nilai teks variabel menjadi <code className="font-mono">null</code> dan tidak merender layer tersembunyi. Impor via <strong>Plugin Figma UTest</strong> agar 100% variabel &amp; kondisi berjalan.
                </p>
              </div>
            </div>
            {tab !== 'plugin' && (
              <button
                type="button"
                onClick={() => setTab('plugin')}
                className="shrink-0 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 text-white hover:bg-zinc-800 text-[11px] font-medium cursor-pointer utest-pressable"
              >
                <Puzzle className="w-3.5 h-3.5" />
                Gunakan Plugin Figma
              </button>
            )}
          </div>
        );
      })()}

      <FigmaDiagnosticsBox
        diagnostics={importDiagnostics ?? lastDiagnostics}
        onClear={() => void handleClearDiagnostics()}
        clearing={clearingDiagnostics}
      />
    </div>
  );
}
