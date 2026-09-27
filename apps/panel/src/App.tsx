import { Refine } from '@refinedev/core';
import routerProvider from '@refinedev/react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { CSSProperties } from 'react';
import { Navigate, Route, BrowserRouter as Router, Routes } from 'react-router';
import { Toaster } from 'sonner';
import { createAccessControlProvider } from './lib/access-control-provider.js';
import { createAuthProvider } from './lib/auth-provider.js';
import { dataProvider } from './lib/data-provider.js';
import { notificationProvider } from './lib/notification-provider.js';
import { liveProvider } from './lib/realtime.js';
import { AdminPage } from './routes/AdminPage.js';
import { DashboardPage } from './routes/DashboardPage.js';
import { ForgotPasswordPage } from './routes/ForgotPasswordPage.js';
import { LoginPage, RegisterPage } from './routes/LoginPage.js';
import { PlaceholderPage } from './routes/PlaceholderPage.js';
import { ProtectedLayout } from './routes/ProtectedLayout.js';
import { ResetPasswordPage } from './routes/ResetPasswordPage.js';
import { SettingsPage } from './routes/SettingsPage.js';
import { VerifyEmailPage } from './routes/VerifyEmailPage.js';

/**
 * Shell único do painel (seção 5.3A do plano): um app, um hostname, um
 * login; /admin/* vive dentro do mesmo shell, controlado por permissões
 * verificadas no servidor — a UI só espelha authorize() para não mostrar
 * botões inúteis (packages/domain/src/identity/permissions.ts).
 *
 * Um só QueryClient para o app inteiro: cache de `/me` compartilhado entre
 * providers do Refine (fora da árvore React) e os hooks das páginas.
 */
const queryClient = new QueryClient({
  defaultOptions: { queries: { refetchOnWindowFocus: false } },
});

const authProvider = createAuthProvider(queryClient);
const accessControlProvider = createAccessControlProvider(queryClient);

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <Router>
        <Refine
          authProvider={authProvider}
          accessControlProvider={accessControlProvider}
          dataProvider={dataProvider}
          liveProvider={liveProvider}
          notificationProvider={notificationProvider}
          routerProvider={routerProvider}
          options={{ disableTelemetry: true, liveMode: 'auto' }}
        >
          <Toaster
            theme="dark"
            position="top-right"
            duration={4000}
            style={{ '--width': '420px' } as CSSProperties}
          />
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
            <Route path="/verificar-email" element={<VerifyEmailPage />} />
            <Route path="/esqueci-senha" element={<ForgotPasswordPage />} />
            <Route path="/redefinir-senha" element={<ResetPasswordPage />} />
            <Route element={<ProtectedLayout />}>
              <Route path="/dashboard" element={<DashboardPage />} />
              <Route
                path="/transactions"
                element={
                  <PlaceholderPage
                    title="Transações"
                    description="Lista de transações entra em T11, depois do ledger (T07/T08)."
                  />
                }
              />
              <Route
                path="/wallet"
                element={
                  <PlaceholderPage
                    title="Financeiro"
                    description="Saldo e saques entram em T07/T08 (ledger, reserva e idempotência)."
                  />
                }
              />
              <Route path="/settings" element={<SettingsPage />} />
              <Route path="/admin" element={<AdminPage />} />
            </Route>
            <Route path="/" element={<Navigate to="/dashboard" replace />} />
            <Route path="*" element={<Navigate to="/dashboard" replace />} />
          </Routes>
        </Refine>
      </Router>
    </QueryClientProvider>
  );
}
