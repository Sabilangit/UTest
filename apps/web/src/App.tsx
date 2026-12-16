import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { apiFetch, type AuthUser } from './api/client.js';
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
import { StudyListSkeleton } from './components/Skeletons.js';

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

function ProtectedRoute({ children }: { children: (user: AuthUser) => React.ReactNode }) {
  const { data: user, isLoading } = useAuthUser();

  if (isLoading) {
    return (
      <div className="min-h-screen bg-zinc-50 max-w-6xl mx-auto px-4 py-10">
        <StudyListSkeleton />
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  return <>{children(user)}</>;
}

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/t/:shortCode" element={<WelcomePage />} />
        <Route path="/t/:shortCode/survey" element={<PostSurveyPage />} />
        <Route path="/t/:shortCode/thanks" element={<ThankYouPage />} />
        <Route
          path="/studies"
          element={<ProtectedRoute>{(user) => <StudyListPage user={user} />}</ProtectedRoute>}
        />
        <Route
          path="/studies/:id/edit"
          element={<ProtectedRoute>{(user) => <StudyBuilderPage user={user} />}</ProtectedRoute>}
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
