import { detectStartSuccessConflict } from '@utest/shared';
import { CheckCircle2, AlertTriangle, X } from 'lucide-react';
import type { StudyDetail } from '../api/client.js';

interface PreFlightModalProps {
  open: boolean;
  study: StudyDetail;
  publishing: boolean;
  onClose: () => void;
  onPublish: () => void;
}

export function PreFlightModal({
  open,
  study,
  publishing,
  onClose,
  onPublish,
}: PreFlightModalProps) {
  if (!open) return null;

  const hasMissions = study.missions.length > 0;
  const missionsValid = study.missions.every(
    (m) =>
      m.startUrl.trim() !== '' &&
      (m.successType === 'manual' || m.successValue.trim() !== ''),
  );
  const conflictTasks = study.missions.filter((m) =>
    Boolean(detectStartSuccessConflict(m.startUrl, m.successType, m.successValue)),
  );

  const checks = [
    {
      label: 'Minimal 1 task tersedia',
      ok: hasMissions,
      required: true,
    },
    {
      label: 'URL mulai & target sukses terisi',
      ok: hasMissions && missionsValid,
      required: true,
    },
    {
      label:
        conflictTasks.length === 0
          ? 'URL mulai tidak bentrok dengan target sukses'
          : `Konflik target pada: ${conflictTasks.map((m) => `Task ${m.orderIndex}`).join(', ')}`,
      ok: conflictTasks.length === 0,
      required: false,
    },
    {
      label: 'Snippet tracker terverifikasi',
      ok: Boolean(study.verifiedAt),
      required: false,
    },
    {
      label: 'Mode Preview sudah dicoba',
      ok: Boolean(study.previewRunAt),
      required: false,
    },
  ];

  const canPublish = checks.filter((c) => c.required).every((c) => c.ok);

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
      <div className="bg-white border border-zinc-200 rounded-lg w-full max-w-md p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-zinc-900">Pre-Flight Check</h2>
          <button
            type="button"
            onClick={onClose}
            className="text-zinc-400 hover:text-zinc-700 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <ul className="space-y-2.5 text-sm">
          {checks.map((item) => (
            <li key={item.label} className="flex items-center gap-2.5">
              {item.ok ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
              ) : (
                <AlertTriangle
                  className={`w-4 h-4 shrink-0 ${
                    item.required ? 'text-rose-700' : 'text-amber-600'
                  }`}
                />
              )}
              <span className={item.ok ? 'text-zinc-800' : 'text-zinc-600'}>
                {item.label}
              </span>
            </li>
          ))}
        </ul>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-100">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 text-xs font-medium rounded-md border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 cursor-pointer"
          >
            Batal
          </button>
          <button
            type="button"
            disabled={!canPublish || publishing}
            onClick={onPublish}
            className="px-4 py-2 text-xs font-medium rounded-md bg-zinc-900 text-white hover:bg-zinc-800 disabled:opacity-50 cursor-pointer"
          >
            {publishing ? 'Memproses...' : 'Publish'}
          </button>
        </div>
      </div>
    </div>
  );
}
