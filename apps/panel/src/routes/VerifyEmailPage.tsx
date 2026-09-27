import { useEffect, useState } from 'react';

/**
 * MAIL-01 (docs/plan.md): página intermediária pública entre o e-mail e o
 * endpoint real de verificação do Better Auth.
 *
 * Achado real (pesquisa MAIL de 26/09/2026, confirmado por incidente
 * documentado do próprio Supabase): o endpoint `/api/auth/verify-email` do
 * Better Auth verifica a conta E cria sessão num único GET, sem exigir
 * nenhuma ação do usuário. Scanners de e-mail corporativos (Microsoft Safe
 * Links e equivalentes) fazem esse GET automaticamente antes da entrega —
 * quem "verifica" a conta nesse caso é o scanner, não o usuário.
 *
 * A URL real do Better Auth nunca aparece na página nem em nenhuma
 * requisição de rede antes do clique: ela viaja inteira dentro do
 * fragmento da URL (depois do `#`), que o navegador NUNCA envia pro
 * servidor em request nenhum — só o JavaScript já carregado no navegador
 * do usuário consegue ler `location.hash`. Um scanner que só faz
 * requisições HTTP (sem executar JS de verdade) não tem como alcançar o
 * link real; um usuário de verdade só consome o token quando clica no
 * botão desta página.
 */
export function VerifyEmailPage() {
  const [state, setState] = useState<'ready' | 'invalid' | 'confirming'>('ready');
  const [targetUrl, setTargetUrl] = useState<string | null>(null);

  useEffect(() => {
    const hash = window.location.hash.startsWith('#')
      ? window.location.hash.slice(1)
      : window.location.hash;
    const params = new URLSearchParams(hash);
    const url = params.get('url');
    if (!url) {
      setState('invalid');
      return;
    }
    try {
      const parsed = new URL(url, window.location.origin);
      // Só aceita apontar pro próprio backend (mesma origem) — não vira um
      // redirecionador aberto para qualquer URL que alguém coloque no hash.
      if (parsed.origin !== window.location.origin) {
        setState('invalid');
        return;
      }
      setTargetUrl(parsed.toString());
    } catch {
      setState('invalid');
    }
  }, []);

  const handleConfirm = () => {
    if (!targetUrl) return;
    setState('confirming');
    window.location.assign(targetUrl);
  };

  return (
    <main
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: '#eef2fa',
        fontFamily:
          "'Inter',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif",
        padding: '24px',
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: 440,
          background: '#ffffff',
          borderRadius: 16,
          padding: '40px 36px',
          textAlign: 'center',
          boxShadow: '0 1px 3px rgba(11,16,32,0.08)',
        }}
      >
        <h1 style={{ margin: '0 0 12px', fontSize: 24, fontWeight: 800, color: '#0b1020' }}>
          Confirme seu e-mail
        </h1>

        {state !== 'invalid' && (
          <>
            <p style={{ margin: '0 0 28px', fontSize: 15, lineHeight: 1.6, color: '#4c4e79' }}>
              Clique no botão abaixo para confirmar seu cadastro na Titans Hub.
            </p>
            <button
              type="button"
              onClick={handleConfirm}
              disabled={!targetUrl || state === 'confirming'}
              style={{
                width: '100%',
                padding: '16px 28px',
                fontSize: 16,
                fontWeight: 700,
                color: '#ffffff',
                background: '#4527e8',
                border: 'none',
                borderRadius: 8,
                cursor: targetUrl ? 'pointer' : 'default',
                opacity: targetUrl ? 1 : 0.6,
              }}
            >
              {state === 'confirming' ? 'Confirmando…' : 'Confirmar meu e-mail →'}
            </button>
          </>
        )}

        {state === 'invalid' && (
          <p style={{ margin: 0, fontSize: 15, lineHeight: 1.6, color: '#4c4e79' }}>
            Este link de confirmação é inválido ou está incompleto. Solicite um novo e-mail de
            verificação a partir da tela de cadastro.
          </p>
        )}
      </div>
    </main>
  );
}
