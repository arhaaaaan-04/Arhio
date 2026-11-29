import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { useEffect } from 'react';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import { AppLayout } from '@/components/Navigation';
import { Footer } from '@/components/Footer';
import { AuthPage } from '@/pages/AuthPage';
import { ForgotPasswordPage } from '@/pages/ForgotPasswordPage';
import { ResetPasswordPage } from '@/pages/ResetPasswordPage';
import { HomePage } from '@/pages/HomePage';
import { CreatePage } from '@/pages/CreatePage';
import { SearchPage } from '@/pages/SearchPage';
import { ActivityPage } from '@/pages/ActivityPage';
import { ProfilePage } from '@/pages/ProfilePage';
import { AboutPage } from '@/pages/AboutPage';
import { ChatsPage } from '@/pages/ChatsPage';
import { SettingsPage, AppLockGate } from '@/pages/SettingsPage';
import { ContactPage } from '@/pages/ContactPage';
import { subscribeToArhioNotifications } from '@/lib/notificationService';

function LogoutRedirect() {
  const { session, loading } = useAuth();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-white">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-neutral-200 border-t-emerald-500" />
      </div>
    );
  }

  if (session) {
    return <Navigate to="/" replace />;
  }

  return <AuthPage />;
}

function NotificationListener() {
  const { user } = useAuth();

  useEffect(() => {
    if (!user || localStorage.getItem('arhio.notifications.enabled') === 'false') return;
    const channel = subscribeToArhioNotifications(user.id);
    return () => {
      void channel.then((c) => supabaseCleanup(c));
    };
  }, [user]);

  return null;
}

function supabaseCleanup(channelPromise: any) {
  // The subscription is cleaned up by the notification service when available.
  // Kept intentionally small so this listener never blocks app startup.
}

function AppRoutes() {
  return (
    <Routes>
      <Route path="/auth" element={<LogoutRedirect />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      <Route path="/about" element={<AboutPage />} />
      <Route
        path="/"
        element={
          <ProtectedRoute>
            <AppLayout>
              <HomePage />
              <div className="mt-12"><Footer /></div>
            </AppLayout>
          </ProtectedRoute>
        }
      />
      <Route path="/create" element={<ProtectedRoute><AppLayout><CreatePage /></AppLayout></ProtectedRoute>} />
      <Route path="/search" element={<ProtectedRoute><AppLayout><SearchPage /></AppLayout></ProtectedRoute>} />
      <Route path="/activity" element={<ProtectedRoute><AppLayout><ActivityPage /></AppLayout></ProtectedRoute>} />
      <Route path="/chats" element={<ProtectedRoute><AppLayout><ChatsPage /></AppLayout></ProtectedRoute>} />
      <Route path="/chats/:conversationId" element={<ProtectedRoute><AppLayout><ChatsPage /></AppLayout></ProtectedRoute>} />
      <Route path="/profile" element={<ProtectedRoute><AppLayout><ProfilePage /></AppLayout></ProtectedRoute>} />
      <Route path="/settings" element={<ProtectedRoute><AppLayout><SettingsPage /></AppLayout></ProtectedRoute>} />
      <Route path="/contact" element={<ProtectedRoute><AppLayout><ContactPage /></AppLayout></ProtectedRoute>} />
      <Route path="/u/:username" element={<ProtectedRoute><AppLayout><ProfilePage /></AppLayout></ProtectedRoute>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <AppLockGate>
          <NotificationListener />
          <AppRoutes />
        </AppLockGate>
      </BrowserRouter>
    </AuthProvider>
  );
}

export default App;
