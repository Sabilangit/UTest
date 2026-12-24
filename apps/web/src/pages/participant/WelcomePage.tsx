import { normalizeInviteSource } from '@utest/shared';
import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Check,
  CheckCircle2,
  Clock,
  Compass,
  Copy,
  Laptop,
  Loader2,
  MessageSquare,
  Monitor,
  QrCode,
  RotateCcw,
  ShieldCheck,
  SkipForward,
  Smartphone,
} from 'lucide-react';
import type {
  ProfileFieldDef,
  PrototypeViewportPreset,
  StudyDevicePolicy,
  StudyStatus,
} from '@utest/shared';
import { apiFetch, ApiError } from '../../api/client.js';
import { ThemeToggleButton } from '../../components/ThemeProvider.js';
import { WelcomeButtonGuideCard } from '../../components/participant/ParticipantButtonGuide.js';
import { WarmupSandboxCard } from '../../components/participant/WarmupSandboxCard.js';
import { Button, Input, Select } from '../../components/ui/index.js';
import { UTestLogo } from '../../components/UTestLogo.js';
import {
  clearParticipantResumeSession,
  hasParticipantCompletedStudy,
  markParticipantStudyCompleted,
  readParticipantResumeSession,
  saveParticipantResumeSession,
} from '../../utils/participant-session.js';
import { preloadParticipantFlow } from '../../utils/routePreload.js';

interface PublicStudyInfo {
  shortCode: string;
  title: string;
  welcomeTitle: string;
  welcomeMessage: string;
  collectParticipantName: boolean;
  profileFields: ProfileFieldDef[];
  targetType?: 'web' | 'prototype';
  targetOrigin?: string | null;
  prototypeViewport?: PrototypeViewportPreset | null;
  status: StudyStatus;
  isQuotaReached: boolean;
  isPreview: boolean;
  missionCount: number;
  demoAccountEnabled?: boolean;
  hasAnyHint?: boolean;
  hasManualMission?: boolean;
  hasContextText?: boolean;
  enableSus: boolean;
  enableWarmup?: boolean;
  enableClickTracking?: boolean;
  enableSessionReplay?: boolean;
  consentEnabled?: boolean;
  consentText?: string;
  devicePolicy?: StudyDevicePolicy;
  oneResponsePerDevice?: boolean;
}

interface SessionResumeStatus {
  resumable: boolean;
  reason?: string;
  participantName?: string;
  currentMissionIndex?: number;
  totalMissions?: number;
  currentMissionTitle?: string;
  needsSurvey?: boolean;
  resumeUrl?: string;
}

export function WelcomePage() {
  const { shortCode = '' } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();
  const previewToken = searchParams.get('previewToken') || undefined;
  const inviteSource = normalizeInviteSource(searchParams.get('src'));

  const [participantName, setParticipantName] = useState('');
  const [profile, setProfile] = useState<Record<string, string>>({});
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [viewportWidth, setViewportWidth] = useState(
    typeof window !== 'undefined' ? window.innerWidth : 1024,
  );
  const [qrOpen, setQrOpen] = useState(false);
  const [qrUrl, setQrUrl] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);
  const [resumeDismissed, setResumeDismissed] = useState(false);
  const [warmupRedirectUrl, setWarmupRedirectUrl] = useState<string | null>(null);
  const [storedResume] = useState(() =>
    previewToken ? null : readParticipantResumeSession(shortCode),
  );
  const [deviceCompleted, setDeviceCompleted] = useState(() =>
    previewToken ? false : hasParticipantCompletedStudy(shortCode),
  );

  useEffect(() => {
    setDeviceCompleted(previewToken ? false : hasParticipantCompletedStudy(shortCode));
  }, [shortCode, previewToken]);

  useEffect(() => {
    const onResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const { data, isLoading, isError } = useQuery({
    queryKey: ['public-study', shortCode, previewToken],
    queryFn: () =>
      apiFetch<{ study: PublicStudyInfo }>(
        `/api/public/studies/${shortCode}${previewToken ? `?previewToken=${encodeURIComponent(previewToken)}` : ''}`,
      ),
    enabled: Boolean(shortCode),
    staleTime: 5 * 60_000,
  });

  const resumeQuery = useQuery({
    queryKey: ['public-session-resume', shortCode, storedResume?.sessionToken],
    queryFn: () =>
      apiFetch<SessionResumeStatus>(
        `/api/public/sessions/${encodeURIComponent(storedResume!.sessionToken)}/status?shortCode=${encodeURIComponent(shortCode)}`,
      ),
    enabled: Boolean(shortCode && storedResume?.sessionToken && !previewToken && !resumeDismissed),
    staleTime: 0,
  });

  useEffect(() => {
    if (resumeQuery.data && !resumeQuery.data.resumable) {
      clearParticipantResumeSession(shortCode);
      if (resumeQuery.data.reason === 'completed' && !previewToken) {
        markParticipantStudyCompleted(shortCode);
        setDeviceCompleted(true);
      }
    }
  }, [resumeQuery.data, shortCode, previewToken]);

  const devicePolicy = data?.study?.devicePolicy ?? 'any';
  const needQrNow =
    qrOpen ||
    (devicePolicy === 'mobile_only' && viewportWidth >= 640 && !data?.study?.isPreview);

  useEffect(() => {
    if (!data?.study) return;
    return preloadParticipantFlow(data.study.targetType ?? 'web', data.study.targetOrigin);
  }, [data?.study]);

  useEffect(() => {
    if (!needQrNow || typeof window === 'undefined') return;
    let active = true;
    void import('qrcode')
      .then(({ default: QRCode }) =>
        QRCode.toDataURL(window.location.href, {
          width: 180,
          margin: 2,
          color: { dark: '#18181B', light: '#FFFFFF' },
        }),
      )
      .then((url) => {
        if (active) setQrUrl(url);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [needQrNow]);

  if (isLoading) {
    return (
      <div className="min-h-dvh mz-workspace bg-mz-canvas flex items-center justify-center p-4">
        <div className="w-full max-w-lg bg-mz-surface border border-mz-border rounded-2xl p-6 space-y-4 shadow-[0_12px_32px_rgba(15,23,42,0.06)]">
          <div className="h-6 w-32 animate-pulse bg-mz-tile rounded-lg" />
          <div className="h-4 w-full animate-pulse bg-mz-tile rounded-md" />
          <div className="h-10 w-full animate-pulse bg-mz-tile rounded-xl" />
        </div>
      </div>
    );
  }

  if (isError || !data?.study) {
    return (
      <main
        id="main-content"
        className="min-h-dvh mz-workspace bg-mz-canvas mz-dot-grid flex items-center justify-center p-4"
      >
        <div className="w-full max-w-md bg-mz-surface border border-mz-border rounded-2xl p-6 text-center space-y-2 shadow-[0_12px_32px_rgba(15,23,42,0.06)]">
          <h1 className="text-base font-semibold text-mz-ink">Studi Tidak Ditemukan</h1>
          <p className="text-xs text-mz-muted">Periksa kembali tautan yang Anda buka.</p>
        </div>
      </main>
    );
  }

  const study = data.study;
  const blocked = !study.isPreview && (study.status !== 'active' || study.isQuotaReached);
  const alreadyCompletedOnDevice =
    !blocked && !study.isPreview && Boolean(study.oneResponsePerDevice) && deviceCompleted;
  const estMinutes = Math.max(2, Math.ceil(study.missionCount * 1.5));
  const isMobileViewport = viewportWidth < 640;
  const effectivePolicy: StudyDevicePolicy = study.devicePolicy ?? 'any';
  const deviceBlockedDesktopOnly =
    !blocked &&
    !alreadyCompletedOnDevice &&
    !study.isPreview &&
    effectivePolicy === 'desktop_only' &&
    isMobileViewport;
  const deviceBlockedMobileOnly =
    !blocked &&
    !alreadyCompletedOnDevice &&
    !study.isPreview &&
    effectivePolicy === 'mobile_only' &&
    !isMobileViewport;
  const deviceBlocked = deviceBlockedDesktopOnly || deviceBlockedMobileOnly;
  const resumableData =
    !blocked && !alreadyCompletedOnDevice && !deviceBlocked && !resumeDismissed && resumeQuery.data?.resumable
      ? resumeQuery.data
      : null;

  const copyCurrentUrl = async () => {
    if (typeof window === 'undefined') return;
    await navigator.clipboard?.writeText(window.location.href);
    setCopiedLink(true);
    window.setTimeout(() => setCopiedLink(false), 1800);
  };

  const navigateToTargetUrl = (rawUrl: string) => {
    try {
      const target = new URL(rawUrl, window.location.origin);
      if (target.origin === window.location.origin && target.pathname.startsWith('/t/')) {
        navigate(`${target.pathname}${target.search}${target.hash}`);
        return;
      }
    } catch {
      // Fallback to hard navigation
    }
    window.location.href = rawUrl;
  };

  const handleStart = async (e: FormEvent) => {
    e.preventDefault();
    if (study.consentEnabled && !study.isPreview && !consentAccepted) {
      setError('Harap centang persetujuan privasi sebelum memulai tes.');
      return;
    }
    setError('');
    setSubmitting(true);
    try {
      const res = await apiFetch<{ sessionToken: string; isPreview: boolean; redirectUrl: string }>(
        '/api/public/sessions',
        {
          method: 'POST',
          body: JSON.stringify({
            shortCode,
            participantName,
            participantProfile: profile,
            inviteSource,
            viewportW: window.innerWidth,
            viewportH: window.innerHeight,
            previewToken,
            consentAccepted: Boolean(consentAccepted || !study.consentEnabled),
          }),
        },
      );
      if (!res.isPreview && res.sessionToken) {
        saveParticipantResumeSession(shortCode, {
          sessionToken: res.sessionToken,
          participantName,
        });
      }
      if (study.targetType === 'prototype' && res.sessionToken) {
        // Kick off config fetch before SPA transition mounts PrototypePlayerPage
        void queryClient.prefetchQuery({
          queryKey: ['prototype-player-config', res.sessionToken],
          queryFn: () =>
            apiFetch(
              `/api/public/prototype/config?sessionToken=${encodeURIComponent(res.sessionToken)}`,
            ),
          staleTime: 5 * 60_000,
        });
      }
      if (study.enableWarmup) {
        setSubmitting(false);
        setWarmupRedirectUrl(res.redirectUrl);
        return;
      }
      navigateToTargetUrl(res.redirectUrl);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal memulai sesi.');
      setSubmitting(false);
    }
  };

  if (warmupRedirectUrl) {
    return (
      <WarmupSandboxCard
        studyTitle={study.title}
        targetType={study.targetType ?? 'web'}
        missionCount={study.missionCount}
        onContinue={() => navigateToTargetUrl(warmupRedirectUrl)}
      />
    );
  }

  return (
    <div className="min-h-dvh mz-workspace bg-mz-canvas grid grid-cols-1 md:grid-cols-2 relative">
      <div className="fixed top-4 right-4 z-20">
        <ThemeToggleButton className="rounded-lg border-mz-border bg-mz-surface hover:bg-mz-tile" />
      </div>

      {/* Left Pane — Maze-style Clean Welcome & CTA */}
      <main
        id="main-content"
        className="min-h-dvh bg-mz-surface border-r border-mz-border flex flex-col justify-between shadow-xs md:shadow-[1px_0_24px_rgba(15,23,42,0.04)] relative z-10"
      >
        <div>
          {study.isPreview && (
            <div className="bg-violet-50 border-b border-violet-200 dark:bg-violet-500/15 dark:border-violet-500/30 px-6 md:px-10 py-2 text-xs font-semibold text-violet-700 dark:text-violet-300">
              MODE PREVIEW: Data uji coba tidak dicatat ke laporan
            </div>
          )}
          <div className="px-6 md:px-10 lg:px-14 pt-6 flex items-center justify-between gap-2">
            <UTestLogo />
            <span className="inline-flex items-center gap-1.5 text-xs text-mz-muted bg-mz-tile border border-mz-border px-2.5 py-1 rounded-full tabular-nums mr-10 md:mr-0">
              <Clock className="w-3.5 h-3.5 text-mz-muted" aria-hidden="true" />
              {study.missionCount} Task · ~{estMinutes} mnt
            </span>
          </div>
        </div>

        <div className="flex-1 flex flex-col justify-center px-6 md:px-10 lg:px-14 py-8">
          <div className="w-full max-w-md space-y-5">
            <div className="space-y-3">
              <div className="w-11 h-11 rounded-xl bg-mz-accent-soft text-mz-accent flex items-center justify-center">
                <MessageSquare className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="space-y-1.5">
                <h1 className="text-2xl lg:text-3xl font-bold text-mz-ink tracking-tight">
                  {study.welcomeTitle}
                </h1>
                <p className="text-sm lg:text-[15px] text-mz-muted leading-relaxed">
                  {study.welcomeMessage}
                </p>
              </div>
            </div>

            {!blocked && !alreadyCompletedOnDevice && (
              <ul className="bg-mz-tile/70 border border-mz-border rounded-xl p-3.5 space-y-2 text-xs text-mz-ink">
                <li className="flex items-center gap-2.5">
                  <Compass className="w-3.5 h-3.5 text-mz-muted shrink-0" aria-hidden="true" />
                  <span>
                    {study.targetType === 'prototype'
                      ? 'Instruksi selalu tampil di panel samping tanpa menutupi layar'
                      : 'Panel panduan bisa digeser dan diringkas kapan saja'}
                  </span>
                </li>
                <li className="flex items-center gap-2.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-mz-muted shrink-0" aria-hidden="true" />
                  <span>
                    {study.enableSessionReplay || study.enableClickTracking
                      ? 'Tidak ada jawaban salah · input kata sandi otomatis disamarkan'
                      : 'Tidak ada jawaban salah, cukup ikuti alur dengan wajar'}
                  </span>
                </li>
                <li className="flex items-center gap-2.5">
                  <SkipForward className="w-3.5 h-3.5 text-mz-muted shrink-0" aria-hidden="true" />
                  <span>Task dapat dilewati jika Anda merasa buntu</span>
                </li>
              </ul>
            )}

            {!blocked && !alreadyCompletedOnDevice && !deviceBlocked && (
              <WelcomeButtonGuideCard
                variant="mobile-inline"
                studyTitle={study.title}
                missionCount={study.missionCount}
                targetType={study.targetType ?? 'web'}
                demoAccountEnabled={study.demoAccountEnabled}
                hasAnyHint={study.hasAnyHint}
                hasManualMission={study.hasManualMission}
                hasContextText={study.hasContextText}
              />
            )}

            {!blocked &&
              !alreadyCompletedOnDevice &&
              !study.isPreview &&
              effectivePolicy === 'prefer_desktop' &&
              isMobileViewport && (
                <div className="bg-amber-50/70 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 rounded-2xl p-3.5 flex items-center justify-between gap-2 text-xs">
                  <span className="inline-flex items-center gap-2 text-ios-ink">
                    <Laptop className="w-4 h-4 text-amber-700 dark:text-amber-300 shrink-0" aria-hidden="true" />
                    <span>Disarankan dibuka di laptop/desktop, namun tetap bisa lanjut di HP.</span>
                  </span>
                  <Button variant="secondary" size="xs" onClick={copyCurrentUrl}>
                    {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedLink ? 'Tersalin' : 'Salin Link'}
                  </Button>
                </div>
              )}

            {!blocked &&
              !alreadyCompletedOnDevice &&
              effectivePolicy === 'any' &&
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
                        loading="lazy"
                        decoding="async"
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
              !alreadyCompletedOnDevice &&
              effectivePolicy === 'any' &&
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
            ) : alreadyCompletedOnDevice ? (
              <div className="bg-emerald-50/70 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 rounded-2xl p-4 space-y-2">
                <div className="flex items-start gap-2.5">
                  <CheckCircle2
                    className="w-4 h-4 text-emerald-700 dark:text-emerald-300 shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                  <div className="space-y-1">
                    <div className="text-sm font-semibold text-mz-ink">
                      Anda sudah menyelesaikan studi ini
                    </div>
                    <p className="text-xs text-mz-muted leading-relaxed">
                      Peneliti membatasi 1 respons per perangkat untuk menjaga keakuratan data. Terima kasih atas partisipasi Anda.
                    </p>
                  </div>
                </div>
              </div>
            ) : deviceBlockedDesktopOnly ? (
              <div className="bg-ios-fill-secondary border border-ios-sep rounded-2xl p-4 space-y-3">
                <div className="flex items-start gap-2.5">
                  <Laptop className="w-4 h-4 text-ios-ink shrink-0 mt-0.5" aria-hidden="true" />
                  <div className="space-y-1">
                    <div className="text-sm font-semibold text-ios-ink">Wajib dibuka di Desktop / Laptop</div>
                    <p className="text-xs text-ios-secondary leading-relaxed">
                      Studi ini khusus menguji tampilan layar besar. Salin tautan ini lalu buka di browser laptop Anda.
                    </p>
                  </div>
                </div>
                <Button variant="primary" size="md" onClick={copyCurrentUrl} className="w-full">
                  {copiedLink ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  {copiedLink ? 'Tautan Tersalin' : 'Salin Link untuk Laptop'}
                </Button>
              </div>
            ) : deviceBlockedMobileOnly ? (
              <div className="bg-ios-fill-secondary border border-ios-sep rounded-2xl p-4 space-y-3">
                <div className="flex items-start gap-2.5">
                  <Smartphone className="w-4 h-4 text-ios-ink shrink-0 mt-0.5" aria-hidden="true" />
                  <div className="space-y-1">
                    <div className="text-sm font-semibold text-ios-ink">Wajib dibuka di HP (Mobile)</div>
                    <p className="text-xs text-ios-secondary leading-relaxed">
                      Studi ini khusus menguji pengalaman layar HP. Pindai kode QR di bawah atau salin tautannya.
                    </p>
                  </div>
                </div>
                {qrUrl && (
                  <div className="flex items-center gap-3 pt-1">
                    <img
                      src={qrUrl}
                      alt="QR Code buka di HP"
                      width={108}
                      height={108}
                      decoding="async"
                      className="w-27 h-27 rounded-xl border border-zinc-200 bg-white p-1.5"
                    />
                    <Button variant="secondary" size="sm" onClick={copyCurrentUrl}>
                      {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      {copiedLink ? 'Tersalin' : 'Salin Link'}
                    </Button>
                  </div>
                )}
              </div>
            ) : resumableData ? (
              <div className="bg-ios-fill-secondary border border-ios-sep rounded-2xl p-4 space-y-3">
                <div className="space-y-0.5">
                  <div className="text-xs font-semibold text-ios-ink">
                    Sesi sebelumnya ditemukan
                    {resumableData.participantName ? ` · ${resumableData.participantName}` : ''}
                  </div>
                  <div className="text-xs text-ios-secondary tabular-nums">
                    {resumableData.needsSurvey
                      ? 'Semua task selesai · tinggal kuesioner akhir'
                      : `Task ${Math.min(
                          (resumableData.currentMissionIndex ?? 0) + 1,
                          resumableData.totalMissions || 1,
                        )} dari ${resumableData.totalMissions || 1}${
                          resumableData.currentMissionTitle
                            ? ` — ${resumableData.currentMissionTitle}`
                            : ''
                        }`}
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                  <Button
                    variant="primary"
                    size="md"
                    className="flex-1"
                    onClick={() => {
                      if (resumableData.resumeUrl) {
                        navigateToTargetUrl(resumableData.resumeUrl);
                      }
                    }}
                  >
                    {resumableData.needsSurvey
                      ? 'Lanjutkan ke Kuesioner'
                      : `Lanjutkan dari Task ${Math.min(
                          (resumableData.currentMissionIndex ?? 0) + 1,
                          resumableData.totalMissions || 1,
                        )}/${resumableData.totalMissions || 1}`}
                  </Button>
                  <Button
                    variant="secondary"
                    size="md"
                    onClick={() => {
                      clearParticipantResumeSession(shortCode);
                      setResumeDismissed(true);
                    }}
                  >
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                    Mulai dari awal
                  </Button>
                </div>
              </div>
            ) : (
              <form id="welcome-start-form" onSubmit={handleStart} className="space-y-4">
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

                {study.consentEnabled && !study.isPreview && (
                  <label className="flex items-start gap-2.5 bg-mz-tile/70 border border-mz-border rounded-xl p-3 text-xs text-mz-ink cursor-pointer">
                    <input
                      type="checkbox"
                      checked={consentAccepted}
                      onChange={(e) => {
                        setConsentAccepted(e.target.checked);
                        if (e.target.checked) setError('');
                      }}
                      className="mt-0.5 shrink-0 accent-mz-accent"
                    />
                    <span className="leading-relaxed">
                      {study.consentText ||
                        'Saya menyetujui aktivitas klik, navigasi, dan masukan saya direkam untuk keperluan evaluasi usability.'}
                    </span>
                  </label>
                )}
              </form>
            )}
          </div>
        </div>

        {!blocked && !deviceBlocked && !resumableData && (
          <div className="sticky bottom-0 border-t border-mz-border bg-mz-surface px-6 md:px-10 lg:px-14 py-4">
            <Button
              type="submit"
              form="welcome-start-form"
              variant="primary"
              size="md"
              disabled={submitting || (Boolean(study.consentEnabled) && !study.isPreview && !consentAccepted)}
              className="w-full py-3"
            >
              {submitting && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
              {submitting ? 'Memulai...' : 'Mulai Tes'}
            </Button>
          </div>
        )}
      </main>

      {/* Right Pane — Interactive First-Visit Button Guide & Miniature Task Preview */}
      <aside
        aria-label="Panduan fungsi tombol panel tugas"
        className="hidden md:flex items-center justify-center bg-mz-canvas mz-dot-grid p-8 lg:p-10"
      >
        <WelcomeButtonGuideCard
          variant="desktop-pane"
          studyTitle={study.title}
          missionCount={study.missionCount}
          targetType={study.targetType ?? 'web'}
          demoAccountEnabled={study.demoAccountEnabled}
          hasAnyHint={study.hasAnyHint}
          hasManualMission={study.hasManualMission}
          hasContextText={study.hasContextText}
        />
      </aside>
    </div>
  );
}
