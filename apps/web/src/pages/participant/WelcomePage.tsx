import { useEffect, useState, type FormEvent } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Clock,
  Compass,
  Loader2,
  Monitor,
  QrCode,
  ShieldCheck,
  SkipForward,
  Smartphone,
} from 'lucide-react';
import QRCode from 'qrcode';
import type { ProfileFieldDef, PrototypeViewportPreset, StudyStatus } from '@utest/shared';
import { apiFetch, ApiError } from '../../api/client.js';
import { ThemeToggleButton } from '../../components/ThemeProvider.js';
import { Button, Input, Select } from '../../components/ui/index.js';
import { UTestLogo } from '../../components/UTestLogo.js';

interface PublicStudyInfo {
  shortCode: string;
  title: string;
  welcomeTitle: string;
  welcomeMessage: string;
  collectParticipantName: boolean;
  profileFields: ProfileFieldDef[];
  targetType?: 'web' | 'prototype';
  prototypeViewport?: PrototypeViewportPreset | null;
  status: StudyStatus;
  isQuotaReached: boolean;
  isPreview: boolean;
  missionCount: number;
  enableSus: boolean;
}

export function WelcomePage() {
  const { shortCode = '' } = useParams();
  const [searchParams] = useSearchParams();
  const previewToken = searchParams.get('previewToken') || undefined;

  const [participantName, setParticipantName] = useState('');
  const [profile, setProfile] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [viewportWidth, setViewportWidth] = useState(
    typeof window !== 'undefined' ? window.innerWidth : 1024,
  );
  const [qrOpen, setQrOpen] = useState(false);
  const [qrUrl, setQrUrl] = useState('');

  useEffect(() => {
    const onResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    if (!qrOpen || typeof window === 'undefined') return;
    QRCode.toDataURL(window.location.href, {
      width: 180,
      margin: 2,
      color: { dark: '#18181B', light: '#FFFFFF' },
    })
      .then(setQrUrl)
      .catch(() => {});
  }, [qrOpen]);

  const { data, isLoading, isError } = useQuery({
    queryKey: ['public-study', shortCode, previewToken],
    queryFn: () =>
      apiFetch<{ study: PublicStudyInfo }>(
        `/api/public/studies/${shortCode}${previewToken ? `?previewToken=${encodeURIComponent(previewToken)}` : ''}`,
      ),
    enabled: Boolean(shortCode),
  });

  if (isLoading) {
    return (
      <div className="min-h-dvh bg-ios-bg flex items-center justify-center p-4">
        <div className="w-full max-w-lg bg-ios-surface border border-ios-sep rounded-2xl p-6 space-y-4 shadow-[var(--ios-shadow-card)]">
          <div className="h-6 w-32 animate-pulse bg-ios-fill rounded-lg" />
          <div className="h-4 w-full animate-pulse bg-ios-fill rounded-md" />
          <div className="h-10 w-full animate-pulse bg-ios-fill rounded-xl" />
        </div>
      </div>
    );
  }

  if (isError || !data?.study) {
    return (
      <main
        id="main-content"
        className="min-h-dvh bg-ios-bg flex items-center justify-center p-4"
      >
        <div className="w-full max-w-md bg-ios-surface border border-ios-sep rounded-2xl p-6 text-center space-y-2 shadow-[var(--ios-shadow-card)]">
          <h1 className="text-base font-semibold text-ios-ink">Studi Tidak Ditemukan</h1>
          <p className="text-xs text-ios-secondary">Periksa kembali tautan yang Anda buka.</p>
        </div>
      </main>
    );
  }

  const study = data.study;
  const blocked = !study.isPreview && (study.status !== 'active' || study.isQuotaReached);
  const estMinutes = Math.max(2, Math.ceil(study.missionCount * 1.5));

  const handleStart = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const res = await apiFetch<{ redirectUrl: string }>('/api/public/sessions', {
        method: 'POST',
        body: JSON.stringify({
          shortCode,
          participantName,
          participantProfile: profile,
          viewportW: window.innerWidth,
          viewportH: window.innerHeight,
          previewToken,
        }),
      });
      window.location.href = res.redirectUrl;
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal memulai sesi.');
      setSubmitting(false);
    }
  };

  return (
    <main
      id="main-content"
      className="min-h-dvh bg-ios-bg flex items-center justify-center p-4 relative"
    >
      <div className="fixed top-4 right-4 z-20">
        <ThemeToggleButton />
      </div>

      <div className="w-full max-w-lg bg-ios-surface border border-ios-sep rounded-2xl overflow-hidden shadow-[var(--ios-shadow-card)]">
        {study.isPreview && (
          <div className="bg-violet-50 border-b border-violet-200 dark:bg-violet-500/15 dark:border-violet-500/30 px-5 py-2 text-xs font-semibold text-violet-700 dark:text-violet-300">
            MODE PREVIEW: Data uji coba tidak dicatat ke laporan
          </div>
        )}

        <div className="p-6 space-y-5">
          <div className="flex items-center justify-between gap-2">
            <UTestLogo />
            <span className="inline-flex items-center gap-1.5 text-xs text-ios-secondary bg-ios-fill-secondary border border-ios-sep px-2.5 py-1 rounded-full tabular-nums">
              <Clock className="w-3.5 h-3.5 text-ios-secondary" aria-hidden="true" />
              {study.missionCount} Task · ~{estMinutes} mnt
            </span>
          </div>

          <div className="space-y-1.5">
            <h1 className="text-xl font-bold text-ios-ink tracking-[-0.022em]">
              {study.welcomeTitle}
            </h1>
            <p className="text-sm text-ios-secondary leading-relaxed">{study.welcomeMessage}</p>
          </div>

          {!blocked && (
            <ul className="bg-ios-fill-secondary border border-ios-sep rounded-2xl p-3.5 space-y-2 text-xs text-ios-ink">
              <li className="flex items-center gap-2.5">
                <Compass className="w-3.5 h-3.5 text-ios-secondary shrink-0" aria-hidden="true" />
                <span>Panel panduan bisa digeser dan diringkas kapan saja</span>
              </li>
              <li className="flex items-center gap-2.5">
                <ShieldCheck className="w-3.5 h-3.5 text-ios-secondary shrink-0" aria-hidden="true" />
                <span>Tidak ada jawaban salah, cukup ikuti alur dengan wajar</span>
              </li>
              <li className="flex items-center gap-2.5">
                <SkipForward className="w-3.5 h-3.5 text-ios-secondary shrink-0" aria-hidden="true" />
                <span>Task dapat dilewati jika Anda merasa buntu</span>
              </li>
            </ul>
          )}

          {!blocked &&
            study.targetType === 'prototype' &&
            study.prototypeViewport === 'mobile' &&
            viewportWidth >= 768 && (
              <div className="bg-ios-fill-secondary border border-ios-sep rounded-2xl p-3.5 space-y-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2 text-ios-ink">
                    <Smartphone
                      className="w-4 h-4 text-ios-secondary shrink-0"
                      aria-hidden="true"
                    />
                    <span>Prototype ini dirancang untuk layar HP.</span>
                  </span>
                  <Button
                    variant="secondary"
                    size="xs"
                    onClick={() => setQrOpen((v) => !v)}
                  >
                    <QrCode className="w-3.5 h-3.5" aria-hidden="true" />
                    {qrOpen ? 'Tutup QR' : 'Lanjut di HP'}
                  </Button>
                </div>
                {qrOpen && qrUrl && (
                  <div className="flex items-center gap-3 pt-2 border-t border-ios-sep">
                    <img
                      src={qrUrl}
                      alt="QR Code buka di HP"
                      width={96}
                      height={96}
                      className="w-24 h-24 rounded-xl border border-zinc-200 bg-white p-1.5"
                    />
                    <p className="text-[11px] text-ios-secondary leading-relaxed">
                      Pindai kode QR dengan kamera HP Anda untuk pengalaman layar penuh, atau tetap lanjutkan di perangkat ini.
                    </p>
                  </div>
                )}
              </div>
            )}

          {!blocked &&
            study.targetType === 'prototype' &&
            study.prototypeViewport === 'desktop' &&
            viewportWidth < 640 && (
              <div className="bg-ios-fill-secondary border border-ios-sep rounded-xl px-3.5 py-2.5 flex items-center gap-2 text-xs text-ios-ink">
                <Monitor className="w-4 h-4 text-ios-secondary shrink-0" aria-hidden="true" />
                <span>Prototype ini paling nyaman dibuka di layar desktop atau laptop.</span>
              </div>
            )}

          {blocked ? (
            <div className="bg-ios-fill-secondary border border-ios-sep rounded-xl p-4 text-sm text-ios-ink">
              {study.isQuotaReached
                ? 'Kuota responden untuk studi ini sudah penuh.'
                : 'Studi ini sedang tidak menerima responden.'}
            </div>
          ) : (
            <form onSubmit={handleStart} className="space-y-4">
              {error && (
                <div
                  role="alert"
                  className="px-3 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 dark:bg-rose-500/15 dark:border-rose-500/30 dark:text-rose-300"
                >
                  {error}
                </div>
              )}

              {study.collectParticipantName && (
                <div>
                  <label
                    htmlFor="welcome-participant-name"
                    className="block text-xs font-medium text-ios-ink mb-1.5"
                  >
                    Nama / Inisial <span className="text-rose-600 dark:text-rose-400">*</span>
                  </label>
                  <Input
                    id="welcome-participant-name"
                    type="text"
                    required
                    value={participantName}
                    onChange={(e) => setParticipantName(e.target.value)}
                    placeholder="Contoh: Andi"
                  />
                </div>
              )}

              {study.profileFields.map((field) => {
                const fieldDomId = `welcome-profile-${field.id}`;
                return (
                  <div key={field.id}>
                    <label
                      htmlFor={fieldDomId}
                      className="block text-xs font-medium text-ios-ink mb-1.5"
                    >
                      {field.label}{' '}
                      {field.required && (
                        <span className="text-rose-600 dark:text-rose-400">*</span>
                      )}
                    </label>
                    {field.fieldType === 'select' ? (
                      <Select
                        id={fieldDomId}
                        controlSize="md"
                        required={field.required}
                        value={profile[field.id] ?? ''}
                        onChange={(e) =>
                          setProfile((prev) => ({ ...prev, [field.id]: e.target.value }))
                        }
                        className="w-full"
                      >
                        <option value="">Pilih...</option>
                        {(field.options ?? []).map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </Select>
                    ) : (
                      <Input
                        id={fieldDomId}
                        type={field.fieldType === 'number' ? 'number' : 'text'}
                        required={field.required}
                        value={profile[field.id] ?? ''}
                        onChange={(e) =>
                          setProfile((prev) => ({ ...prev, [field.id]: e.target.value }))
                        }
                      />
                    )}
                  </div>
                );
              })}

              <Button
                type="submit"
                variant="primary"
                size="md"
                disabled={submitting}
                className="w-full py-3"
              >
                {submitting && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                {submitting ? 'Memulai...' : 'Mulai Tes'}
              </Button>
            </form>
          )}
        </div>
      </div>
    </main>
  );
}
