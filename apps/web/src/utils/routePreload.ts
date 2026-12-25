import type { QueryClient } from '@tanstack/react-query';
import { apiFetch, type StudyDetail, type StudyListItem } from '../api/client.js';

// Canonical dynamic route loaders shared between App.tsx and intent prefetching
// so Vite emits a single chunk per route and preloading warms the exact chunk.
export const loadLoginPage = () =>
  import('../pages/auth/LoginPage.js').then((m) => ({ default: m.LoginPage }));

export const loadRegisterPage = () =>
  import('../pages/auth/RegisterPage.js').then((m) => ({ default: m.RegisterPage }));

export const loadStudyListPage = () =>
  import('../pages/dashboard/StudyListPage.js').then((m) => ({ default: m.StudyListPage }));

export const loadStudyBuilderPage = () =>
  import('../pages/dashboard/StudyBuilderPage.js').then((m) => ({ default: m.StudyBuilderPage }));

export const loadPrototypeBuilderPage = () =>
  import('../features/prototype/PrototypeBuilderPage.js').then((m) => ({
    default: m.PrototypeBuilderPage,
  }));

export const loadStudyAnalyticsPage = () =>
  import('../pages/dashboard/StudyAnalyticsPage.js').then((m) => ({
    default: m.StudyAnalyticsPage,
  }));

export const loadReportPrintPage = () =>
  import('../pages/dashboard/ReportPrintPage.js').then((m) => ({ default: m.ReportPrintPage }));

export const loadCombinedReportPage = () =>
  import('../pages/dashboard/CombinedReportPage.js').then((m) => ({
    default: m.CombinedReportPage,
  }));

export const loadSessionReplayPage = () =>
  import('../pages/dashboard/SessionReplayPage.js').then((m) => ({
    default: m.SessionReplayPage,
  }));

export const loadWelcomePage = () =>
  import('../pages/participant/WelcomePage.js').then((m) => ({ default: m.WelcomePage }));

export const loadPrototypePlayerPage = () =>
  import('../features/prototype/PrototypePlayerPage.js').then((m) => ({
    default: m.PrototypePlayerPage,
  }));

export const loadPostSurveyPage = () =>
  import('../pages/participant/PostSurveyPage.js').then((m) => ({ default: m.PostSurveyPage }));

export const loadThankYouPage = () =>
  import('../pages/participant/ThankYouPage.js').then((m) => ({ default: m.ThankYouPage }));

export const loadSharedReportPage = () =>
  import('../pages/public/SharedReportPage.js').then((m) => ({ default: m.SharedReportPage }));

// Secondary lazy tab loaders inside StudyAnalyticsPage
export const loadHeatmapCanvas = () =>
  import('../components/HeatmapCanvas.js').then((m) => ({ default: m.HeatmapCanvas }));

export const loadIssueSynthesisTab = () =>
  import('../components/analytics/IssueSynthesisTab.js').then((m) => ({
    default: m.IssueSynthesisTab,
  }));

export const loadSessionsReplayTab = () =>
  import('../components/analytics/SessionsReplayTab.js').then((m) => ({
    default: m.SessionsReplayTab,
  }));

export const loadPathAnalysisCard = () =>
  import('../components/analytics/PathAnalysisCard.js').then((m) => ({
    default: m.PathAnalysisCard,
  }));

export const loadSusReportTables = () =>
  import('../components/SusReportTables.js').then((m) => ({ default: m.SusReportTables }));

export const loadShareKitModal = () =>
  import('../components/ShareKitModal.js').then((m) => ({ default: m.ShareKitModal }));

export const loadReportShareModal = () =>
  import('../components/ReportShareModal.js').then((m) => ({ default: m.ReportShareModal }));

export const loadRespondentDetailDrawer = () =>
  import('../components/analytics/RespondentDetailDrawer.js').then((m) => ({
    default: m.RespondentDetailDrawer,
  }));

const warmedChunks = new Set<string>();
const injectedHints = new Set<string>();

function warmOnce(key: string, loader: () => Promise<unknown>): void {
  if (warmedChunks.has(key)) return;
  warmedChunks.add(key);
  void loader().catch(() => {
    warmedChunks.delete(key);
  });
}

function scheduleIdle(fn: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const w = window as Window & {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
    cancelIdleCallback?: (id: number) => void;
  };
  if (typeof w.requestIdleCallback === 'function') {
    const id = w.requestIdleCallback(fn, { timeout: 1200 });
    return () => w.cancelIdleCallback?.(id);
  }
  const id = window.setTimeout(fn, 180);
  return () => window.clearTimeout(id);
}

function injectHeadLink(rel: string, href: string, asAttr?: string): void {
  if (typeof document === 'undefined' || !href) return;
  const key = `${rel}|${href}`;
  if (injectedHints.has(key)) return;
  injectedHints.add(key);
  const link = document.createElement('link');
  link.rel = rel;
  link.href = href;
  if (asAttr) link.as = asAttr;
  if (rel === 'preconnect') link.crossOrigin = 'anonymous';
  document.head.appendChild(link);
}

export function resolveCachedTargetType(
  queryClient: QueryClient,
  studyId: string,
): 'web' | 'prototype' | undefined {
  const detail = queryClient.getQueryData<{ study: StudyDetail }>(['study', studyId]);
  if (detail?.study?.targetType) return detail.study.targetType;
  const list = queryClient.getQueryData<{ studies: StudyListItem[] }>(['studies']);
  const match = list?.studies?.find((s) => s.id === studyId);
  return match?.targetType;
}

export function prefetchStudyList(queryClient: QueryClient): void {
  warmOnce('study-list', loadStudyListPage);
  void queryClient.prefetchQuery({
    queryKey: ['studies'],
    queryFn: () => apiFetch<{ studies: StudyListItem[] }>('/api/studies'),
    staleTime: 30_000,
  });
}

export function prefetchStudyEditor(
  queryClient: QueryClient,
  studyId: string,
  targetType?: 'web' | 'prototype',
): void {
  if (!studyId) return;
  const resolved = targetType ?? resolveCachedTargetType(queryClient, studyId);
  if (resolved === 'prototype') {
    warmOnce('proto-builder', loadPrototypeBuilderPage);
    void queryClient.prefetchQuery({
      queryKey: ['prototype-data', studyId],
      queryFn: () => apiFetch(`/api/studies/${studyId}/prototype`),
      staleTime: 30_000,
    });
  } else if (resolved === 'web') {
    warmOnce('web-builder', loadStudyBuilderPage);
  } else {
    warmOnce('web-builder', loadStudyBuilderPage);
    warmOnce('proto-builder', loadPrototypeBuilderPage);
  }

  void queryClient.prefetchQuery({
    queryKey: ['study', studyId],
    queryFn: () => apiFetch<{ study: StudyDetail }>(`/api/studies/${studyId}`),
    staleTime: 30_000,
  });
}

export function prefetchStudyAnalytics(queryClient: QueryClient, studyId: string): void {
  if (!studyId) return;
  warmOnce('analytics', loadStudyAnalyticsPage);
  void queryClient.prefetchQuery({
    queryKey: ['analytics-bundle', studyId, ''],
    queryFn: () => apiFetch(`/api/studies/${studyId}/analytics-bundle`),
    staleTime: 15_000,
  });
}

export function prefetchStudyReportPrint(queryClient: QueryClient, studyId: string): void {
  if (!studyId) return;
  warmOnce('report-print', loadReportPrintPage);
  void queryClient.prefetchQuery({
    queryKey: ['analytics-bundle', studyId, ''],
    queryFn: () => apiFetch(`/api/studies/${studyId}/analytics-bundle`),
    staleTime: 15_000,
  });
}

export function prefetchSessionReplay(
  queryClient: QueryClient,
  studyId: string,
  sessionId: string,
): void {
  if (!studyId || !sessionId) return;
  warmOnce('session-replay', loadSessionReplayPage);
  void queryClient.prefetchQuery({
    queryKey: ['session-replay', studyId, sessionId],
    queryFn: () => apiFetch(`/api/studies/${studyId}/sessions/${sessionId}/replay`),
    staleTime: 2 * 60_000,
  });
}

export function warmAnalyticsTabChunk(
  tab: 'tasks' | 'issues' | 'sus' | 'heatmap' | 'replay',
): void {
  if (tab === 'tasks') warmOnce('path-analysis', loadPathAnalysisCard);
  else if (tab === 'issues') warmOnce('issue-synthesis', loadIssueSynthesisTab);
  else if (tab === 'sus') warmOnce('sus-report', loadSusReportTables);
  else if (tab === 'heatmap') warmOnce('heatmap-canvas', loadHeatmapCanvas);
  else if (tab === 'replay') warmOnce('sessions-replay', loadSessionsReplayTab);
}

/**
 * Warms the next participant stage during idle time on WelcomePage.
 */
export function preloadParticipantFlow(
  targetType: 'web' | 'prototype',
  targetOrigin?: string | null,
): () => void {
  return scheduleIdle(() => {
    if (targetType === 'prototype') {
      warmOnce('proto-player', loadPrototypePlayerPage);
    } else {
      if (targetOrigin && /^https?:\/\//i.test(targetOrigin)) {
        injectHeadLink('preconnect', targetOrigin);
      }
      injectHeadLink('prefetch', '/sdk/runner.js', 'script');
    }
  });
}

/**
 * Warms PostSurveyPage / ThankYouPage chunk and study survey info on the last task.
 */
export function preloadPostTaskFlow(
  queryClient: QueryClient,
  shortCode: string,
  needsSurvey: boolean,
): () => void {
  return scheduleIdle(() => {
    if (needsSurvey) {
      warmOnce('post-survey', loadPostSurveyPage);
      if (shortCode) {
        void queryClient.prefetchQuery({
          queryKey: ['public-study-survey', shortCode],
          queryFn: () => apiFetch(`/api/public/studies/${shortCode}`),
          staleTime: 5 * 60_000,
        });
      }
    } else {
      warmOnce('thank-you', loadThankYouPage);
    }
  });
}
