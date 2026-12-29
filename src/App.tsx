import React, { useState } from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import { Toaster as SonnerToaster } from 'sonner';
import Sidebar from './components/Sidebar';
import { Suspense } from 'react';
import { SkeletonPage as SkeletonLoader } from './components/SkeletonLoader';

const Dashboard = React.lazy(() => import('./pages/Dashboard'));
const CRM = React.lazy(() => import('./pages/CRM'));
const SiteBills = React.lazy(() => import('./pages/SiteBills'));
const Tasks = React.lazy(() => import('./pages/Tasks'));
const Conversations = React.lazy(() => import('./pages/Conversations'));
const Reports = React.lazy(() => import('./pages/Reports'));
const Proposals = React.lazy(() => import('./pages/Proposals'));
const ProposalEditorPage = React.lazy(() => import('./pages/ProposalEditorPage'));
const PublicProposal = React.lazy(() => import('./pages/PublicProposal'));
const PublicCapture = React.lazy(() => import('./pages/PublicCapture'));
const BioLanding = React.lazy(() => import('./pages/BioLanding'));
const Anamnese = React.lazy(() => import('./pages/Anamnese'));
const Tools = React.lazy(() => import('./pages/Tools'));
const Engineering = React.lazy(() => import('./pages/Engineering'));
const Financial = React.lazy(() => import('./pages/Financial'));
const Prospeccao = React.lazy(() => import('./pages/Prospeccao'));
const TicketAdmin = React.lazy(() => import('./pages/TicketAdmin'));
const Maintenance = React.lazy(() => import('./pages/Maintenance'));
const UtilityRobot = React.lazy(() => import('./pages/UtilityRobot'));
const PriceList = React.lazy(() => import('./pages/PriceList'));
const Ranking = React.lazy(() => import('./pages/Ranking'));
const PortalDashboard = React.lazy(() => import('./pages/portal/PortalDashboard'));
const PortalTickets = React.lazy(() => import('./pages/portal/PortalTickets'));
const PortalTracking = React.lazy(() => import('./pages/portal/PortalTracking'));
const PortalPayments = React.lazy(() => import('./pages/portal/PortalPayments'));
const PortalEcommerce = React.lazy(() => import('./pages/portal/PortalEcommerce'));
const ClientLoginScreen = React.lazy(() => import('./pages/auth/ClientLoginScreen'));
const PublicDocumentSign = React.lazy(() => import('./pages/PublicDocumentSign'));
const QuickQuoteStudio = React.lazy(() => import('./pages/QuickQuoteStudio'));
const TeamManagement = React.lazy(() => import('./pages/TeamManagement'));
const Receipts = React.lazy(() => import('./pages/Receipts'));
const Contracts = React.lazy(() => import('./pages/Contracts'));
const SocialStudio = React.lazy(() => import('./pages/SocialStudio'));
import { AppProvider, useApp } from './contexts/AppContext';
import { Menu, Zap } from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LoginScreen } from './pages/auth/LoginScreen';
import { NewPasswordScreen } from './pages/auth/NewPasswordScreen';
import { motion } from 'framer-motion';

// Só fade de entrada: o slide lateral + AnimatePresence mode="wait" estouravam a largura e atrasavam cada troca de tela no celular.
const pageTransition = { initial: { opacity: 0 }, animate: { opacity: 1 }, transition: { duration: 0.15 } };

// No celular a página cresce com o conteúdo, para o espaço da barra de baixo valer no fim da rolagem.
// `fill`: telas que rolam por dentro e precisam da altura exata.
const PageWrapper: React.FC<{ children: React.ReactNode; fill?: boolean }> = ({ children, fill }) => (
  <motion.div {...pageTransition} className={fill ? "h-full" : "h-full max-lg:h-auto max-lg:min-h-full"}>
    {/* Isola o crash na página: sidebar/portal continuam navegáveis (Routes remonta por pathname) */}
    <ErrorBoundary>{children}</ErrorBoundary>
  </motion.div>
);


const MainLayout: React.FC = () => {
  const { user, isRecoveryMode } = useApp();
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const location = useLocation();

  if (isRecoveryMode) return <NewPasswordScreen />;
  if (!user) return <LoginScreen />;

  return (
    <div className="min-h-[100dvh] bg-quark-bg text-slate-200 font-sans selection:bg-lime-500/30 overflow-hidden">
      <Sidebar
        isOpen={isSidebarOpen}
        onClose={() => setIsSidebarOpen(false)}
      />

      {/* Mobile Header */}
      <div className="lg:hidden fixed top-0 left-0 right-0 h-[calc(3.5rem+env(safe-area-inset-top))] pt-[env(safe-area-inset-top)] glass-panel border-b border-white/10 z-30 flex items-center justify-between px-4">
        <div className="flex items-center gap-2">
          <Zap size={18} className="text-lime-500" />
          <span className="font-display font-bold text-white text-lg">Quark<span className="text-lime-400">.</span></span>
        </div>
        <button onClick={() => setIsSidebarOpen(true)} aria-label="Abrir menu" className="grid h-11 w-11 place-items-center text-white bg-white/5 rounded-lg active:scale-90 transition-transform">
          <Menu size={22} />
        </button>
      </div>

      <main className="app-main lg:ml-72 p-4 pt-[calc(72px+env(safe-area-inset-top))] pb-[calc(6rem+env(safe-area-inset-bottom))] lg:pb-10 lg:pt-10 lg:p-10 relative z-10 h-[100dvh] overflow-y-auto overflow-x-hidden overscroll-contain custom-scrollbar">
        <Suspense fallback={<SkeletonLoader />}>
          <Routes location={location} key={location.pathname}>
            {/* Core 11 Routes */}
            <Route path="/" element={<PageWrapper><Dashboard /></PageWrapper>} />
            <Route path="/crm" element={<PageWrapper><CRM /></PageWrapper>} />
            <Route path="/faturas-site" element={<PageWrapper><SiteBills /></PageWrapper>} />
            <Route path="/conversations" element={<PageWrapper><Conversations /></PageWrapper>} />
            <Route path="/propostas" element={<PageWrapper><Proposals /></PageWrapper>} />
            <Route path="/propostas/nova" element={<PageWrapper><ProposalEditorPage /></PageWrapper>} />
            <Route path="/propostas/:id" element={<PageWrapper><ProposalEditorPage /></PageWrapper>} />
            <Route path="/contratos" element={<PageWrapper><Contracts /></PageWrapper>} />
            <Route path="/engineering" element={<PageWrapper fill><Engineering /></PageWrapper>} />
            <Route path="/tasks" element={<PageWrapper><Tasks /></PageWrapper>} />
            <Route path="/maintenance" element={<PageWrapper><Maintenance /></PageWrapper>} />
            <Route path="/financeiro" element={<PageWrapper><Financial /></PageWrapper>} />
            <Route path="/reports" element={<PageWrapper><Reports /></PageWrapper>} />
            <Route path="/tickets" element={<PageWrapper><TicketAdmin /></PageWrapper>} />

            {/* Redirecionamentos Transparentes (Fusão e Descontinuação de Abas) */}
            <Route path="/calculator" element={<Navigate to="/propostas/nova" replace />} />
            <Route path="/clientes" element={<Navigate to="/crm" replace />} />
            <Route path="/intelligence" element={<Navigate to="/reports" replace />} />
            <Route path="/maintenance-alerts" element={<Navigate to="/maintenance" replace />} />
            <Route path="/ecommerce" element={<Navigate to="/price-list" replace />} />
            <Route path="/products" element={<Navigate to="/price-list" replace />} />
            <Route path="/proposals" element={<Navigate to="/propostas" replace />} />
            <Route path="/follow-up" element={<Navigate to="/engineering" replace />} />

            {/* Módulos Secundários (Acessíveis diretamente por link/modal, sem poluir a barra lateral) */}
            <Route path="/ranking" element={<PageWrapper><Ranking /></PageWrapper>} />
            <Route path="/orcamento-rapido" element={<PageWrapper><QuickQuoteStudio /></PageWrapper>} />
            <Route path="/equipe" element={<PageWrapper><TeamManagement /></PageWrapper>} />
            <Route path="/price-list" element={<PageWrapper><PriceList /></PageWrapper>} />
            <Route path="/recibos" element={<PageWrapper><Receipts /></PageWrapper>} />
            <Route path="/ferramentas" element={<PageWrapper><Tools /></PageWrapper>} />
            <Route path="/prospeccao" element={<PageWrapper><Prospeccao /></PageWrapper>} />
            <Route path="/social-studio" element={<PageWrapper><SocialStudio /></PageWrapper>} />
            <Route path="/utility-robot" element={<PageWrapper><UtilityRobot /></PageWrapper>} />

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </main>

      {/* Mobile Bottom Navigation */}
    </div>
  );
};

import { PortalProvider, usePortal } from './contexts/PortalContext';
import PortalNavigation from './components/PortalNavigation';

const PortalProtectedRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAuthenticated, isLoading } = usePortal();
  if (isLoading) return <SkeletonLoader />;
  if (!isAuthenticated) return <Navigate to="/portal/login" replace />;
  return <>{children}</>;
};

const PortalLayout: React.FC = () => {
  const location = useLocation();
  return (
    <div className="min-h-[100dvh] bg-quark-bg text-slate-200 font-sans selection:bg-lime-500/30 overflow-hidden flex flex-col">
      <PortalNavigation />
      <main className="flex-1 pb-[calc(5rem+env(safe-area-inset-bottom))] md:pb-0 overflow-y-auto overflow-x-hidden custom-scrollbar">
        <Suspense fallback={<SkeletonLoader />}>
          <PortalProtectedRoute>
            <Routes location={location} key={location.pathname}>
              <Route path="/" element={<PageWrapper><PortalDashboard /></PageWrapper>} />
              <Route path="/tickets" element={<PageWrapper><PortalTickets /></PageWrapper>} />
              <Route path="/tracking" element={<PageWrapper><PortalTracking /></PageWrapper>} />
              <Route path="/payments" element={<PageWrapper><PortalPayments /></PageWrapper>} />
              <Route path="/shop" element={<PageWrapper><PortalEcommerce /></PageWrapper>} />
            </Routes>
          </PortalProtectedRoute>
        </Suspense>
      </main>
    </div>
  );
};

const App: React.FC = () => {
  return (
    <ErrorBoundary>
      <Toaster 
        position="bottom-right"
        toastOptions={{
          style: {
            background: '#09090b',
            color: '#fff',
            border: '1px solid rgba(255,255,255,0.1)'
          }
        }}
      />
      <SonnerToaster theme="dark" position="bottom-right" richColors />
      <Routes>
        <Route path="/portal/*" element={
          <PortalProvider>
            <Routes>
              <Route path="login" element={<Suspense fallback={<SkeletonLoader />}><ClientLoginScreen /></Suspense>} />
              <Route path="*" element={<PortalLayout />} />
            </Routes>
          </PortalProvider>
        } />
        <Route path="/p" element={
          <Suspense fallback={<SkeletonLoader />}>
            <PublicProposal />
          </Suspense>
        } />
        <Route path="/p/:token" element={
          <Suspense fallback={<SkeletonLoader />}>
            <PublicProposal />
          </Suspense>
        } />
        <Route path="/assinar/:token" element={
          <Suspense fallback={<SkeletonLoader />}>
            <PublicDocumentSign />
          </Suspense>
        } />
        <Route path="/bio" element={
          <Suspense fallback={<div className="min-h-dvh bg-[#07060D]" />}>
            <BioLanding />
          </Suspense>
        } />
        <Route path="/anamnese" element={
          <Suspense fallback={<div className="min-h-dvh bg-[#07060D]" />}>
            <Anamnese />
          </Suspense>
        } />
        <Route path="/captura" element={
          <Suspense fallback={<SkeletonLoader />}>
            <PublicCapture />
          </Suspense>
        } />
        <Route path="*" element={
          <AppProvider>
            <MainLayout />
          </AppProvider>
        } />
      </Routes>
    </ErrorBoundary>
  );
};

export default App;