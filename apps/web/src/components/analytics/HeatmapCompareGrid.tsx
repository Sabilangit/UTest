import { useEffect, useMemo, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { MousePointerClick } from 'lucide-react';
import type { ViewportBucket } from '@utest/shared';
import { apiFetch } from '../../api/client.js';

interface CompareClick {
  id: number;
  sessionId: string;
  xPct: number;
  yPct: number;
  isWrongClick: boolean;
  isRageClick: boolean;
  isDeadClick: boolean;
  timestampMs: number;
}

interface CompareHotspot {
  id: string;
  label: string;
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
}

interface CompareHeatmapResponse {
  activeUrl: string;
  viewportBucket: ViewportBucket;
  clicks: CompareClick[];
  snapshot: { id: string; docW: number; docH: number } | null;
  prototypeScreenImageUrl?: string | null;
  prototypeScreenDims?: { w: number; h: number } | null;
  prototypeHotspots?: CompareHotspot[];
}

export type HeatmapComparePreset = 'device' | 'outcome' | 'retest';

interface SingleComparePaneProps {
  title: string;
  badgeTone: 'accent' | 'emerald' | 'rose' | 'neutral';
  studyId: string;
  pageUrl: string;
  viewport: ViewportBucket;
  missionId?: string;
  outcome?: 'success' | 'failed';
  visualMode: 'all' | 'first' | 'first3' | 'density';
  onlyProblemClicks: boolean;
  radius: number;
  opacityPct: number;
  showHotspots: boolean;
  segQuery?: string;
}

function CompareHeatmapPane({
  title,
  badgeTone,
  studyId,
  pageUrl,
  viewport,
  missionId,
  outcome,
  visualMode,
  onlyProblemClicks,
  radius,
  opacityPct,
  showHotspots,
  segQuery = '',
}: SingleComparePaneProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['heatmap-compare', studyId, pageUrl, viewport, missionId ?? '', outcome ?? '', segQuery],
    queryFn: () => {
      const params = new URLSearchParams(segQuery.replace(/^\?/, ''));
      params.set('viewportBucket', viewport);
      params.delete('viewport');
      if (pageUrl) params.set('pageUrl', pageUrl);
      if (missionId) params.set('missionId', missionId);
      if (outcome) params.set('outcome', outcome);
      return apiFetch<CompareHeatmapResponse>(`/api/studies/${studyId}/heatmap?${params.toString()}`);
    },
  });

  const visibleClicks = useMemo(() => {
    const raw = data?.clicks ?? [];
    const base = onlyProblemClicks
      ? raw.filter((c) => c.isWrongClick || c.isRageClick || c.isDeadClick)
      : raw;
    if (visualMode !== 'first' && visualMode !== 'first3') return base;
    const limit = visualMode === 'first' ? 1 : 3;
    const bySession = new Map<string, CompareClick[]>();
    for (const cl of base) {
      const list = bySession.get(cl.sessionId) ?? [];
      list.push(cl);
      bySession.set(cl.sessionId, list);
    }
    const picked: CompareClick[] = [];
    for (const list of bySession.values()) {
      list.sort((a, b) => a.timestampMs - b.timestampMs);
      picked.push(...list.slice(0, limit));
    }
    return picked;
  }, [data?.clicks, onlyProblemClicks, visualMode]);

  const problemCount = useMemo(
    () => visibleClicks.filter((c) => c.isWrongClick || c.isRageClick || c.isDeadClick).length,
    [visibleClicks],
  );
  const sessionCount = useMemo(
    () => new Set(visibleClicks.map((c) => c.sessionId)).size,
    [visibleClicks],
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !data) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const baseW = data.prototypeScreenDims?.w
      ? Math.min(720, Math.max(320, data.prototypeScreenDims.w))
      : 720;
    const fallbackH =
      data.prototypeScreenDims?.w && data.prototypeScreenDims?.h
        ? Math.round((baseW * data.prototypeScreenDims.h) / data.prototypeScreenDims.w)
        : data.snapshot?.docW && data.snapshot?.docH
          ? Math.min(1800, Math.max(320, Math.round((baseW * data.snapshot.docH) / data.snapshot.docW)))
          : 405;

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
        for (let gx = 0; gx < w; gx += 48) {
          ctx.beginPath();
          ctx.moveTo(gx, 0);
          ctx.lineTo(gx, h);
          ctx.stroke();
        }
        for (let gy = 0; gy < h; gy += 48) {
          ctx.beginPath();
          ctx.moveTo(0, gy);
          ctx.lineTo(w, gy);
          ctx.stroke();
        }
      }

      if (showHotspots && data.prototypeHotspots?.length) {
        ctx.save();
        for (const hs of data.prototypeHotspots) {
          ctx.strokeStyle = 'rgba(24, 24, 27, 0.5)';
          ctx.lineWidth = 1.25;
          ctx.setLineDash([4, 3]);
          ctx.strokeRect((hs.xPct / 100) * w, (hs.yPct / 100) * h, (hs.wPct / 100) * w, (hs.hPct / 100) * h);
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
            const r = radius * 1.2;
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
        const r = Math.max(10, radius * 0.85);
        const grad = ctx.createRadialGradient(x, y, 1.5, x, y, r);
        if (isIssue) {
          grad.addColorStop(0, `rgba(225, 29, 72, ${0.8 * alphaScale})`);
          grad.addColorStop(1, 'rgba(225, 29, 72, 0)');
        } else if (visualMode === 'first' || visualMode === 'first3') {
          grad.addColorStop(0, `rgba(5, 150, 105, ${0.72 * alphaScale})`);
          grad.addColorStop(1, 'rgba(5, 150, 105, 0)');
        } else {
          grad.addColorStop(0, `rgba(0, 104, 255, ${0.55 * alphaScale})`);
          grad.addColorStop(1, 'rgba(0, 104, 255, 0)');
        }
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = isIssue
          ? '#BE123C'
          : visualMode === 'first' || visualMode === 'first3'
            ? '#047857'
            : '#0068FF';
        ctx.beginPath();
        ctx.arc(x, y, 3, 0, Math.PI * 2);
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
            ? Math.min(2000, Math.max(240, Math.round((baseW * img.naturalHeight) / img.naturalWidth)))
            : fallbackH;
        renderScene(baseW, naturalH, img);
      };
      img.onerror = () => renderScene(baseW, fallbackH);
      img.src = bgUrl;
    } else {
      renderScene(baseW, fallbackH);
    }
  }, [data, studyId, visibleClicks, visualMode, radius, opacityPct, showHotspots]);

  const pillCls =
    badgeTone === 'emerald'
      ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30'
      : badgeTone === 'rose'
        ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30'
        : badgeTone === 'accent'
          ? 'bg-mz-accent-soft text-mz-accent border-mz-accent-border'
          : 'bg-mz-tile text-mz-ink border-mz-border';

  return (
    <div className="rounded-xl border border-mz-border bg-mz-canvas/50 overflow-hidden flex flex-col">
      <div className="px-3.5 py-2.5 bg-mz-surface border-b border-mz-border flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full border font-semibold ${pillCls}`}>
          {title}
        </span>
        <div className="flex items-center gap-2 text-[11px] text-mz-muted tabular-nums">
          <span>
            <strong className="text-mz-ink">{visibleClicks.length}</strong> klik ({sessionCount} sesi)
          </span>
          {problemCount > 0 && (
            <span className="px-1.5 py-0.5 rounded bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300 font-semibold">
              {problemCount} friksi
            </span>
          )}
        </div>
      </div>

      {isLoading ? (
        <div className="aspect-video w-full animate-pulse bg-mz-tile" aria-hidden="true" />
      ) : (
        <div className="relative bg-zinc-50 flex-1">
          <canvas ref={canvasRef} className="w-full h-auto block" />
          {visibleClicks.length === 0 && (
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none p-4">
              <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-mz-surface border border-mz-border text-[11px] text-mz-muted shadow-xs">
                <MousePointerClick className="w-3.5 h-3.5" aria-hidden="true" />
                Belum ada klik pada kondisi ini
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function HeatmapCompareGrid({
  preset,
  studyId,
  pageUrl,
  viewport,
  missionId,
  visualMode,
  onlyProblemClicks,
  radius,
  opacityPct,
  showHotspots,
  segQuery = '',
  retestLink,
}: {
  preset: HeatmapComparePreset;
  studyId: string;
  pageUrl: string;
  viewport: ViewportBucket;
  missionId: string;
  visualMode: 'all' | 'first' | 'first3' | 'density';
  onlyProblemClicks: boolean;
  radius: number;
  opacityPct: number;
  showHotspots: boolean;
  segQuery?: string;
  retestLink?: {
    sourceStudyId: string;
    sourceMissionId: string;
    targetMissionId: string;
  } | null;
}) {
  if (preset === 'device') {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <CompareHeatmapPane
          title="Desktop"
          badgeTone="accent"
          studyId={studyId}
          pageUrl={pageUrl}
          viewport="desktop"
          missionId={missionId || undefined}
          visualMode={visualMode}
          onlyProblemClicks={onlyProblemClicks}
          radius={radius}
          opacityPct={opacityPct}
          showHotspots={showHotspots}
          segQuery={segQuery}
        />
        <CompareHeatmapPane
          title="Mobile"
          badgeTone="neutral"
          studyId={studyId}
          pageUrl={pageUrl}
          viewport="mobile"
          missionId={missionId || undefined}
          visualMode={visualMode}
          onlyProblemClicks={onlyProblemClicks}
          radius={radius}
          opacityPct={opacityPct}
          showHotspots={showHotspots}
          segQuery={segQuery}
        />
      </div>
    );
  }

  if (preset === 'outcome') {
    return (
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <CompareHeatmapPane
          title="Responden Sukses"
          badgeTone="emerald"
          studyId={studyId}
          pageUrl={pageUrl}
          viewport={viewport}
          missionId={missionId || undefined}
          outcome="success"
          visualMode={visualMode}
          onlyProblemClicks={onlyProblemClicks}
          radius={radius}
          opacityPct={opacityPct}
          showHotspots={showHotspots}
          segQuery={segQuery}
        />
        <CompareHeatmapPane
          title="Responden Gagal / Drop-off"
          badgeTone="rose"
          studyId={studyId}
          pageUrl={pageUrl}
          viewport={viewport}
          missionId={missionId || undefined}
          outcome="failed"
          visualMode={visualMode}
          onlyProblemClicks={onlyProblemClicks}
          radius={radius}
          opacityPct={opacityPct}
          showHotspots={showHotspots}
          segQuery={segQuery}
        />
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <CompareHeatmapPane
        title="Before (Studi Awal)"
        badgeTone="neutral"
        studyId={retestLink?.sourceStudyId ?? studyId}
        pageUrl={pageUrl}
        viewport={viewport}
        missionId={retestLink?.sourceMissionId}
        visualMode={visualMode}
        onlyProblemClicks={onlyProblemClicks}
        radius={radius}
        opacityPct={opacityPct}
        showHotspots={showHotspots}
      />
      <CompareHeatmapPane
        title="After (Retest)"
        badgeTone="emerald"
        studyId={studyId}
        pageUrl={pageUrl}
        viewport={viewport}
        missionId={retestLink?.targetMissionId}
        visualMode={visualMode}
        onlyProblemClicks={onlyProblemClicks}
        radius={radius}
        opacityPct={opacityPct}
        showHotspots={showHotspots}
        segQuery={segQuery}
      />
    </div>
  );
}
