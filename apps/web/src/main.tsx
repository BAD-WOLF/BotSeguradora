import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { AuthProvider, useAuth } from './lib/auth';
import { ThemeProvider } from './lib/theme';
import './index.css';
import AdminPage from './pages/Admin';
import AgendaPage from './pages/Agenda';
import CatalogPage from './pages/Catalog';
import ConnectionsPage from './pages/Connections';
import DashboardPage from './pages/Dashboard';
import InboxPage from './pages/Inbox';
import { LoginPage, RegisterPage } from './pages/Auth';
import SettingsPage from './pages/Settings';
import SubmissionsPage from './pages/Submissions';

// editor de código é pesado: carrega sob demanda
const FlowsPage = lazy(() => import('./pages/Flows'));

const qc = new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false, retry: 1, staleTime: 10_000 } } });

function Guard() {
  const { user, loading } = useAuth();
  if (loading) return <div className="grid h-full place-items-center text-zinc-400">Carregando…</div>;
  if (!user) return <Navigate to="/login" replace />;
  return <Layout />;
}

function PublicOnly({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return null;
  return user ? <Navigate to="/" replace /> : <>{children}</>;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ThemeProvider>
    <QueryClientProvider client={qc}>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/login" element={<PublicOnly><LoginPage /></PublicOnly>} />
            <Route path="/register" element={<PublicOnly><RegisterPage /></PublicOnly>} />
            <Route element={<Guard />}>
              <Route index element={<DashboardPage />} />
              <Route path="inbox" element={<InboxPage />} />
              <Route path="agenda" element={<AgendaPage />} />
              <Route path="connections" element={<ConnectionsPage />} />
              <Route path="flows" element={<Suspense fallback={<div className="text-zinc-400">Carregando editor…</div>}><FlowsPage /></Suspense>} />
              <Route path="catalog" element={<CatalogPage />} />
              <Route path="submissions" element={<SubmissionsPage />} />
              <Route path="settings" element={<SettingsPage />} />
              <Route path="admin" element={<AdminPage />} />
            </Route>
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </QueryClientProvider>
    </ThemeProvider>
  </StrictMode>,
);
