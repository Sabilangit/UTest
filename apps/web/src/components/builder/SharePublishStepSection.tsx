import { useState } from 'react';
import { AlertTriangle, Check, CheckCircle2, Copy, MessageSquare, Share2 } from 'lucide-react';
import type { StudyStatus } from '@utest/shared';
import { Button, Card, Input } from '../ui/index.js';

export interface ReadinessCheckItem {
  label: string;
  ok: boolean;
  required: boolean;
  actionLabel?: string;
  onAction?: () => void;
}

interface SharePublishStepSectionProps {
  heading: string;
  subtitle: string;
  status: StudyStatus;
  checks: ReadinessCheckItem[];
  shareUrl: string;
  studyTitle: string;
  missionCount: number;
  waTargetLabel: 'usability' | 'prototype';
  statusPending?: boolean;
  onPause: () => void;
  onOpenPreFlight: () => void;
  onOpenShare: () => void;
  onToast: (msg: string) => void;
}

export function SharePublishStepSection({
  heading,
  subtitle,
  status,
  checks,
  shareUrl,
  studyTitle,
  missionCount,
  waTargetLabel,
  statusPending = false,
  onPause,
  onOpenPreFlight,
  onOpenShare,
  onToast,
}: SharePublishStepSectionProps) {
  const [copied, setCopied] = useState(false);

  return (
    <div className="max-w-2xl space-y-4">
      <Card className="p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-zinc-900">{heading}</h2>
            <p className="text-xs text-zinc-500 mt-0.5 tabular-nums">{subtitle}</p>
          </div>
          {status === 'active' ? (
            <Button variant="secondary" size="sm" loading={statusPending} onClick={onPause}>
              Pause
            </Button>
          ) : (
            <Button variant="primary" size="sm" onClick={onOpenPreFlight}>
              Publish
            </Button>
          )}
        </div>

        <ul className="divide-y divide-zinc-100 border-t border-zinc-100 text-xs">
          {checks.map((chk) => (
            <li key={chk.label} className="py-2.5 flex items-center justify-between gap-3">
              <span className="inline-flex items-center gap-2 text-zinc-700">
                {chk.ok ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
                ) : (
                  <AlertTriangle
                    aria-hidden="true"
                    className={`w-4 h-4 shrink-0 ${
                      chk.required ? 'text-rose-700' : 'text-amber-600'
                    }`}
                  />
                )}
                <span>{chk.label}</span>
              </span>
              {!chk.ok && chk.onAction && (
                <button
                  type="button"
                  onClick={chk.onAction}
                  className="text-xs font-medium text-zinc-700 hover:text-zinc-900 underline cursor-pointer shrink-0"
                >
                  {chk.actionLabel ?? 'Perbaiki'}
                </button>
              )}
            </li>
          ))}
        </ul>
      </Card>

      <Card className="p-5 space-y-3">
        <h3 className="text-sm font-semibold text-zinc-900">Tautan & Sebar Responden</h3>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            type="text"
            readOnly
            mono
            controlSize="sm"
            aria-label="Tautan responden"
            value={shareUrl}
            className="flex-1 min-w-[200px] bg-zinc-50 py-2"
          />
          <Button
            variant="secondary"
            size="sm"
            onClick={async () => {
              await navigator.clipboard.writeText(shareUrl);
              setCopied(true);
              window.setTimeout(() => setCopied(false), 1800);
              onToast('Link studi disalin');
            }}
            className={`py-2 ${
              copied ? 'bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-50' : ''
            }`}
          >
            {copied ? (
              <Check className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            {copied ? 'Tersalin' : 'Salin'}
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Button
            variant="secondary"
            size="sm"
            className="py-2"
            onClick={async () => {
              const estMinutes = Math.max(3, missionCount * 2);
              const msg = `Halo! Mohon bantuannya untuk mengikuti uji coba ${waTargetLabel} "${studyTitle}" (~${estMinutes} menit).\n\nSilakan buka tautan berikut:\n${shareUrl}\n\nTerima kasih!`;
              await navigator.clipboard.writeText(msg);
              onToast('Undangan WhatsApp disalin');
            }}
          >
            <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
            Salin Undangan WA
          </Button>
          <Button variant="primary" size="sm" className="py-2" onClick={onOpenShare}>
            <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
            QR & Share Kit
          </Button>
        </div>
      </Card>
    </div>
  );
}
