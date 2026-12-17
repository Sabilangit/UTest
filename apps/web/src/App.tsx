import { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { apiFetch, type AuthUser, type StudyDetail } from './api/client.js';
import { LoginPage } from './pages/auth/LoginPage.js';
import { RegisterPage } from './pages/auth/RegisterPage.js';
import { StudyListPage } from './pages/dashboard/StudyListPage.js';
import { StudyBuilderPage } from './pages/dashboard/StudyBuilderPage.js';
import { StudyAnalyticsPage } from './pages/dashboard/StudyAnalyticsPage.js';
import { ReportPrintPage } from './pages/dashboard/ReportPrintPage.js';
import { SessionReplayPage } from './pages/dashboard/SessionReplayPage.js';
import { WelcomePage } from './pages/participant/WelcomePage.js';
import { PostSurveyPage } from './pages/participant/PostSurveyPage.js';
import { ThankYouPage } from './pages/participant/ThankYouPage.js';
import { PrototypeBuilderPage } from './features/prototype/PrototypeBuilderPage.js';
import { PrototypePlayerPage } from './features/prototype/PrototypePlayerPage.js';
import { BuilderSkeleton, StudyListSkeleton } from './components/Skeletons.js';

function useAuthUser() {
  return useQuery({
    queryKey: ['auth', 'me'],
    queryFn: async () => {
      try {
        const res = await apiFetch<{ user: AuthUser }>('/api/auth/me');
        return res.user;
      } catch {
        return null;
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

function ProtectedRoute({ children }: { children: (user: AuthUser) => React.ReactNode }) {
  const { data: user, isLoading } = useAuthUser();

  if (isLoading) {
    return (
      <div className="min-h-dvh bg-zinc-50 max-w-6xl mx-auto px-4 py-10">
        <StudyListSkeleton />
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
  const { data, isLoading } = useQuery({
    queryKey: ['study', studyId],
    queryFn: () => apiFetch<{ study: StudyDetail }>(`/api/studies/${studyId}`),
    enabled: Boolean(studyId),
  });

  if (isLoading) {
    return (
      <div className="min-h-dvh bg-zinc-50">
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
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/t/:shortCode" element={<WelcomePage />} />
        <Route path="/t/:shortCode/prototype" element={<PrototypePlayerPage />} />
        <Route path="/t/:shortCode/survey" element={<PostSurveyPage />} />
        <Route path="/t/:shortCode/thanks" element={<ThankYouPage />} />
        <Route
          path="/studies"
          element={<ProtectedRoute>{(user) => <StudyListPage user={user} />}</ProtectedRoute>}
        />
        <Route
          path="/studies/:id/edit"
          element={<ProtectedRoute>{(user) => <StudyBuilderSwitch user={user} />}</ProtectedRoute>}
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
    </BrowserRouter>
  );
}
