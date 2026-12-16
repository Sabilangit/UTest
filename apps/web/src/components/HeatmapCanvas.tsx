import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Upload } from 'lucide-react';
import type { ViewportBucket } from '@utest/shared';
import { apiFetch } from '../api/client.js';
import { useToast } from './ToastProvider.js';

interface HeatmapClick {
  id: number;
  xPct: number;
  yPct: number;
  isWrongClick: boolean;
  isRageClick: boolean;
  isDeadClick: boolean;
}

interface HeatmapResponse {
  pageUrls: string[];
  activeUrl: string;
  viewportBucket: ViewportBucket;
  clicks: HeatmapClick[];
  snapshot: { id: string; docW: number; docH: number } | null;
}

export function HeatmapCanvas({
  studyId,
  missions,
}: {
  studyId: string;
  missions: { id: string; orderIndex: number; title: string }[];
}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const [pageUrl, setPageUrl] = useState('');
  const [viewport, setViewport] = useState<ViewportBucket>('desktop');
  const [missionId, setMissionId] = useState('');
  const [onlyProblemClicks, setOnlyProblemClicks] = useState(false);

  const { data } = useQuery({
    queryKey: ['heatmap', studyId, pageUrl, viewport, missionId],
    queryFn: () => {
      const params = new URLSearchParams({ viewportBucket: viewport });
      if (pageUrl) params.set('pageUrl', pageUrl);
      if (missionId) params.set('missionId', missionId);
      return apiFetch<HeatmapResponse>(`/api/studies/${studyId}/heatmap?${params.toString()}`);
    },
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !data) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = 960;
    const h = 540;
    canvas.width = w;
    canvas.height = h;

    const drawClicks = () => {
      const clicks = onlyProblemClicks
        ? data.clicks.filter((c) => c.isWrongClick || c.isRageClick || c.isDeadClick)
        : data.clicks;

      for (const cl of clicks) {
        const x = (cl.xPct / 100) * w;
        const y = (cl.yPct / 100) * h;
        const isIssue = cl.isWrongClick || cl.isRageClick || cl.isDeadClick;

        const grad = ctx.createRadialGradient(x, y, 2, x, y, 26);
        if (isIssue) {
          grad.addColorStop(0, 'rgba(225, 29, 72, 0.75)');
          grad.addColorStop(1, 'rgba(225, 29, 72, 0)');
        } else {
          grad.addColorStop(0, 'rgba(24, 24, 27, 0.55)');
          grad.addColorStop(1, 'rgba(24, 24, 27, 0)');
        }
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(x, y, 26, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = isIssue ? '#BE123C' : '#18181B';
        ctx.beginPath();
        ctx.arc(x, y, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    ctx.fillStyle = '#FAFAFA';
    ctx.fillRect(0, 0, w, h);

    if (data.snapshot) {
      const img = new Image();
      img.onload = () => {
        ctx.drawImage(img, 0, 0, w, h);
        drawClicks();
      };
      img.src = `/api/studies/${studyId}/snapshots/${data.snapshot.id}/asset`;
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
      drawClicks();
    }
  }, [data, onlyProblemClicks, studyId]);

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

  return (
    <div className="bg-white border border-zinc-200 rounded-lg p-4 space-y-4">
      <div className="flex flex-wrap items-center gap-2.5">
        <select
          value={data?.activeUrl || pageUrl}
          onChange={(e) => setPageUrl(e.target.value)}
          className="px-2.5 py-1.5 text-xs font-mono border border-zinc-200 rounded-md bg-white"
        >
          {(data?.pageUrls.length ? data.pageUrls : ['/']).map((u) => (
            <option key={u} value={u}>
              {u}
            </option>
          ))}
        </select>

        <select
          value={viewport}
          onChange={(e) => setViewport(e.target.value as ViewportBucket)}
          className="px-2.5 py-1.5 text-xs border border-zinc-200 rounded-md bg-white"
        >
          <option value="desktop">Desktop</option>
          <option value="tablet">Tablet</option>
          <option value="mobile">Mobile</option>
        </select>

        <select
          value={missionId}
          onChange={(e) => setMissionId(e.target.value)}
          className="px-2.5 py-1.5 text-xs border border-zinc-200 rounded-md bg-white"
        >
          <option value="">Semua Task</option>
          {missions.map((m) => (
            <option key={m.id} value={m.id}>
              Task {m.orderIndex}: {m.title}
            </option>
          ))}
        </select>

        <label className="inline-flex items-center gap-1.5 text-xs text-zinc-700 cursor-pointer">
          <input
            type="checkbox"
            checked={onlyProblemClicks}
            onChange={(e) => setOnlyProblemClicks(e.target.checked)}
            className="accent-zinc-900"
          />
          Salah / Rage / Dead
        </label>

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
          className="ml-auto inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 cursor-pointer"
        >
          <Upload className="w-3.5 h-3.5" />
          Upload Gambar
        </button>
      </div>

      <div className="border border-zinc-200 rounded-md overflow-hidden bg-zinc-50">
        <canvas ref={canvasRef} className="w-full h-auto block" />
      </div>

      <div className="flex items-center justify-between text-xs text-zinc-500 tabular-nums">
        <span>Total titik klik: {data?.clicks.length ?? 0}</span>
        <span>Merah = Salah / Rage / Dead Click • Hitam = Klik normal</span>
      </div>
    </div>
  );
}
