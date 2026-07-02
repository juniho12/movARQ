import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import type { ReactNode } from 'react';
import { useAuth } from './lib/auth';
import { useProfile } from './lib/useProfile';
import { FullScreenLoading } from './components/Loading';
import { AppLayout } from './components/AppLayout';
import Home from './pages/Home';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import NewVideo from './pages/NewVideo';
import JobView from './pages/JobView';
import Presentations from './pages/Presentations';
import PresentationsList from './pages/PresentationsList';
import Profile from './pages/Profile';
import Billing from './pages/Billing';
import Admin from './pages/Admin';
import Present from './pages/Present';
import PublicPresent from './pages/PublicPresent';

function RequireAuth({ children }: { children: ReactNode }) {
  const { session, loading } = useAuth();
  if (loading) return <FullScreenLoading />;
  if (!session) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

function RedirectIfAuthed({ children }: { children: ReactNode }) {
  const { session, loading } = useAuth();
  if (loading) return <FullScreenLoading />;
  if (session) return <Navigate to="/app" replace />;
  return <>{children}</>;
}

function RequireAdmin({ children }: { children: ReactNode }) {
  const { profile, loading } = useProfile();
  if (loading) return <FullScreenLoading />;
  if (profile?.role !== 'admin') return <Navigate to="/app" replace />;
  return <>{children}</>;
}

// Só o dono da conta (não membros convidados) acessa assinatura/time.
function RequireOwner({ children }: { children: ReactNode }) {
  const { profile, loading } = useProfile();
  if (loading) return <FullScreenLoading />;
  if (profile?.owner_id) return <Navigate to="/app" replace />;
  return <>{children}</>;
}

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        {/* Públicas */}
        <Route path="/p/:token" element={<PublicPresent />} />
        <Route
          path="/"
          element={
            <RedirectIfAuthed>
              <Home />
            </RedirectIfAuthed>
          }
        />
        <Route
          path="/login"
          element={
            <RedirectIfAuthed>
              <Login />
            </RedirectIfAuthed>
          }
        />

        {/* Modo apresentação — tela cheia, fora do shell */}
        <Route
          path="/app/present/:id"
          element={
            <RequireAuth>
              <Present />
            </RequireAuth>
          }
        />

        {/* App autenticado (shell com sidebar) */}
        <Route
          element={
            <RequireAuth>
              <AppLayout />
            </RequireAuth>
          }
        >
          <Route path="/app" element={<Dashboard />} />
          <Route path="/app/new" element={<NewVideo />} />
          <Route path="/app/job/:id" element={<JobView />} />
          <Route path="/app/presentations" element={<PresentationsList />} />
          <Route path="/app/presentations/new" element={<Presentations />} />
          <Route path="/app/profile" element={<Profile />} />
          <Route
            path="/app/billing"
            element={
              <RequireOwner>
                <Billing />
              </RequireOwner>
            }
          />
          <Route
            path="/app/admin"
            element={
              <RequireAdmin>
                <Admin />
              </RequireAdmin>
            }
          />
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
