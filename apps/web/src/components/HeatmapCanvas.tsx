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
  participantCode?: string;
  xPct: number;
  yPct: number;
  isWrongClick: boolean;
  isRageClick: boolean;
  isDeadClick: boolean;
  cssSelector?: string;
  elementTag?: string;
  elementText?: string;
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

type VisualMode = 'all' | 'first' | 'first3' | 'density';

function getElementKey(cl: HeatmapClick): string {
  const sel = (cl.cssSelector ?? '').trim();
  if (sel) return sel;
  const tag = (cl.elementTag ?? '').trim().toLowerCase();
  const txt = (cl.elementText ?? '').trim();
  if (tag || txt) return `${tag}:${txt}`;
  return '';
}

function getElementDisplayLabel(cl: HeatmapClick): string {
  const txt = (cl.elementText ?? '').trim();
  const tag = (cl.elementTag ?? '').trim().toLowerCase();
  const sel = (cl.cssSelector ?? '').trim();
  if (txt) return tag ? `<${tag}> ${txt}` : txt;
  if (sel) return sel;
  if (tag) return `<${tag}>`;
  return 'Area tanpa label';
}

export function HeatmapCanvas({
  studyId,
  missions,
  retestLink,
  segQuery = '',
  defaultViewport,
}: {
  studyId: string;
  missions: { id: string; orderIndex: number; title: string }[];
  retestLink?: {
    sourceStudyId: string;
    sourceMissionId: string;
    targetMissionId: string;
  } | null;
  segQuery?: string;
  defaultViewport?: ViewportBucket;
}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const [pageUrl, setPageUrl] = useState('');
  const [viewport, setViewport] = useState<ViewportBucket>(defaultViewport ?? 'desktop');
  const [missionId, setMissionId] = useState('');
  const [onlyProblemClicks, setOnlyProblemClicks] = useState(false);
  const [visualMode, setVisualMode] = useState<VisualMode>('all');
  const [compareMode, setCompareMode] = useState<'off' | HeatmapComparePreset>('off');
  const [radius, setRadius] = useState(26);
  const [opacityPct, setOpacityPct] = useState(80);
  const [showHotspots, setShowHotspots] = useState(true);
  const [selectedElementKey, setSelectedElementKey] = useState<string | null>(null);
  const [hoveredClick, setHoveredClick] = useState<{
    click: HeatmapClick;
    xPct: number;
    yPct: number;
  } | null>(null);
  const [dragActive, setDragActive] = useState(false);

  useEffect(() => {
    if (defaultViewport) {
      setViewport(defaultViewport);
    }
  }, [defaultViewport]);

  const { data, isLoading } = useQuery({
    queryKey: ['heatmap', studyId, pageUrl, viewport, missionId, segQuery],
    queryFn: () => {
      const params = new URLSearchParams(segQuery.replace(/^\?/, ''));
      params.set('viewportBucket', viewport);
      params.delete('viewport');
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

  const orderFilteredClicks = useMemo(() => {
    if (visualMode !== 'first' && visualMode !== 'first3') return baseClicks;
    const limit = visualMode === 'first' ? 1 : 3;
    const bySession = new Map<string, HeatmapClick[]>();
    for (const cl of baseClicks) {
      const arr = bySession.get(cl.sessionId) ?? [];
      arr.push(cl);
      bySession.set(cl.sessionId, arr);
    }
    const picked: HeatmapClick[] = [];
    for (const list of bySession.values()) {
      list.sort((a, b) => a.timestampMs - b.timestampMs);
      picked.push(...list.slice(0, limit));
    }
    return picked;
  }, [baseClicks, visualMode]);

  const visibleClicks = useMemo(() => {
    if (!selectedElementKey) return orderFilteredClicks;
    return orderFilteredClicks.filter((cl) => getElementKey(cl) === selectedElementKey);
  }, [orderFilteredClicks, selectedElementKey]);

  const hotspotBreakdown = useMemo(() => {
    const hotspots = data?.prototypeHotspots ?? [];
    if (hotspots.length === 0) return null;

    const counts = new Map<string, number>();
    for (const hs of hotspots) counts.set(hs.id, 0);
    let missCount = 0;

    for (const cl of orderFilteredClicks) {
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

    const total = orderFilteredClicks.length;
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
  }, [data?.prototypeHotspots, orderFilteredClicks]);

  const webElementBreakdown = useMemo(() => {
    if (hotspotBreakdown && hotspotBreakdown.items.length > 0) return null;
    const map = new Map<
      string,
      {
        key: string;
        label: string;
        selector: string;
        count: number;
        wrongCount: number;
        rageCount: number;
        deadCount: number;
      }
    >();
    for (const cl of orderFilteredClicks) {
      const key = getElementKey(cl);
      if (!key) continue;
      const cur = map.get(key) ?? {
        key,
        label: getElementDisplayLabel(cl),
        selector: cl.cssSelector ?? '',
        count: 0,
        wrongCount: 0,
        rageCount: 0,
        deadCount: 0,
      };
      cur.count += 1;
      if (cl.isWrongClick) cur.wrongCount += 1;
      if (cl.isRageClick) cur.rageCount += 1;
      if (cl.isDeadClick) cur.deadCount += 1;
      map.set(key, cur);
    }
    const total = orderFilteredClicks.length;
    const items = Array.from(map.values())
      .map((item) => ({
        ...item,
        issueCount: item.wrongCount + item.rageCount + item.deadCount,
        pct: total > 0 ? Math.round((item.count / total) * 100) : 0,
      }))
      .sort((a, b) => b.count - a.count || b.issueCount - a.issueCount)
      .slice(0, 10);
    if (items.length === 0) return null;
    return { total, items };
  }, [hotspotBreakdown, orderFilteredClicks]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !data) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const baseW = data.prototypeScreenDims?.w
      ? Math.min(960, Math.max(360, data.prototypeScreenDims.w))
      : 960;
    const fallbackH =
      data.prototypeScreenDims?.w && data.prototypeScreenDims?.h
        ? Math.round((baseW * data.prototypeScreenDims.h) / data.prototypeScreenDims.w)
        : data.snapshot?.docW && data.snapshot?.docH
          ? Math.min(2400, Math.max(360, Math.round((baseW * data.snapshot.docH) / data.snapshot.docW)))
          : 540;

    const alphaScale = opacityPct / 100;

    const renderScene = (w: number, h: number, img?: HTMLImageElement) => {
      canvas.width = w;
      canvas.height = h;
      ctx.fillStyle = '#FAFAFA';
      ctx.fillRect(0, 0, w, h);

      if (img) {
        ctx.drawImage(img, 0, 0, w, h);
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
      }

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
            if (t < 0.25) {
              px[i] = 59;
              px[i + 1] = 130;
              px[i + 2] = 246;
            } else if (t < 0.5) {
              px[i] = 16;
              px[i + 1] = 185;
              px[i + 2] = 129;
            } else if (t < 0.75) {
              px[i] = 250;
              px[i + 1] = 204;
              px[i + 2] = 21;
            } else {
              px[i] = 239;
              px[i + 1] = 68;
              px[i + 2] = 68;
            }
            px[i + 3] = Math.round(Math.min(225, a * 1.2));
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
        } else if (visualMode === 'first' || visualMode === 'first3') {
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
          : visualMode === 'first' || visualMode === 'first3'
            ? '#047857'
            : '#18181B';
        ctx.beginPath();
        ctx.arc(x, y, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    const bgUrl = data.snapshot
      ? `/api/studies/${studyId}/snapshots/${data.snapshot.id}/asset`
      : data.prototypeScreenImageUrl || null;

    if (bgUrl) {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        const naturalH =
          img.naturalWidth > 0 && img.naturalHeight > 0
            ? Math.min(2600, Math.max(260, Math.round((baseW * img.naturalHeight) / img.naturalWidth)))
            : fallbackH;
        renderScene(baseW, naturalH, img);
      };
      img.onerror = () => renderScene(baseW, fallbackH);
      img.src = bgUrl;
    } else {
      renderScene(baseW, fallbackH);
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
    const dims = await new Promise<{ w: number; h: number } | null>((resolve) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        resolve({ w: img.naturalWidth, h: img.naturalHeight });
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        resolve(null);
      };
      img.src = url;
    });

    const form = new FormData();
    form.append('file', file);
    form.append('pageUrl', data?.activeUrl || pageUrl || '/');
    form.append('viewportBucket', viewport);
    if (dims && dims.w > 0 && dims.h > 0) {
      form.append('docW', String(dims.w));
      form.append('docH', String(dims.h));
    }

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

  const handleCanvasMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas || visibleClicks.length === 0) {
      setHoveredClick(null);
      return;
    }
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const mxPct = ((e.clientX - rect.left) / rect.width) * 100;
    const myPct = ((e.clientY - rect.top) / rect.height) * 100;

    let closest: HeatmapClick | null = null;
    let bestDistSq = 12; // ~3.5% hit radius
    for (const cl of visibleClicks) {
      const dx = cl.xPct - mxPct;
      const dy = cl.yPct - myPct;
      const dSq = dx * dx + dy * dy;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        closest = cl;
      }
    }
    if (closest) {
      setHoveredClick({ click: closest, xPct: mxPct, yPct: myPct });
    } else {
      setHoveredClick(null);
    }
  };

  const hasHotspotSidebar = Boolean(hotspotBreakdown && hotspotBreakdown.items.length > 0);
  const hasWebElementSidebar = Boolean(webElementBreakdown && webElementBreakdown.items.length > 0);
  const hasSidebar = hasHotspotSidebar || hasWebElementSidebar;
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
            onChange={(e) => {
              setPageUrl(e.target.value);
              setSelectedElementKey(null);
            }}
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
                  onClick={() => {
                    setViewport(opt.value);
                    setSelectedElementKey(null);
                  }}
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
            onChange={(e) => {
              setMissionId(e.target.value);
              setSelectedElementKey(null);
            }}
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
                { id: 'first3', label: '3 Awal' },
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

        {/* Controls Strip + Mode-Aware Legend */}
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

            {visualMode === 'density' && (
              <div className="flex items-center gap-2 text-[11px] text-mz-muted">
                <span>Dingin</span>
                <span
                  aria-label="Spektrum kepadatan klik dari rendah (biru) hingga tinggi (merah)"
                  className="w-20 h-2.5 rounded-full border border-black/10"
                  style={{
                    background:
                      'linear-gradient(90deg, rgba(59,130,246,0.85) 0%, rgba(16,185,129,0.88) 35%, rgba(250,204,21,0.92) 70%, rgba(239,68,68,0.95) 100%)',
                  }}
                />
                <span>Panas</span>
              </div>
            )}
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
            segQuery={segQuery}
            retestLink={retestLink}
          />
        ) : isLoading ? (
          <div
            className="aspect-video w-full animate-pulse bg-mz-tile rounded-2xl"
            aria-hidden="true"
          />
        ) : (
          <div
            className={
              hasSidebar ? 'grid grid-cols-1 lg:grid-cols-12 gap-4 items-start' : ''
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
                hasSidebar ? 'lg:col-span-8' : ''
              } ${dragActive ? 'border-mz-ink border-dashed ring-2 ring-mz-ink/20' : 'border-mz-border'}`}
            >
              <canvas
                ref={canvasRef}
                onMouseMove={handleCanvasMouseMove}
                onMouseLeave={() => setHoveredClick(null)}
                className="w-full h-auto block cursor-crosshair"
              />

              {/* Hover Click Tooltip */}
              {hoveredClick && (
                <div
                  className="pointer-events-none absolute z-20 max-w-[230px] rounded-lg border border-zinc-700 bg-zinc-900/95 text-white px-2.5 py-1.5 text-[11px] shadow-lg"
                  style={{
                    left: `${Math.min(72, Math.max(4, hoveredClick.xPct + 2))}%`,
                    top: `${Math.min(82, Math.max(4, hoveredClick.yPct + 2))}%`,
                  }}
                >
                  <div className="flex items-center gap-1.5 font-semibold">
                    <span>{hoveredClick.click.participantCode || 'Responden'}</span>
                    <span className="text-zinc-400 font-mono text-[10px]">
                      ({hoveredClick.click.xPct.toFixed(0)}%, {hoveredClick.click.yPct.toFixed(0)}%)
                    </span>
                  </div>
                  <div className="text-zinc-200 truncate">
                    {getElementDisplayLabel(hoveredClick.click)}
                  </div>
                  <div className="flex flex-wrap gap-1 mt-1 text-[10px]">
                    {hoveredClick.click.isWrongClick && (
                      <span className="px-1.5 py-0.2 rounded bg-rose-500/30 text-rose-200">
                        Salah Klik
                      </span>
                    )}
                    {hoveredClick.click.isRageClick && (
                      <span className="px-1.5 py-0.2 rounded bg-rose-500/30 text-rose-200">
                        Rage Click
                      </span>
                    )}
                    {hoveredClick.click.isDeadClick && (
                      <span className="px-1.5 py-0.2 rounded bg-amber-500/30 text-amber-200">
                        Dead Click
                      </span>
                    )}
                    {!hoveredClick.click.isWrongClick &&
                      !hoveredClick.click.isRageClick &&
                      !hoveredClick.click.isDeadClick && (
                        <span className="text-emerald-300">Klik Normal</span>
                      )}
                  </div>
                </div>
              )}

              {visibleClicks.length === 0 && (
                <div className="absolute inset-0 flex items-center justify-center pointer-events-none p-4">
                  <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-mz-surface border border-mz-border text-xs text-mz-muted shadow-sm">
                    <MousePointerClick className="w-3.5 h-3.5 text-mz-muted" aria-hidden="true" />
                    <span>Belum ada data klik pada filter ini</span>
                  </div>
                </div>
              )}
              {dragActive && (
                <div className="absolute inset-0 bg-mz-accent/10 flex items-center justify-center pointer-events-none">
                  <div className="px-4 py-2 rounded-xl bg-zinc-900 text-white text-xs font-medium">
                    Lepas gambar untuk dijadikan latar heatmap
                  </div>
                </div>
              )}
            </div>

            {hasHotspotSidebar && hotspotBreakdown && (
              <div className="lg:col-span-4 border border-mz-border rounded-2xl bg-mz-tile/55 p-4 space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <h3 className="font-semibold text-mz-ink">Distribusi Klik Hotspot</h3>
                  <span className="text-[11px] text-mz-muted tabular-nums">
                    {hotspotBreakdown.total} klik
                  </span>
                </div>

                <div className="space-y-2">
                  {hotspotBreakdown.items.map((item) => (
                    <div key={item.id} className="space-y-1 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-mz-ink truncate">{item.label}</span>
                        <span className="text-mz-muted tabular-nums shrink-0">
                          {item.count} ({item.pct}%)
                        </span>
                      </div>
                      <div className="h-1.5 w-full bg-mz-tile rounded-full overflow-hidden">
                        <div
                          className="h-1.5 bg-zinc-900 dark:bg-zinc-200 rounded-full"
                          style={{ width: `${item.pct}%` }}
                        />
                      </div>
                    </div>
                  ))}

                  <div className="pt-2 border-t border-mz-border space-y-1 text-xs">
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

            {/* Web Element Click Breakdown Sidebar */}
            {!hasHotspotSidebar && hasWebElementSidebar && webElementBreakdown && (
              <div className="lg:col-span-4 border border-mz-border rounded-2xl bg-mz-tile/55 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div>
                    <h3 className="font-semibold text-mz-ink">Top Elemen Diklik (Web)</h3>
                    <p className="text-[10.5px] text-mz-muted">Klik elemen untuk menyorot di peta</p>
                  </div>
                  {selectedElementKey && (
                    <button
                      type="button"
                      onClick={() => setSelectedElementKey(null)}
                      className="text-[11px] font-semibold text-mz-accent hover:underline cursor-pointer shrink-0"
                    >
                      Reset
                    </button>
                  )}
                </div>

                <div className="space-y-2 max-h-[420px] overflow-y-auto pr-0.5">
                  {webElementBreakdown.items.map((item) => {
                    const active = selectedElementKey === item.key;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() =>
                          setSelectedElementKey((prev) => (prev === item.key ? null : item.key))
                        }
                        title={item.selector || item.label}
                        className={`w-full text-left p-2 rounded-xl border transition-colors space-y-1 text-xs cursor-pointer ${
                          active
                            ? 'border-mz-accent bg-mz-accent-soft/50'
                            : 'border-mz-border bg-mz-surface hover:border-mz-border-strong'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-mz-ink truncate">{item.label}</span>
                          <span className="text-mz-muted tabular-nums shrink-0 font-semibold">
                            {item.count} ({item.pct}%)
                          </span>
                        </div>
                        <div className="h-1.5 w-full bg-mz-tile rounded-full overflow-hidden">
                          <div
                            className={`h-1.5 rounded-full ${
                              item.issueCount > 0 ? 'bg-rose-500' : 'bg-zinc-900 dark:bg-zinc-200'
                            }`}
                            style={{ width: `${item.pct}%` }}
                          />
                        </div>
                        {item.issueCount > 0 && (
                          <div className="flex flex-wrap gap-1.5 text-[10px] tabular-nums">
                            {item.wrongCount > 0 && (
                              <span className="text-rose-700 dark:text-rose-300 font-medium">
                                {item.wrongCount} salah
                              </span>
                            )}
                            {item.rageCount > 0 && (
                              <span className="text-rose-700 dark:text-rose-300 font-medium">
                                {item.rageCount} rage
                              </span>
                            )}
                            {item.deadCount > 0 && (
                              <span className="text-amber-700 dark:text-amber-300 font-medium">
                                {item.deadCount} dead
                              </span>
                            )}
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-mz-muted tabular-nums">
          <span>
            Total titik klik (
            {visualMode === 'first'
              ? 'First Click'
              : visualMode === 'first3'
                ? '3 Klik Pertama'
                : visualMode === 'density'
                  ? 'Density'
                  : 'Semua'}
            ): {visibleClicks.length}
          </span>
          <div className="flex flex-wrap items-center gap-4">
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="w-2.5 h-2.5 rounded-full bg-rose-600" />
              <span>Salah / Rage / Dead</span>
            </span>
            {visualMode === 'first' || visualMode === 'first3' ? (
              <span className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className="w-2.5 h-2.5 rounded-full bg-emerald-600" />
                <span>{visualMode === 'first' ? 'First Click' : '3 Klik Awal'}</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className="w-2.5 h-2.5 rounded-full bg-zinc-900 dark:bg-zinc-200" />
                <span>Klik normal</span>
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
