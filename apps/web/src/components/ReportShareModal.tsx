import { useEffect, useState } from 'react';
import { Check, Copy, ExternalLink, Lock, RefreshCw, ShieldCheck, Unlock } from 'lucide-react';
import { apiFetch, ApiError } from '../api/client.js';
import type { ReportFormatMode } from '../utils/academicReportMeta.js';
import { Modal } from './Modal.js';
import { useToast } from './ToastProvider.js';
import { Button, Input } from './ui/index.js';

export interface ReportShareState {
  enabled: boolean;
  shareToken: string | null;
  hasPin: boolean;
  anonymizeParticipants: boolean;
  defaultFormat: ReportFormatMode;
  shareUrl: string | null;
}

export function ReportShareModal({
  open,
  onClose,
  studyId,
  initialShare,
  onUpdated,
}: {
  open: boolean;
  onClose: () => void;
  studyId: string;
  initialShare: ReportShareState | null;
  onUpdated: (next: ReportShareState) => void;
}) {
  const { toast } = useToast();
  const [enabled, setEnabled] = useState(initialShare?.enabled ?? false);
  const [anonymize, setAnonymize] = useState(initialShare?.anonymizeParticipants ?? true);
  const [defaultFormat, setDefaultFormat] = useState<ReportFormatMode>(
    initialShare?.defaultFormat ?? 'executive',
  );
  const [pinInput, setPinInput] = useState('');
  const [clearPin, setClearPin] = useState(false);
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open || !initialShare) return;
    setEnabled(initialShare.enabled);
    setAnonymize(initialShare.anonymizeParticipants);
    setDefaultFormat(initialShare.defaultFormat);
    setPinInput('');
    setClearPin(false);
  }, [open, initialShare]);

  const effectiveUrl =
    initialShare?.shareToken && enabled
      ? `${window.location.origin}/r/${initialShare.shareToken}`
      : initialShare?.shareUrl ?? null;

  const saveShare = async (opts?: { regenerateToken?: boolean }) => {
    if (pinInput.trim() && pinInput.trim().length < 4) {
      toast('PIN minimal 4 karakter', 'error');
      return;
    }
    setSaving(true);
    try {
      const res = await apiFetch<{ share: ReportShareState }>(
        `/api/studies/${studyId}/report-share`,
        {
          method: 'PUT',
          body: JSON.stringify({
            enabled,
            anonymizeParticipants: anonymize,
            defaultFormat,
            pin: pinInput.trim() ? pinInput.trim() : undefined,
            clearPin: clearPin || undefined,
            regenerateToken: opts?.regenerateToken,
          }),
        },
      );
      onUpdated(res.share);
      setPinInput('');
      setClearPin(false);
      toast(
        opts?.regenerateToken
          ? 'Tautan berbagi baru berhasil dibuat'
          : res.share.enabled
            ? 'Tautan berbagi laporan disimpan'
            : 'Tautan berbagi laporan dinonaktifkan',
      );
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Gagal menyimpan pengaturan berbagi', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleCopy = async () => {
    if (!effectiveUrl) return;
    await navigator.clipboard.writeText(effectiveUrl);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
    toast('Tautan laporan disalin');
  };

  return (
    <Modal open={open} onClose={onClose} title="Bagikan Laporan Read-Only">
      <div className="space-y-4 text-xs">
        <label className="flex items-start justify-between gap-3 p-3.5 rounded-xl border border-mz-border bg-mz-tile/60 cursor-pointer">
          <div className="space-y-0.5">
            <div className="text-sm font-semibold text-mz-ink">Aktifkan Tautan Publik</div>
            <p className="text-xs text-mz-muted">
              Stakeholder atau dosen dapat membaca laporan interaktif dan mengunduh PDF tanpa perlu login.
            </p>
          </div>
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => setEnabled(e.target.checked)}
            className="mt-1 h-4 w-4 accent-mz-accent shrink-0"
          />
        </label>

        {initialShare?.enabled && effectiveUrl && (
          <div className="space-y-1.5">
            <div className="font-medium text-mz-ink">Tautan Laporan Aktif</div>
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                readOnly
                value={effectiveUrl}
                className="flex-1 min-w-0 px-3 py-2 font-mono text-xs bg-mz-tile border border-mz-border rounded-lg text-mz-ink"
              />
              <Button variant="secondary" size="sm" onClick={() => void handleCopy()}>
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Disalin' : 'Salin'}
              </Button>
              <a
                href={effectiveUrl}
                target="_blank"
                rel="noopener noreferrer"
                title="Buka di tab baru"
                className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-mz-border bg-mz-surface text-mz-muted hover:text-mz-ink hover:bg-mz-tile"
              >
                <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              </a>
            </div>
          </div>
        )}

        <div className="space-y-2">
          <div className="font-medium text-mz-ink">Mode Tampilan Awal Penerima</div>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { id: 'executive', label: 'Eksekutif', desc: 'Ringkas ala Maze' },
                { id: 'academic', label: 'Akademik', desc: 'Skripsi / ISO' },
                { id: 'summary', label: 'Ringkas', desc: 'Tabel & Funnel' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setDefaultFormat(opt.id)}
                className={`p-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                  defaultFormat === opt.id
                    ? 'border-mz-accent bg-mz-accent-soft/60 text-mz-ink'
                    : 'border-mz-border bg-mz-surface text-mz-muted hover:border-mz-border-strong'
                }`}
              >
                <div className="font-semibold text-xs text-mz-ink">{opt.label}</div>
                <div className="text-[11px] text-mz-muted">{opt.desc}</div>
              </button>
            ))}
          </div>
        </div>

        <label className="flex items-start gap-2.5 p-3 rounded-xl border border-mz-border bg-mz-surface cursor-pointer">
          <input
            type="checkbox"
            checked={anonymize}
            onChange={(e) => setAnonymize(e.target.checked)}
            className="mt-0.5 accent-mz-accent shrink-0"
          />
          <div className="space-y-0.5">
            <div className="font-medium text-mz-ink inline-flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
              Samarkan Nama Responden (Anonim)
            </div>
            <p className="text-[11px] text-mz-muted">
              Menampilkan kode R1, R2, dst. tanpa nama asli demi privasi responden.
            </p>
          </div>
        </label>

        <div className="space-y-2 p-3 rounded-xl border border-mz-border bg-mz-surface">
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium text-mz-ink inline-flex items-center gap-1.5">
              {initialShare?.hasPin && !clearPin ? (
                <Lock className="w-3.5 h-3.5 text-mz-accent" aria-hidden="true" />
              ) : (
                <Unlock className="w-3.5 h-3.5 text-mz-muted" aria-hidden="true" />
              )}
              Proteksi PIN (Opsional)
            </span>
            {initialShare?.hasPin && !clearPin && (
              <button
                type="button"
                onClick={() => {
                  setClearPin(true);
                  setPinInput('');
                }}
                className="text-[11px] text-rose-600 hover:underline cursor-pointer"
              >
                Hapus PIN
              </button>
            )}
          </div>
          <Input
            type="password"
            value={pinInput}
            onChange={(e) => {
              setPinInput(e.target.value);
              if (e.target.value) setClearPin(false);
            }}
            placeholder={
              initialShare?.hasPin && !clearPin
                ? 'PIN aktif · isi untuk mengganti (min. 4 karakter)'
                : 'Kosongkan tanpa PIN, atau isi min. 4 karakter'
            }
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-mz-border">
          {initialShare?.shareToken ? (
            <Button
              variant="ghost"
              size="sm"
              disabled={saving}
              onClick={() => void saveShare({ regenerateToken: true })}
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              Buat Link Baru
            </Button>
          ) : (
            <span />
          )}
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" onClick={onClose}>
              Tutup
            </Button>
            <Button variant="primary" size="sm" loading={saving} onClick={() => void saveShare()}>
              Simpan Pengaturan
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
