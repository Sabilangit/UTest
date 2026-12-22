import { validateMissionConfig } from '@utest/shared';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { apiFetch, type StudyDetail } from '../api/client.js';
import { Modal } from './Modal.js';
import { Button } from './ui/index.js';

type PreflightCheck = {
  missionId: string;
  state: 'untested' | 'ready' | 'incomplete' | 'passed' | 'stale';
  reachedIds: string[];
  previewPath?: string;
  manual: boolean;
};

const preflightLabels: Record<PreflightCheck['state'], string> = {
  untested: 'Belum teruji', ready: 'Tracker aktif · Target belum tercapai', incomplete: 'Target belum tercapai',
  passed: 'Lulus', stale: 'Perlu diuji ulang',
};

export function TaskPreFlight({
  study, enabled, onTestTask,
}: { study: StudyDetail; enabled: boolean; onTestTask: (missionId: string) => void }) {
  const query = useQuery({
    queryKey: ['preflight', study.id],
    queryFn: () => apiFetch<{ missions: PreflightCheck[] }>(`/api/studies/${study.id}/preflight`),
    enabled,
    staleTime: 0,
    refetchInterval: enabled ? 4000 : false,
  });
  if (query.isLoading) return <div aria-label="Memuat verifikasi" className="h-12 animate-pulse rounded bg-zinc-100 dark:bg-zinc-800" />;
  if (query.isError) return <Button size="sm" variant="secondary" onClick={() => void query.refetch()}>Coba lagi</Button>;
  if (!study.missions.length) return null;
  return (
    <ul aria-label="Hasil verifikasi tugas" className="divide-y divide-ios-sep text-sm">
      {study.missions.map(mission => {
        const check = query.data?.missions.find(item => item.missionId === mission.id);
        const total = mission.guardrailConfig?.checkpoints?.length ?? 0;
        return (
          <li key={mission.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <div className="min-w-0">
              <div className="font-medium">{mission.title}</div>
              <div className="break-all text-xs text-ios-secondary tabular-nums">
                {preflightLabels[check?.state ?? 'untested']}
                {check?.state === 'passed' && check.manual ? ' · Manual' : ''}
                {total > 0 && check && check.state !== 'stale' ? ` · ${check.reachedIds.length}/${total} langkah` : ''}
                {check?.previewPath ? ` · ${check.previewPath}` : ''}
              </div>
            </div>
            <Button size="sm" variant="secondary" onClick={() => onTestTask(mission.id)}>Uji tugas</Button>
          </li>
        );
      })}
    </ul>
  );
}

export function PrototypeTaskPreFlight({
  study,
  screens,
  hotspots,
  onTestTask,
  onOpenLiveWalk,
}: {
  study: StudyDetail;
  screens: { id: string; name?: string; orderIndex?: number }[];
  hotspots?: { id: string }[];
  onTestTask?: (missionId: string) => void;
  onOpenLiveWalk?: (missionId: string) => void;
}) {
  if (!study.missions.length) return null;
  const screenById = new Map(screens.map((s) => [s.id, s]));
  const hotspotIds = hotspots ? new Set(hotspots.map((h) => h.id)) : null;

  return (
    <ul aria-label="Uji tugas prototype" className="divide-y divide-ios-sep text-sm">
      {study.missions.map((mission) => {
        const startScr = screenById.get(mission.startUrl);
        const startLabel = startScr
          ? `${startScr.orderIndex ?? ''}${startScr.orderIndex ? '. ' : ''}${startScr.name ?? 'Screen'}`
          : 'Screen Mulai hilang';
        const goalBroken =
          (mission.successType === 'screen_reached' && !screenById.has(mission.successValue)) ||
          (mission.successType === 'hotspot_click' &&
            Boolean(hotspotIds) &&
            !hotspotIds!.has(mission.successValue));
        const goalScr =
          mission.successType === 'screen_reached' ? screenById.get(mission.successValue) : null;
        const goalLabel =
          mission.successType === 'manual'
            ? 'Manual'
            : mission.successType === 'hotspot_click'
              ? goalBroken
                ? 'Hotspot target hilang'
                : 'Klik Hotspot'
              : goalScr
                ? `${goalScr.orderIndex ?? ''}${goalScr.orderIndex ? '. ' : ''}${goalScr.name ?? 'Screen'}`
                : 'Screen Tujuan hilang';

        return (
          <li key={mission.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <div className="min-w-0">
              <div className="font-medium text-ios-ink">{mission.title}</div>
              <div
                className={`text-xs truncate tabular-nums ${
                  !startScr || goalBroken
                    ? 'text-amber-700 dark:text-amber-300'
                    : 'text-ios-secondary'
                }`}
              >
                {startLabel} → {goalLabel}
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {onOpenLiveWalk && (
                <Button size="sm" variant="secondary" onClick={() => onOpenLiveWalk(mission.id)}>
                  Uji Live
                </Button>
              )}
              {onTestTask && (
                <Button size="sm" variant="secondary" onClick={() => onTestTask(mission.id)}>
                  Uji Task
                </Button>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

interface PreFlightModalProps {
  open: boolean;
  study: StudyDetail;
  publishing: boolean;
  prototypeScreenCount?: number;
  prototypeScreens?: { id: string; name?: string; orderIndex?: number }[];
  prototypeHotspots?: { id: string }[];
  onClose: () => void;
  onPublish: () => void;
  onTestTask?: (missionId: string) => void;
  onOpenLiveWalk?: (missionId: string) => void;
}

export function PreFlightModal({
  open,
  study,
  publishing,
  prototypeScreenCount,
  prototypeScreens,
  prototypeHotspots,
  onClose,
  onPublish,
  onTestTask,
  onOpenLiveWalk,
}: PreFlightModalProps) {
  const isPrototype = study.targetType === 'prototype';
  const hasMissions = study.missions.length > 0;
  const missionsValid = study.missions.every(
    (m) =>
      m.startUrl.trim() !== '' &&
      (m.successType === 'manual' || m.successValue.trim() !== ''),
  );

  const errorTasks: string[] = [];
  const warningTasks: string[] = [];
  const validScreenIds = prototypeScreens ? new Set(prototypeScreens.map((s) => s.id)) : null;
  const validHotspotIds = prototypeHotspots ? new Set(prototypeHotspots.map((h) => h.id)) : null;
  const brokenProtoRefTasks: string[] = [];

  for (const m of study.missions) {
    const issues = validateMissionConfig(m);
    const errors = issues.filter((i) => i.severity === 'error');
    const warnings = issues.filter((i) => i.severity === 'warning');
    if (errors.length > 0) {
      errorTasks.push(`Task ${m.orderIndex} (${errors[0].message})`);
    }
    if (warnings.length > 0) {
      warningTasks.push(`Task ${m.orderIndex} (${warnings[0].message})`);
    }
    if (isPrototype && validScreenIds && validHotspotIds) {
      if (!validScreenIds.has(m.startUrl)) {
        brokenProtoRefTasks.push(`Task ${m.orderIndex} (Screen Mulai tidak ditemukan)`);
      } else if (m.successType === 'screen_reached' && !validScreenIds.has(m.successValue)) {
        brokenProtoRefTasks.push(`Task ${m.orderIndex} (Screen Tujuan tidak ditemukan)`);
      } else if (m.successType === 'hotspot_click' && !validHotspotIds.has(m.successValue)) {
        brokenProtoRefTasks.push(`Task ${m.orderIndex} (Hotspot Target tidak ditemukan)`);
      }
    }
  }

  const checks = [
    {
      label: 'Minimal 1 task tersedia',
      ok: hasMissions,
      required: true,
    },
    {
      label: isPrototype
        ? 'Screen mulai & target sukses terisi'
        : 'URL mulai & target sukses terisi',
      ok: hasMissions && missionsValid,
      required: true,
    },
    {
      label:
        errorTasks.length === 0
          ? 'Konfigurasi target & checkpoint valid'
          : `Perlu diperbaiki: ${errorTasks.join('; ')}`,
      ok: errorTasks.length === 0,
      required: true,
    },
    {
      label:
        warningTasks.length === 0
          ? 'Tidak ada konflik URL / guardrail kosong'
          : `Periksa: ${warningTasks.join('; ')}`,
      ok: warningTasks.length === 0,
      required: false,
    },
    isPrototype
      ? {
          label: 'Minimal 1 screen prototype tersedia',
          ok: (prototypeScreenCount ?? 0) > 0,
          required: true,
        }
      : {
          label: 'Snippet tracker terverifikasi',
          ok: Boolean(study.verifiedAt),
          required: false,
        },
    ...(isPrototype && prototypeScreens
      ? [
          {
            label:
              brokenProtoRefTasks.length === 0
                ? 'Semua referensi screen & hotspot valid'
                : `Referensi terputus: ${brokenProtoRefTasks.join('; ')}`,
            ok: brokenProtoRefTasks.length === 0,
            required: true,
          },
        ]
      : []),
    ...(isPrototype ? [{
      label: 'Mode Preview sudah dicoba',
      ok: Boolean(study.previewRunAt),
      required: false,
    }] : []),
  ];

  const canPublish = checks.filter((c) => c.required).every((c) => c.ok);

  return (
    <Modal open={open} title="Pre-Flight Check" onClose={onClose}>
      {Boolean(study.screeningRules?.length) && <p className="text-xs text-ios-secondary tabular-nums">
        Penyaring aktif · {study.screeningRules?.length} kriteria
      </p>}
      <ul className="space-y-2.5 text-sm">
        {checks.map((item) => (
          <li key={item.label} className="flex items-center gap-2.5">
            {item.ok ? (
              <CheckCircle2
                className="w-4 h-4 text-emerald-700 dark:text-emerald-300 shrink-0"
                aria-hidden="true"
              />
            ) : (
              <AlertTriangle
                aria-hidden="true"
                className={`w-4 h-4 shrink-0 ${
                  item.required
                    ? 'text-rose-700 dark:text-rose-300'
                    : 'text-amber-600 dark:text-amber-300'
                }`}
              />
            )}
            <span className={item.ok ? 'text-ios-ink' : 'text-ios-secondary'}>
              {item.label}
            </span>
          </li>
        ))}
      </ul>

      {onTestTask && open && !isPrototype && <TaskPreFlight study={study} enabled={open} onTestTask={onTestTask} />}
      {open && isPrototype && prototypeScreens && (onTestTask || onOpenLiveWalk) && (
        <PrototypeTaskPreFlight
          study={study}
          screens={prototypeScreens}
          hotspots={prototypeHotspots}
          onTestTask={onTestTask}
          onOpenLiveWalk={onOpenLiveWalk}
        />
      )}

      <div className="flex items-center justify-end gap-2 pt-3 border-t border-ios-sep">
        <Button variant="secondary" size="sm" onClick={onClose}>
          Batal
        </Button>
        <Button
          variant="primary"
          size="sm"
          disabled={!canPublish}
          loading={publishing}
          onClick={onPublish}
        >
          {publishing ? 'Memproses...' : 'Publish'}
        </Button>
      </div>
    </Modal>
  );
}
