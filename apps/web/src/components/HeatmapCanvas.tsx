import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Columns2,
  Download,
  Monitor,
  MousePointerClick,
  Smartphone,
  Tablet,
  Upload,
} from 'lucide-react';
import type { ViewportBucket } from '@utest/shared';
import { apiFetch } from '../api/client.js';
import { MazeBlockIcon, MazeStatTile } from './maze/index.js';
import { useToast } from './ToastProvider.js';
import {
  HeatmapCompareGrid,
  type HeatmapComparePreset,
} from './analytics/HeatmapCompareGrid.js';

interface HeatmapClick {
  id: number;
  sessionId: string;
  xPct: number;
  yPct: number;
  isWrongClick: boolean;
  isRageClick: boolean;
  isDeadClick: boolean;
  timestampMs: number;
}

interface PrototypeHotspotSummary {
  id: string;
  label: string;
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
  actionType: string;
  targetScreenId: string | null;
}

interface HeatmapResponse {
  pageUrls: string[];
  activeUrl: string;
  viewportBucket: ViewportBucket;
  clicks: HeatmapClick[];
  snapshot: { id: string; docW: number; docH: number } | null;
  screenNames?: Record<string, string>;
  prototypeScreenImageUrl?: string | null;
  prototypeScreenDims?: { w: number; h: number } | null;
  prototypeHotspots?: PrototypeHotspotSummary[];
}

const VIEWPORT_OPTIONS: { value: ViewportBucket; label: string; icon: typeof Monitor }[] = [
  { value: 'desktop', label: 'Desktop', icon: Monitor },
  { value: 'tablet', label: 'Tablet', icon: Tablet },
  { value: 'mobile', label: 'Mobile', icon: Smartphone },
];

type VisualMode = 'all' | 'first' | 'density';

export function HeatmapCanvas({
  studyId,
  missions,
  retestLink,
}: {
  studyId: string;
  missions: { id: string; orderIndex: number; title: string }[];
  retestLink?: {
    sourceStudyId: string;
    sourceMissionId: string;
    targetMissionId: string;
  } | null;
}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const [pageUrl, setPageUrl] = useState('');
  const [viewport, setViewport] = useState<ViewportBucket>('desktop');
  const [missionId, setMissionId] = useState('');
  const [onlyProblemClicks, setOnlyProblemClicks] = useState(false);
  const [visualMode, setVisualMode] = useState<VisualMode>('all');
  const [compareMode, setCompareMode] = useState<'off' | HeatmapComparePreset>('off');
  const [radius, setRadius] = useState(26);
  const [opacityPct, setOpacityPct] = useState(80);
  const [showHotspots, setShowHotspots] = useState(true);
  const [dragActive, setDragActive] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ['heatmap', studyId, pageUrl, viewport, missionId],
    queryFn: () => {
      const params = new URLSearchParams({ viewportBucket: viewport });
      if (pageUrl) params.set('pageUrl', pageUrl);
      if (missionId) params.set('missionId', missionId);
      return apiFetch<HeatmapResponse>(`/api/studies/${studyId}/heatmap?${params.toString()}`);
    },
  });

  const baseClicks = useMemo(() => {
    if (!data) return [];
    return onlyProblemClicks
      ? data.clicks.filter((c) => c.isWrongClick || c.isRageClick || c.isDeadClick)
      : data.clicks;
  }, [data, onlyProblemClicks]);

  const visibleClicks = useMemo(() => {
    if (visualMode !== 'first') return baseClicks;
    const earliestBySession = new Map<string, HeatmapClick>();
    for (const cl of baseClicks) {
      const existing = earliestBySession.get(cl.sessionId);
      if (!existing || cl.timestampMs < existing.timestampMs) {
        earliestBySession.set(cl.sessionId, cl);
      }
    }
    return Array.from(earliestBySession.values());
  }, [baseClicks, visualMode]);

  const hotspotBreakdown = useMemo(() => {
    const hotspots = data?.prototypeHotspots ?? [];
    if (hotspots.length === 0) return null;

    const counts = new Map<string, number>();
    for (const hs of hotspots) counts.set(hs.id, 0);
    let missCount = 0;

    for (const cl of visibleClicks) {
      const matched = hotspots.find(
        (hs) =>
          cl.xPct >= hs.xPct &&
          cl.xPct <= hs.xPct + hs.wPct &&
          cl.yPct >= hs.yPct &&
          cl.yPct <= hs.yPct + hs.hPct,
      );
      if (matched) {
        counts.set(matched.id, (counts.get(matched.id) ?? 0) + 1);
      } else {
        missCount += 1;
      }
    }

    const total = visibleClicks.length;
    const items = hotspots
      .map((hs) => {
        const count = counts.get(hs.id) ?? 0;
        return {
          id: hs.id,
          label: hs.label || 'Hotspot',
          count,
          pct: total > 0 ? Math.round((count / total) * 100) : 0,
        };
      })
      .sort((a, b) => b.count - a.count);

    return {
      total,
      missCount,
      missPct: total > 0 ? Math.round((missCount / total) * 100) : 0,
      items,
    };
  }, [data?.prototypeHotspots, visibleClicks]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !data) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = data.prototypeScreenDims?.w
      ? Math.min(960, Math.max(360, data.prototypeScreenDims.w))
      : 960;
    const h =
      data.prototypeScreenDims?.w && data.prototypeScreenDims?.h
        ? Math.round((w * data.prototypeScreenDims.h) / data.prototypeScreenDims.w)
        : 540;
    canvas.width = w;
    canvas.height = h;

    const alphaScale = opacityPct / 100;

    const drawOverlay = () => {
      if (showHotspots && data.prototypeHotspots && data.prototypeHotspots.length > 0) {
        ctx.save();
        for (const hs of data.prototypeHotspots) {
          const rx = (hs.xPct / 100) * w;
          const ry = (hs.yPct / 100) * h;
          const rw = (hs.wPct / 100) * w;
          const rh = (hs.hPct / 100) * h;
          ctx.strokeStyle = 'rgba(24, 24, 27, 0.55)';
          ctx.lineWidth = 1.5;
          ctx.setLineDash([4, 3]);
          ctx.strokeRect(rx, ry, rw, rh);
          ctx.setLineDash([]);
          ctx.fillStyle = 'rgba(24, 24, 27, 0.06)';
          ctx.fillRect(rx, ry, rw, rh);

          if (hotspotBreakdown) {
            const stat = hotspotBreakdown.items.find((i) => i.id === hs.id);
            if (stat && stat.count > 0) {
              const badge = `${stat.pct}%`;
              ctx.font = '600 11px Inter, system-ui, sans-serif';
              const tw = ctx.measureText(badge).width + 10;
              ctx.fillStyle = '#18181B';
              ctx.fillRect(rx, Math.max(0, ry - 18), tw, 17);
              ctx.fillStyle = '#FFFFFF';
              ctx.fillText(badge, rx + 5, Math.max(12, ry - 5));
            }
          }
        }
        ctx.restore();
      }

      if (visualMode === 'density') {
        const off = document.createElement('canvas');
        off.width = w;
        off.height = h;
        const octx = off.getContext('2d');
        if (octx) {
          for (const cl of visibleClicks) {
            const x = (cl.xPct / 100) * w;
            const y = (cl.yPct / 100) * h;
            const r = radius * 1.35;
            const grad = octx.createRadialGradient(x, y, 1, x, y, r);
            grad.addColorStop(0, `rgba(0, 0, 0, ${0.42 * alphaScale})`);
            grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
            octx.fillStyle = grad;
            octx.beginPath();
            octx.arc(x, y, r, 0, Math.PI * 2);
            octx.fill();
          }
          const imgData = octx.getImageData(0, 0, w, h);
          const px = imgData.data;
          for (let i = 0; i < px.length; i += 4) {
            const a = px[i + 3];
            if (a === 0) continue;
            const t = Math.min(1, a / 255);
            if (t < 0.35) {
              px[i] = 245;
              px[i + 1] = 158;
              px[i + 2] = 11;
            } else if (t < 0.7) {
              px[i] = 234;
              px[i + 1] = 88;
              px[i + 2] = 12;
            } else {
              px[i] = 225;
              px[i + 1] = 29;
              px[i + 2] = 72;
            }
            px[i + 3] = Math.round(Math.min(220, a * 1.15));
          }
          octx.putImageData(imgData, 0, 0);
          ctx.drawImage(off, 0, 0);
          return;
        }
      }

      for (const cl of visibleClicks) {
        const x = (cl.xPct / 100) * w;
        const y = (cl.yPct / 100) * h;
        const isIssue = cl.isWrongClick || cl.isRageClick || cl.isDeadClick;

        const grad = ctx.createRadialGradient(x, y, 2, x, y, radius);
        if (isIssue) {
          grad.addColorStop(0, `rgba(225, 29, 72, ${0.8 * alphaScale})`);
          grad.addColorStop(1, 'rgba(225, 29, 72, 0)');
        } else if (visualMode === 'first') {
          grad.addColorStop(0, `rgba(5, 150, 105, ${0.72 * alphaScale})`);
          grad.addColorStop(1, 'rgba(5, 150, 105, 0)');
        } else {
          grad.addColorStop(0, `rgba(24, 24, 27, ${0.58 * alphaScale})`);
          grad.addColorStop(1, 'rgba(24, 24, 27, 0)');
        }
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = isIssue
          ? '#BE123C'
          : visualMode === 'first'
            ? '#047857'
            : '#18181B';
        ctx.beginPath();
        ctx.arc(x, y, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    ctx.fillStyle = '#FAFAFA';
    ctx.fillRect(0, 0, w, h);

    const bgUrl = data.snapshot
      ? `/api/studies/${studyId}/snapshots/${data.snapshot.id}/asset`
      : data.prototypeScreenImageUrl || null;

    if (bgUrl) {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        ctx.drawImage(img, 0, 0, w, h);
        drawOverlay();
      };
      img.onerror = () => {
        drawOverlay();
      };
      img.src = bgUrl;
    } else {
      ctx.strokeStyle = '#E4E4E7';
      ctx.lineWidth = 1;
      for (let gx = 0; gx < w; gx += 60) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, h);
        ctx.stroke();
      }
      for (let gy = 0; gy < h; gy += 60) {
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(w, gy);
        ctx.stroke();
      }
      drawOverlay();
    }
  }, [
    data,
    visibleClicks,
    studyId,
    visualMode,
    radius,
    opacityPct,
    showHotspots,
    hotspotBreakdown,
  ]);

  const handleUpload = async (file: File) => {
    const form = new FormData();
    form.append('file', file);
    form.append('pageUrl', data?.activeUrl || pageUrl || '/');
    form.append('viewportBucket', viewport);

    const res = await fetch(`/api/studies/${studyId}/snapshots`, {
      method: 'POST',
      credentials: 'include',
      body: form,
    });
    if (res.ok) {
      toast('Latar gambar heatmap diunggah');
      queryClient.invalidateQueries({ queryKey: ['heatmap', studyId] });
    } else {
      toast('Gagal mengunggah gambar', 'error');
    }
  };

  const handleDownloadPng = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      const url = canvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = url;
      a.download = `utest-heatmap-${viewport}-${visualMode}.png`;
      a.click();
      toast('Gambar heatmap diunduh');
    } catch {
      toast('Gagal mengekspor gambar heatmap', 'error');
    }
  };

  const hasHotspotSidebar = Boolean(hotspotBreakdown && hotspotBreakdown.items.length > 0);
  const problemClicksCount = useMemo(
    () =>
      (data?.clicks ?? []).filter((c) => c.isWrongClick || c.isRageClick || c.isDeadClick).length,
    [data?.clicks],
  );

  return (
    <div className="space-y-4">
      {/* Maze Block Header */}
      <div className="bg-mz-surface border border-mz-border rounded-xl p-5 flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3.5 min-w-0">
          <MazeBlockIcon kind="heatmap" size="lg" />
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-mz-ink tracking-tight leading-snug">
              Heatmap Klik
            </h2>
            <p className="text-xs text-mz-muted mt-0.5 truncate">
              {data?.activeUrl
                ? data.screenNames?.[data.activeUrl] || data.activeUrl
                : 'Distribusi klik responden per halaman dan ukuran layar.'}
            </p>
          </div>
        </div>
        <div className="flex items-start gap-2 shrink-0">
          <MazeStatTile value={visibleClicks.length} label="Klik Tampil" />
          <MazeStatTile
            value={problemClicksCount}
            label="Klik Bermasalah"
            tone={problemClicksCount > 0 ? 'rose' : 'default'}
          />
        </div>
      </div>

      <div className="bg-mz-surface border border-mz-border rounded-xl p-4 space-y-4">
      <div className="flex flex-wrap items-center gap-2.5">
        <select
          value={data?.activeUrl || pageUrl}
          onChange={(e) => setPageUrl(e.target.value)}
          aria-label="Filter URL halaman"
          className="utest-select px-3 py-1.5 text-xs font-mono border border-mz-border rounded-xl bg-mz-surface text-mz-ink max-w-[210px]"
        >
          {(data?.pageUrls.length ? data.pageUrls : ['/']).map((u) => (
            <option key={u} value={u}>
              {data?.screenNames?.[u] ? data.screenNames[u] : u}
            </option>
          ))}
        </select>

        <div
          role="group"
          aria-label="Pilih ukuran layar"
          className="inline-flex rounded-xl bg-mz-tile border border-mz-border/70 p-0.5"
        >
          {VIEWPORT_OPTIONS.map((opt) => {
            const Icon = opt.icon;
            const active = viewport === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                aria-pressed={active}
                onClick={() => setViewport(opt.value)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-[9px] transition-[background-color,color] duration-150 cursor-pointer ${
                  active
                    ? 'bg-mz-surface text-mz-ink shadow-xs'
                    : 'text-mz-muted hover:text-mz-ink'
                }`}
              >
                <Icon className="w-3 h-3" aria-hidden="true" />
                <span>{opt.label}</span>
              </button>
            );
          })}
        </div>

        <select
          value={missionId}
          onChange={(e) => setMissionId(e.target.value)}
          aria-label="Filter task"
          className="utest-select px-3 py-1.5 text-xs border border-mz-border rounded-xl bg-mz-surface text-mz-ink max-w-[180px]"
        >
          <option value="">Semua Task</option>
          {missions.map((m) => (
            <option key={m.id} value={m.id}>
              Task {m.orderIndex}: {m.title}
            </option>
          ))}
        </select>

        <div
          role="group"
          aria-label="Mode visualisasi klik"
          className="inline-flex rounded-xl bg-mz-tile border border-mz-border/70 p-0.5"
        >
          {(
            [
              { id: 'all', label: 'Semua' },
              { id: 'first', label: 'First Click' },
              { id: 'density', label: 'Density' },
            ] as const
          ).map((m) => (
            <button
              key={m.id}
              type="button"
              aria-pressed={visualMode === m.id}
              onClick={() => setVisualMode(m.id)}
              className={`px-2.5 py-1 text-xs font-medium rounded-[9px] transition-[background-color,color] duration-150 cursor-pointer ${
                visualMode === m.id
                  ? 'bg-mz-surface text-mz-ink shadow-xs'
                  : 'text-mz-muted hover:text-mz-ink'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        <div className="ml-auto flex items-center gap-1.5">
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleUpload(f);
            }}
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-xl border border-mz-border bg-mz-surface text-mz-ink hover:bg-mz-tile cursor-pointer utest-pressable"
          >
            <Upload className="w-3.5 h-3.5" aria-hidden="true" />
            Upload Latar
          </button>
          <button
            type="button"
            onClick={handleDownloadPng}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-xl bg-mz-accent text-white hover:bg-mz-accent-hover cursor-pointer utest-pressable"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            Unduh PNG
          </button>
        </div>
      </div>

      {/* Controls Strip + Thermal Density Legend */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-mz-ink bg-mz-tile border border-mz-border rounded-xl px-3.5 py-2.5">
        <div className="flex flex-wrap items-center gap-4">
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={onlyProblemClicks}
              onChange={(e) => setOnlyProblemClicks(e.target.checked)}
            />
            Hanya Salah / Rage / Dead
          </label>

          {data?.prototypeHotspots && data.prototypeHotspots.length > 0 && (
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={showHotspots}
                onChange={(e) => setShowHotspots(e.target.checked)}
              />
              Tampilkan Hotspot
            </label>
          )}

          <label className="inline-flex items-center gap-2 tabular-nums">
            <span>Radius</span>
            <input
              type="range"
              min={14}
              max={48}
              value={radius}
              onChange={(e) => setRadius(Number(e.target.value))}
              className="w-20 cursor-pointer"
            />
            <span className="text-[11px] text-mz-muted w-7">{radius}px</span>
          </label>

          <label className="inline-flex items-center gap-2 tabular-nums">
            <span>Opasitas</span>
            <input
              type="range"
              min={30}
              max={100}
              value={opacityPct}
              onChange={(e) => setOpacityPct(Number(e.target.value))}
              className="w-20 cursor-pointer"
            />
            <span className="text-[11px] text-mz-muted w-8">{opacityPct}%</span>
          </label>
        </div>

        {/* Thermal Density Spectrum Legend + Side-by-Side Comparison Switch */}
        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <div
            role="group"
            aria-label="Mode perbandingan heatmap"
            className="inline-flex items-center rounded-lg bg-mz-tile border border-mz-border/70 p-0.5 text-[11px]"
          >
            <span className="inline-flex items-center gap-1 px-2 text-mz-muted">
              <Columns2 className="w-3 h-3" aria-hidden="true" />
            </span>
            {(
              [
                { id: 'off', label: 'Tunggal' },
                { id: 'device', label: 'Desktop vs Mobile' },
                { id: 'outcome', label: 'Sukses vs Gagal' },
                ...(retestLink ? [{ id: 'retest' as const, label: 'Before vs After' }] : []),
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={compareMode === opt.id}
                onClick={() => setCompareMode(opt.id)}
                className={`px-2 py-0.5 rounded-md font-medium transition-colors cursor-pointer ${
                  compareMode === opt.id
                    ? 'bg-mz-surface text-mz-accent font-semibold shadow-xs'
                    : 'text-mz-muted hover:text-mz-ink'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 text-[11px] text-mz-muted">
            <span>Dingin</span>
            <span
              aria-label="Spektrum kepadatan klik dari rendah (biru) hingga tinggi (merah)"
              className="w-20 h-2.5 rounded-full border border-black/10"
              style={{
                background:
                  'linear-gradient(90deg, rgba(59,130,246,0.75) 0%, rgba(16,185,129,0.85) 35%, rgba(250,204,21,0.92) 70%, rgba(239,68,68,0.95) 100%)',
              }}
            />
            <span>Panas</span>
          </div>
        </div>
      </div>

      {compareMode !== 'off' ? (
        <HeatmapCompareGrid
          preset={compareMode}
          studyId={studyId}
          pageUrl={data?.activeUrl || pageUrl}
          viewport={viewport}
          missionId={missionId}
          visualMode={visualMode}
          onlyProblemClicks={onlyProblemClicks}
          radius={radius}
          opacityPct={opacityPct}
          showHotspots={showHotspots}
          retestLink={retestLink}
        />
      ) : isLoading ? (
        <div
          className="aspect-video w-full animate-pulse bg-ios-fill rounded-2xl"
          aria-hidden="true"
        />
      ) : (
        <div
          className={
            hasHotspotSidebar ? 'grid grid-cols-1 lg:grid-cols-12 gap-4 items-start' : ''
          }
        >
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragActive(false);
              const f = e.dataTransfer.files?.[0];
              if (f && f.type.startsWith('image/')) {
                void handleUpload(f);
              }
            }}
            className={`relative border rounded-2xl overflow-hidden bg-zinc-50 ${
              hasHotspotSidebar ? 'lg:col-span-8' : ''
            } ${dragActive ? 'border-ios-ink border-dashed ring-2 ring-ios-ink/20' : 'border-ios-sep'}`}
          >
            <canvas ref={canvasRef} className="w-full h-auto block" />
            {visibleClicks.length === 0 && (
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none p-4">
                <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-ios-elevated border border-ios-sep text-xs text-ios-secondary shadow-sm">
                  <MousePointerClick className="w-3.5 h-3.5 text-ios-secondary" aria-hidden="true" />
                  <span>Belum ada data klik pada filter ini</span>
                </div>
              </div>
            )}
            {dragActive && (
              <div className="absolute inset-0 bg-ios-primary/10 flex items-center justify-center pointer-events-none">
                <div className="px-4 py-2 rounded-xl bg-ios-primary text-ios-primary-fg text-xs font-medium">
                  Lepas gambar untuk dijadikan latar heatmap
                </div>
              </div>
            )}
          </div>

          {hasHotspotSidebar && hotspotBreakdown && (
            <div className="lg:col-span-4 border border-ios-sep rounded-2xl bg-ios-fill-secondary p-4 space-y-3">
              <div className="flex items-center justify-between text-xs">
                <h3 className="font-semibold text-ios-ink">Distribusi Klik Hotspot</h3>
                <span className="text-[11px] text-ios-secondary tabular-nums">
                  {hotspotBreakdown.total} klik
                </span>
              </div>

              <div className="space-y-2">
                {hotspotBreakdown.items.map((item) => (
                  <div key={item.id} className="space-y-1 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-ios-ink truncate">{item.label}</span>
                      <span className="text-ios-secondary tabular-nums shrink-0">
                        {item.count} ({item.pct}%)
                      </span>
                    </div>
                    <div className="h-1.5 w-full bg-ios-fill rounded-full overflow-hidden">
                      <div
                        className="h-1.5 bg-ios-primary rounded-full"
                        style={{ width: `${item.pct}%` }}
                      />
                    </div>
                  </div>
                ))}

                <div className="pt-2 border-t border-ios-sep space-y-1 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-rose-700 dark:text-rose-300">
                      Missclick (Area Kosong)
                    </span>
                    <span className="text-rose-700 dark:text-rose-300 font-medium tabular-nums shrink-0">
                      {hotspotBreakdown.missCount} ({hotspotBreakdown.missPct}%)
                    </span>
                  </div>
                  <div className="h-1.5 w-full bg-rose-100 dark:bg-rose-500/20 rounded-full overflow-hidden">
                    <div
                      className="h-1.5 bg-rose-600 rounded-full"
                      style={{ width: `${hotspotBreakdown.missPct}%` }}
                    />
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ios-secondary tabular-nums">
        <span>
          Total titik klik ({visualMode === 'first' ? 'First Click' : visualMode === 'density' ? 'Density' : 'Semua'}):{' '}
          {visibleClicks.length}
        </span>
        <div className="flex flex-wrap items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="w-2.5 h-2.5 rounded-full bg-rose-600" />
            <span>Salah / Rage / Dead</span>
          </span>
          {visualMode === 'first' ? (
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="w-2.5 h-2.5 rounded-full bg-emerald-600" />
              <span>First Click</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="w-2.5 h-2.5 rounded-full bg-ios-primary" />
              <span>Klik normal</span>
            </span>
          )}
        </div>
      </div>
      </div>
    </div>
  );
}
