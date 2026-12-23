import { useId } from 'react';
import { Monitor, ShieldCheck, Smartphone, Video } from 'lucide-react';
import {
  DEFAULT_CONSENT_TEXT,
  formatThankYouMessage,
  parseThankYouMessage,
} from '@utest/shared';
import type { AuthUser, StudyDetail } from '../../api/client.js';
import { StudyStatusBadge } from '../StatusBadge.js';
import { Button, Input, Textarea } from '../ui/index.js';
import { MazeToggleRow } from './MazePrimitives.js';

export function WelcomeBlockInspector({
  studyDraft,
  onUpdateField,
  onOpenSetup,
}: {
  studyDraft: StudyDetail;
  onUpdateField: <K extends keyof StudyDetail>(key: K, val: StudyDetail[K]) => void;
  onOpenSetup: () => void;
}) {
  const uid = useId();
  return (
    <div className="space-y-4">
      <div className="space-y-3">
        <div>
          <label htmlFor={`${uid}-w-title`} className="block text-xs font-medium text-mz-ink mb-1.5">
            Judul Welcome
          </label>
          <Input
            id={`${uid}-w-title`}
            type="text"
            controlSize="sm"
            value={studyDraft.welcomeTitle}
            onChange={(e) => onUpdateField('welcomeTitle', e.target.value)}
            placeholder="Selamat datang"
          />
        </div>
        <div>
          <label htmlFor={`${uid}-w-msg`} className="block text-xs font-medium text-mz-ink mb-1.5">
            Pesan Welcome
          </label>
          <Textarea
            id={`${uid}-w-msg`}
            rows={3}
            value={studyDraft.welcomeMessage}
            onChange={(e) => onUpdateField('welcomeMessage', e.target.value)}
            placeholder="Jelaskan singkat tujuan dan estimasi durasi uji coba..."
          />
        </div>
      </div>

      <div className="border-t border-mz-border pt-2">
        <MazeToggleRow
          id={`${uid}-collect-name`}
          title="Minta Nama Responden"
          description="Menampilkan kolom nama singkat sebelum tes dimulai."
          checked={studyDraft.collectParticipantName}
          onCheckedChange={(checked) => onUpdateField('collectParticipantName', checked)}
        />
        <MazeToggleRow
          id={`${uid}-consent`}
          title="Persetujuan Privasi (Consent)"
          description="Responden wajib mencentang persetujuan perekaman sesi."
          checked={Boolean(studyDraft.consentEnabled)}
          onCheckedChange={(checked) => {
            onUpdateField('consentEnabled', checked);
            if (checked && !studyDraft.consentText?.trim()) {
              onUpdateField('consentText', DEFAULT_CONSENT_TEXT);
            }
          }}
        >
          <Textarea
            rows={2}
            value={studyDraft.consentText ?? DEFAULT_CONSENT_TEXT}
            onChange={(e) => onUpdateField('consentText', e.target.value)}
            placeholder={DEFAULT_CONSENT_TEXT}
          />
        </MazeToggleRow>
      </div>

      <div className="rounded-xl border border-mz-border bg-mz-tile/60 p-3 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-xs font-medium text-mz-ink">
            Profil & Penyaring ({studyDraft.profileFields.length} field)
          </div>
          <div className="text-[11px] text-mz-muted mt-0.5">
            Kelola pertanyaan demografi, penyaring, dan kuota segmen di tab Setup.
          </div>
        </div>
        <Button variant="secondary" size="xs" onClick={onOpenSetup}>
          Atur
        </Button>
      </div>
    </div>
  );
}

export function ThankYouBlockInspector({
  studyDraft,
  onUpdateField,
}: {
  studyDraft: StudyDetail;
  onUpdateField: <K extends keyof StudyDetail>(key: K, val: StudyDetail[K]) => void;
}) {
  const uid = useId();
  const parsedTy = parseThankYouMessage(studyDraft.thankYouMessage);

  return (
    <div className="space-y-4">
      <div className="space-y-3">
        <div>
          <label htmlFor={`${uid}-ty-title`} className="block text-xs font-medium text-mz-ink mb-1.5">
            Judul Penutup
          </label>
          <Input
            id={`${uid}-ty-title`}
            type="text"
            controlSize="sm"
            value={studyDraft.thankYouTitle}
            onChange={(e) => onUpdateField('thankYouTitle', e.target.value)}
            placeholder="Terima kasih atas partisipasinya!"
          />
        </div>
        <div>
          <label htmlFor={`${uid}-ty-body`} className="block text-xs font-medium text-mz-ink mb-1.5">
            Pesan Penutup
          </label>
          <Textarea
            id={`${uid}-ty-body`}
            rows={3}
            value={parsedTy.body}
            onChange={(e) =>
              onUpdateField(
                'thankYouMessage',
                formatThankYouMessage(e.target.value, parsedTy.ctaLabel ?? '', parsedTy.ctaUrl ?? ''),
              )
            }
            placeholder="Masukan Anda membantu kami meningkatkan pengalaman produk ini."
          />
        </div>
      </div>

      <div className="pt-3 border-t border-mz-border space-y-3">
        <div className="text-xs font-semibold text-mz-ink">Tombol Tautan Akhir (Opsional)</div>
        <div>
          <label htmlFor={`${uid}-ty-cta-label`} className="block text-xs text-mz-muted mb-1">
            Label Tombol
          </label>
          <Input
            id={`${uid}-ty-cta-label`}
            type="text"
            controlSize="sm"
            value={parsedTy.ctaLabel ?? ''}
            onChange={(e) =>
              onUpdateField(
                'thankYouMessage',
                formatThankYouMessage(parsedTy.body, e.target.value, parsedTy.ctaUrl ?? ''),
              )
            }
            placeholder="Contoh: Klaim Insentif"
          />
        </div>
        <div>
          <label htmlFor={`${uid}-ty-cta-url`} className="block text-xs text-mz-muted mb-1">
            URL Tujuan
          </label>
          <Input
            id={`${uid}-ty-cta-url`}
            type="url"
            controlSize="sm"
            mono
            value={parsedTy.ctaUrl ?? ''}
            onChange={(e) =>
              onUpdateField(
                'thankYouMessage',
                formatThankYouMessage(parsedTy.body, parsedTy.ctaLabel ?? '', e.target.value),
              )
            }
            placeholder="https://form.contoh.com"
          />
        </div>
      </div>
    </div>
  );
}

const DEVICE_POLICY_LABEL: Record<string, string> = {
  any: 'Semua perangkat',
  prefer_desktop: 'Rekomendasi desktop',
  desktop_only: 'Khusus desktop',
  mobile_only: 'Khusus mobile',
};

export function StudyOverviewMetadataCard({
  studyDraft,
  user,
  extraRequirementLabel,
}: {
  studyDraft: StudyDetail;
  user: AuthUser;
  extraRequirementLabel?: string;
}) {
  const initials = (user.name || user.email || 'U')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');

  const deviceLabel = DEVICE_POLICY_LABEL[studyDraft.devicePolicy ?? 'any'] ?? 'Semua perangkat';
  const DeviceIcon = studyDraft.devicePolicy === 'mobile_only' ? Smartphone : Monitor;

  return (
    <div className="bg-mz-surface border border-mz-border rounded-xl p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-bold text-mz-ink tracking-tight">{studyDraft.title}</h1>
        <span className="text-xs text-mz-muted tabular-nums">
          {studyDraft.missions.length} task · {studyDraft.enableSus ? 'SUS aktif' : 'Tanpa SUS'}
        </span>
      </div>

      <dl className="grid grid-cols-1 sm:grid-cols-2 gap-y-3 gap-x-6 text-xs pt-1">
        <div className="flex items-center gap-4">
          <dt className="w-24 text-mz-muted shrink-0">Status</dt>
          <dd>
            <StudyStatusBadge status={studyDraft.status} />
          </dd>
        </div>

        <div className="flex items-center gap-4">
          <dt className="w-24 text-mz-muted shrink-0">Peneliti</dt>
          <dd className="inline-flex items-center gap-2 text-mz-ink font-medium min-w-0">
            <span className="w-5 h-5 rounded-full bg-emerald-700 text-white text-[10px] font-semibold inline-flex items-center justify-center shrink-0">
              {initials}
            </span>
            <span className="truncate">{user.name || user.email}</span>
          </dd>
        </div>

        <div className="flex items-center gap-4">
          <dt className="w-24 text-mz-muted shrink-0">Perangkat</dt>
          <dd>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border border-mz-border bg-mz-surface text-mz-ink text-[11px] font-medium">
              <DeviceIcon className="w-3 h-3 text-mz-muted" aria-hidden="true" />
              {deviceLabel}
            </span>
          </dd>
        </div>

        <div className="flex items-center gap-4">
          <dt className="w-24 text-mz-muted shrink-0">Rekaman</dt>
          <dd className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border border-mz-border bg-mz-surface text-mz-ink text-[11px] font-medium">
              <Video className="w-3 h-3 text-mz-muted" aria-hidden="true" />
              {studyDraft.enableSessionReplay ? 'Replay aktif' : 'Replay nonaktif'}
            </span>
            {extraRequirementLabel && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border border-mz-border bg-mz-tile text-mz-muted text-[11px] font-medium">
                <ShieldCheck className="w-3 h-3" aria-hidden="true" />
                {extraRequirementLabel}
              </span>
            )}
          </dd>
        </div>
      </dl>
    </div>
  );
}
