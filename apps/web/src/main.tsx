import { ImpersonationBar } from './components/ImpersonationBar';
import { useAppConfig } from './lib/appConfig';
import { VerifyPhonePage } from './pages/VerifyPhone';
import OnboardingPage from './pages/Onboarding';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { Layout } from './components/Layout';
import { UpsellProvider } from './components/upsell/Upsell';
import { AuthProvider, useAuth } from './lib/auth';
import { ThemeProvider } from './lib/theme';
import './index.css';
import DashboardPage from './pages/Dashboard';
import { LoginPage, RegisterPage } from './pages/Auth';
import LandingPage from './pages/Landing';
import GuidePage from './pages/Guide';
import { ForgotPasswordPage, ResetPasswordPage, VerifyEmailPage, VerifyEmailPending } from './pages/EmailFlows';

// editor de código é pesado: carrega sob demanda
const FlowsPage = lazy(() => import('./pages/Flows'));
const PlansPage = lazy(() => import('./pages/Plans'));
const InvoicePage = lazy(() => import('./pages/Invoice'));
const SubmissionsPage = lazy(() => import('./pages/Submissions'));
const SettingsPage = lazy(() => import('./pages/Settings'));
const InboxPage = lazy(() => import('./pages/Inbox'));
const ConnectionsPage = lazy(() => import('./pages/Connections'));
const CatalogPage = lazy(() => import('./pages/Catalog'));
const AgendaPage = lazy(() => import('./pages/Agenda'));
const AdminPage = lazy(() => import('./pages/Admin'));
const AdminTenantPage = lazy(() => import('./pages/AdminTenant'));

const qc = new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false, retry: 1, staleTime: 10_000 } } });

/** páginas abertas para quem ainda não entrou */
const PUBLIC_PATHS = ['/', '/como-usar'];

/**
 * Decide o que mostrar:
 *  - visitante: página de apresentação e guia; o resto pede login
 *  - conta nova em teste grátis: confirmar o número de WhatsApp (código no WhatsApp ou SMS)
 *  - primeiro acesso de quem manda na conta: o assistente (/comecar), que configura a empresa e testa o robô
 *  - primeiro acesso dos outros (atendentes): o "Como usar", até a pessoa concluir
 *  - demais: o painel
 */
function Shell() {
  const { user, tenant, loading, impersonatedBy } = useAuth();
  const { pathname } = useLocation();
  const config = useAppConfig();
  if (loading) return <div className="grid h-full place-items-center text-zinc-400">Carregando…</div>;
  if (!user) return PUBLIC_PATHS.includes(pathname) ? <Outlet /> : <Navigate to="/login" replace />;
  // Admin do SaaS dentro da conta de um cliente: vai direto ao painel, sem as etapas de primeiro acesso dele
  if (impersonatedBy) {
    return (
      <div className="flex h-full flex-col">
        <ImpersonationBar />
        <div className="min-h-0 flex-1 overflow-auto">
          {pathname === '/comecar' ? (
            <OnboardingPage />
          ) : (
            <UpsellProvider>
              <Layout />
            </UpsellProvider>
          )}
        </div>
      </div>
    );
  }
  // e-mail ainda não confirmado: nada do painel funciona até confirmar
  if (!user.emailVerifiedAt) return <VerifyEmailPending />;
  // teste grátis: quem manda na conta confirma o WhatsApp (um teste grátis por número)
  if (config.isLoading) return <div className="grid h-full place-items-center text-zinc-400">Carregando…</div>;
  if (config.data?.verifyPhone && !tenant?.phoneVerifiedAt && (user.role === 'owner' || user.role === 'admin') && pathname !== '/como-usar') return <VerifyPhonePage />;
  if (!user.guideSeenAt) {
    const canSetup = (user.role === 'owner' || user.role === 'admin') && !tenant?.settings.setupDone;
    if (pathname === '/comecar' && canSetup) return <OnboardingPage />;
    if (pathname !== '/como-usar') return <Navigate to={canSetup ? '/comecar' : '/como-usar'} replace />;
  }
  // o assistente também fica disponível depois (ex.: pelo "Primeiros passos" da tela inicial), sem o menu em volta
  if (pathname === '/comecar') return <OnboardingPage />;
  return (
    <UpsellProvider>
      <Layout />
    </UpsellProvider>
  );
}

function Home() {
  const { user } = useAuth();
  return user ? <DashboardPage /> : <LandingPage />;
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
            <Route path="/esqueci-senha" element={<PublicOnly><ForgotPasswordPage /></PublicOnly>} />
            <Route path="/redefinir-senha" element={<ResetPasswordPage />} />
            <Route path="/verificar-email" element={<VerifyEmailPage />} />
            <Route element={<Shell />}>
              <Route index element={<Home />} />
              <Route path="como-usar" element={<GuidePage />} />
              <Route path="comecar" element={null} />
              <Route path="inbox" element={<InboxPage />} />
              <Route path="agenda" element={<AgendaPage />} />
              <Route path="connections" element={<ConnectionsPage />} />
              <Route path="flows" element={<Suspense fallback={<div className="text-zinc-400">Carregando editor…</div>}><FlowsPage /></Suspense>} />
              <Route path="catalog" element={<CatalogPage />} />
              <Route path="submissions" element={<SubmissionsPage />} />
              <Route path="settings" element={<SettingsPage />} />
              <Route path="planos" element={<PlansPage />} />
              <Route path="planos/fatura/:id" element={<InvoicePage />} />
              <Route path="admin" element={<AdminPage />} />
              <Route path="admin/empresas/:id" element={<AdminTenantPage />} />
            </Route>
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </QueryClientProvider>
    </ThemeProvider>
  </StrictMode>,
);
