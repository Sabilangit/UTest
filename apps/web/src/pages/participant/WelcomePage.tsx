import { useEffect, useState, type FormEvent } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import QRCode from 'qrcode';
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
import type { ProfileFieldDef, PrototypeViewportPreset, StudyStatus } from '@utest/shared';
import { apiFetch, ApiError } from '../../api/client.js';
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
      <div className="min-h-dvh bg-zinc-50 flex items-center justify-center p-4">
        <div className="w-full max-w-lg bg-white border border-zinc-200 rounded-lg p-6 space-y-4">
          <div className="h-6 w-32 animate-pulse bg-zinc-200/70 rounded" />
          <div className="h-4 w-full animate-pulse bg-zinc-200/70 rounded" />
          <div className="h-10 w-full animate-pulse bg-zinc-200/70 rounded" />
        </div>
      </div>
    );
  }

  if (isError || !data?.study) {
    return (
      <main
        id="main-content"
        className="min-h-dvh bg-zinc-50 flex items-center justify-center p-4"
      >
        <div className="w-full max-w-md bg-white border border-zinc-200 rounded-lg p-6 text-center space-y-2">
          <h1 className="text-base font-semibold text-zinc-900">Studi Tidak Ditemukan</h1>
          <p className="text-xs text-zinc-500">Periksa kembali tautan yang Anda buka.</p>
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
      className="min-h-dvh bg-zinc-50 flex items-center justify-center p-4"
    >
      <div className="w-full max-w-lg bg-white border border-zinc-200 rounded-lg overflow-hidden shadow-[0_1px_3px_rgba(0,0,0,0.04)]">
        {study.isPreview && (
          <div className="bg-violet-50 border-b border-violet-200 px-5 py-2 text-xs font-semibold text-violet-700">
            MODE PREVIEW — Data uji coba tidak dicatat ke laporan
          </div>
        )}

        <div className="p-6 space-y-5">
          <div className="flex items-center justify-between gap-2">
            <UTestLogo />
            <span className="inline-flex items-center gap-1.5 text-xs text-zinc-600 bg-zinc-100 px-2.5 py-1 rounded-full tabular-nums">
              <Clock className="w-3.5 h-3.5 text-zinc-500" aria-hidden="true" />
              {study.missionCount} Task • ~{estMinutes} mnt
            </span>
          </div>

          <div className="space-y-1.5">
            <h1 className="text-lg font-semibold text-zinc-900 tracking-tight">
              {study.welcomeTitle}
            </h1>
            <p className="text-sm text-zinc-600 leading-relaxed">{study.welcomeMessage}</p>
          </div>

          {!blocked && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div className="flex items-center gap-2 bg-zinc-50 border border-zinc-200 rounded-md px-2.5 py-2 text-[11.5px] text-zinc-700">
                <Compass className="w-3.5 h-3.5 text-zinc-500 shrink-0" aria-hidden="true" />
                <span>Panel panduan bisa digeser & diringkas</span>
              </div>
              <div className="flex items-center gap-2 bg-zinc-50 border border-zinc-200 rounded-md px-2.5 py-2 text-[11.5px] text-zinc-700">
                <ShieldCheck className="w-3.5 h-3.5 text-zinc-500 shrink-0" aria-hidden="true" />
                <span>Tidak ada jawaban salah</span>
              </div>
              <div className="flex items-center gap-2 bg-zinc-50 border border-zinc-200 rounded-md px-2.5 py-2 text-[11.5px] text-zinc-700">
                <SkipForward className="w-3.5 h-3.5 text-zinc-500 shrink-0" aria-hidden="true" />
                <span>Bisa dilewati jika buntu</span>
              </div>
            </div>
          )}

          {!blocked &&
            study.targetType === 'prototype' &&
            study.prototypeViewport === 'mobile' &&
            viewportWidth >= 768 && (
              <div className="bg-zinc-50 border border-zinc-200 rounded-md p-3 space-y-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2 text-zinc-700">
                    <Smartphone className="w-4 h-4 text-zinc-500 shrink-0" aria-hidden="true" />
                    <span>Prototype ini dirancang untuk layar HP.</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setQrOpen((v) => !v)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-zinc-200 bg-white text-zinc-800 font-medium hover:bg-zinc-100 shrink-0 cursor-pointer"
                  >
                    <QrCode className="w-3.5 h-3.5" />
                    {qrOpen ? 'Tutup QR' : 'Lanjut di HP'}
                  </button>
                </div>
                {qrOpen && qrUrl && (
                  <div className="flex items-center gap-3 pt-1 border-t border-zinc-200">
                    <img
                      src={qrUrl}
                      alt="QR Code buka di HP"
                      className="w-24 h-24 rounded border border-zinc-200 bg-white p-1"
                    />
                    <p className="text-[11px] text-zinc-600 leading-relaxed">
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
              <div className="bg-zinc-50 border border-zinc-200 rounded-md px-3 py-2 flex items-center gap-2 text-xs text-zinc-700">
                <Monitor className="w-4 h-4 text-zinc-500 shrink-0" aria-hidden="true" />
                <span>Prototype ini paling nyaman dibuka di layar desktop atau laptop.</span>
              </div>
            )}

          {blocked ? (
            <div className="bg-zinc-50 border border-zinc-200 rounded-md p-4 text-sm text-zinc-700">
              {study.isQuotaReached
                ? 'Kuota responden untuk studi ini sudah penuh.'
                : 'Studi ini sedang tidak menerima responden.'}
            </div>
          ) : (
            <form onSubmit={handleStart} className="space-y-4">
              {error && (
                <div
                  role="alert"
                  className="px-3 py-2 rounded-md bg-rose-50 border border-rose-200 text-xs text-rose-700"
                >
                  {error}
                </div>
              )}

              {study.collectParticipantName && (
                <div>
                  <label
                    htmlFor="welcome-participant-name"
                    className="block text-xs font-medium text-zinc-700 mb-1"
                  >
                    Nama / Inisial <span className="text-rose-600">*</span>
                  </label>
                  <input
                    id="welcome-participant-name"
                    type="text"
                    required
                    value={participantName}
                    onChange={(e) => setParticipantName(e.target.value)}
                    placeholder="Contoh: Andi"
                    className="w-full px-3 py-2 text-base sm:text-sm border border-zinc-200 rounded-md focus:outline-none focus:border-zinc-900"
                  />
                </div>
              )}

              {study.profileFields.map((field) => {
                const fieldDomId = `welcome-profile-${field.id}`;
                return (
                  <div key={field.id}>
                    <label
                      htmlFor={fieldDomId}
                      className="block text-xs font-medium text-zinc-700 mb-1"
                    >
                      {field.label}{' '}
                      {field.required && <span className="text-rose-600">*</span>}
                    </label>
                    {field.fieldType === 'select' ? (
                      <select
                        id={fieldDomId}
                        required={field.required}
                        value={profile[field.id] ?? ''}
                        onChange={(e) =>
                          setProfile((prev) => ({ ...prev, [field.id]: e.target.value }))
                        }
                        className="w-full px-3 py-2 text-base sm:text-sm border border-zinc-200 rounded-md bg-white focus:outline-none focus:border-zinc-900"
                      >
                        <option value="">Pilih...</option>
                        {(field.options ?? []).map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        id={fieldDomId}
                        type={field.fieldType === 'number' ? 'number' : 'text'}
                        required={field.required}
                        value={profile[field.id] ?? ''}
                        onChange={(e) =>
                          setProfile((prev) => ({ ...prev, [field.id]: e.target.value }))
                        }
                        className="w-full px-3 py-2 text-base sm:text-sm border border-zinc-200 rounded-md focus:outline-none focus:border-zinc-900"
                      />
                    )}
                  </div>
                );
              })}

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 text-sm font-medium rounded-md bg-zinc-900 text-white hover:bg-zinc-800 disabled:opacity-50 inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                {submitting && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                {submitting ? 'Memulai...' : 'Mulai Tes'}
              </button>
            </form>
          )}
        </div>
      </div>
    </main>
  );
}
