import { validateMissionConfig } from '@utest/shared';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import type { StudyDetail } from '../api/client.js';
import { Modal } from './Modal.js';
import { Button } from './ui/index.js';

interface PreFlightModalProps {
  open: boolean;
  study: StudyDetail;
  publishing: boolean;
  prototypeScreenCount?: number;
  onClose: () => void;
  onPublish: () => void;
}

export function PreFlightModal({
  open,
  study,
  publishing,
  prototypeScreenCount,
  onClose,
  onPublish,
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
    {
      label: 'Mode Preview sudah dicoba',
      ok: Boolean(study.previewRunAt),
      required: false,
    },
  ];

  const canPublish = checks.filter((c) => c.required).every((c) => c.ok);

  return (
    <Modal open={open} title="Pre-Flight Check" onClose={onClose}>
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
