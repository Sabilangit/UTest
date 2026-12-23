import { Suspense, lazy, useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ApiError, apiFetch, type AuthUser, type StudyDetail } from './api/client.js';
import { BuilderSkeleton, StudyListSkeleton } from './components/Skeletons.js';
import { ErrorBoundary, ErrorState } from './components/ui/index.js';

const LoginPage = lazy(() =>
  import('./pages/auth/LoginPage.js').then((m) => ({ default: m.LoginPage })),
);
const RegisterPage = lazy(() =>
  import('./pages/auth/RegisterPage.js').then((m) => ({ default: m.RegisterPage })),
);
const StudyListPage = lazy(() =>
  import('./pages/dashboard/StudyListPage.js').then((m) => ({ default: m.StudyListPage })),
);
const StudyBuilderPage = lazy(() =>
  import('./pages/dashboard/StudyBuilderPage.js').then((m) => ({ default: m.StudyBuilderPage })),
);
const StudyAnalyticsPage = lazy(() =>
  import('./pages/dashboard/StudyAnalyticsPage.js').then((m) => ({ default: m.StudyAnalyticsPage })),
);
const ReportPrintPage = lazy(() =>
  import('./pages/dashboard/ReportPrintPage.js').then((m) => ({ default: m.ReportPrintPage })),
);
const CombinedReportPage = lazy(() =>
  import('./pages/dashboard/CombinedReportPage.js').then((m) => ({
    default: m.CombinedReportPage,
  })),
);
const SessionReplayPage = lazy(() =>
  import('./pages/dashboard/SessionReplayPage.js').then((m) => ({ default: m.SessionReplayPage })),
);
const WelcomePage = lazy(() =>
  import('./pages/participant/WelcomePage.js').then((m) => ({ default: m.WelcomePage })),
);
const PostSurveyPage = lazy(() =>
  import('./pages/participant/PostSurveyPage.js').then((m) => ({ default: m.PostSurveyPage })),
);
const ThankYouPage = lazy(() =>
  import('./pages/participant/ThankYouPage.js').then((m) => ({ default: m.ThankYouPage })),
);
const PrototypeBuilderPage = lazy(() =>
  import('./features/prototype/PrototypeBuilderPage.js').then((m) => ({
    default: m.PrototypeBuilderPage,
  })),
);
const PrototypePlayerPage = lazy(() =>
  import('./features/prototype/PrototypePlayerPage.js').then((m) => ({
    default: m.PrototypePlayerPage,
  })),
);
const SharedReportPage = lazy(() =>
  import('./pages/public/SharedReportPage.js').then((m) => ({
    default: m.SharedReportPage,
  })),
);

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

  if (isLoading) {
    return (
      <div className="min-h-dvh bg-ios-bg">
        <BuilderSkeleton />
      </div>
    );
  }

  if (data?.study.targetType === 'prototype') {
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
