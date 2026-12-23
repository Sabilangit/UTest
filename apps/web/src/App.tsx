import { Suspense, lazy, useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, apiFetch, type AuthUser, type StudyDetail } from './api/client.js';
import { BuilderSkeleton, StudyListSkeleton } from './components/Skeletons.js';
import { ErrorBoundary, ErrorState } from './components/ui/index.js';
import {
  loadCombinedReportPage,
  loadLoginPage,
  loadPostSurveyPage,
  loadPrototypeBuilderPage,
  loadPrototypePlayerPage,
  loadRegisterPage,
  loadReportPrintPage,
  loadSessionReplayPage,
  loadSharedReportPage,
  loadStudyAnalyticsPage,
  loadStudyBuilderPage,
  loadStudyListPage,
  loadThankYouPage,
  loadWelcomePage,
  resolveCachedTargetType,
} from './utils/routePreload.js';

const LoginPage = lazy(loadLoginPage);
const RegisterPage = lazy(loadRegisterPage);
const StudyListPage = lazy(loadStudyListPage);
const StudyBuilderPage = lazy(loadStudyBuilderPage);
const StudyAnalyticsPage = lazy(loadStudyAnalyticsPage);
const ReportPrintPage = lazy(loadReportPrintPage);
const CombinedReportPage = lazy(loadCombinedReportPage);
const SessionReplayPage = lazy(loadSessionReplayPage);
const WelcomePage = lazy(loadWelcomePage);
const PostSurveyPage = lazy(loadPostSurveyPage);
const ThankYouPage = lazy(loadThankYouPage);
const PrototypeBuilderPage = lazy(loadPrototypeBuilderPage);
const PrototypePlayerPage = lazy(loadPrototypePlayerPage);
const SharedReportPage = lazy(loadSharedReportPage);

function useAuthUser() {
  return useQuery({
    queryKey: ['auth', 'me'],
    queryFn: async () => {
      try {
        const res = await apiFetch<{ user: AuthUser }>('/api/auth/me');
        return res.user;
      } catch (err) {
        if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
          return null;
        }
        throw err;
      }
    },
    retry: false,
    staleTime: 60_000,
  });
}

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

function RouteFallback() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Memuat halaman"
      className="min-h-dvh bg-ios-bg flex items-center justify-center p-6"
    >
      <div className="w-full max-w-sm space-y-3" aria-hidden="true">
        <div className="h-1 w-full bg-ios-fill rounded-full overflow-hidden">
          <div className="h-full w-1/2 bg-ios-primary rounded-full animate-pulse" />
        </div>
        <p className="text-xs text-ios-secondary text-center">Memuat halaman...</p>
      </div>
      <span className="sr-only">Memuat halaman...</span>
    </div>
  );
}

function ProtectedRoute({ children }: { children: (user: AuthUser) => React.ReactNode }) {
  const { data: user, isLoading, isError, refetch } = useAuthUser();

  if (isLoading) {
    return (
      <div className="min-h-dvh bg-ios-bg max-w-6xl mx-auto px-4 py-10">
        <StudyListSkeleton />
      </div>
    );
  }

  if (isError) {
    return (
      <div className="min-h-dvh bg-ios-bg max-w-lg mx-auto px-4 py-16">
        <ErrorState
          title="Tidak dapat terhubung ke server"
          message="Periksa koneksi atau status server lalu coba lagi."
          onRetry={() => void refetch()}
        />
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  return <>{children(user)}</>;
}

function StudyBuilderSwitch({ user }: { user: AuthUser }) {
  const { id: studyId = '' } = useParams();
  const queryClient = useQueryClient();
  const cachedTargetType = resolveCachedTargetType(queryClient, studyId);

  // Start loading the editor chunk in parallel with GET /api/studies/:id
  useEffect(() => {
    if (cachedTargetType === 'prototype') {
      void loadPrototypeBuilderPage();
    } else if (cachedTargetType === 'web') {
      void loadStudyBuilderPage();
    }
  }, [cachedTargetType]);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['study', studyId],
    queryFn: () => apiFetch<{ study: StudyDetail }>(`/api/studies/${studyId}`),
    enabled: Boolean(studyId),
  });

  if (isError) {
    return (
      <div className="min-h-dvh bg-ios-bg max-w-lg mx-auto px-4 py-16">
        <ErrorState
          title="Gagal memuat editor studi"
          message="Data studi tidak dapat diambil. Silakan coba lagi."
          onRetry={() => void refetch()}
        />
      </div>
    );
  }

  const effectiveTargetType = data?.study.targetType ?? cachedTargetType;
  if (isLoading && !effectiveTargetType) {
    return (
      <div className="min-h-dvh bg-ios-bg">
        <BuilderSkeleton />
      </div>
    );
  }

  if (effectiveTargetType === 'prototype') {
    return <PrototypeBuilderPage user={user} />;
  }
  return <StudyBuilderPage user={user} />;
}

export function App() {
  return (
    <BrowserRouter>
      <ScrollToTop />
      <ErrorBoundary fallbackTitle="Terjadi kesalahan pada aplikasi">
        <Suspense fallback={<RouteFallback />}>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
            <Route path="/t/:shortCode" element={<WelcomePage />} />
            <Route path="/t/:shortCode/prototype" element={<PrototypePlayerPage />} />
            <Route path="/t/:shortCode/survey" element={<PostSurveyPage />} />
            <Route path="/t/:shortCode/thanks" element={<ThankYouPage />} />
            <Route path="/r/:shareToken" element={<SharedReportPage />} />
            <Route
              path="/studies"
              element={<ProtectedRoute>{(user) => <StudyListPage user={user} />}</ProtectedRoute>}
            />
            <Route
              path="/studies/combined-report"
              element={
                <ProtectedRoute>{(user) => <CombinedReportPage user={user} />}</ProtectedRoute>
              }
            />
            <Route
              path="/studies/:id/edit"
              element={
                <ProtectedRoute>{(user) => <StudyBuilderSwitch user={user} />}</ProtectedRoute>
              }
            />
            <Route
              path="/studies/:id/analytics"
              element={
                <ProtectedRoute>{(user) => <StudyAnalyticsPage user={user} />}</ProtectedRoute>
              }
            />
            <Route
              path="/studies/:id/report-print"
              element={
                <ProtectedRoute>{(user) => <ReportPrintPage user={user} />}</ProtectedRoute>
              }
            />
            <Route
              path="/studies/:id/sessions/:sessionId"
              element={
                <ProtectedRoute>{(user) => <SessionReplayPage user={user} />}</ProtectedRoute>
              }
            />
            <Route path="/" element={<Navigate to="/studies" replace />} />
            <Route path="*" element={<Navigate to="/studies" replace />} />
          </Routes>
        </Suspense>
      </ErrorBoundary>
    </BrowserRouter>
  );
}
