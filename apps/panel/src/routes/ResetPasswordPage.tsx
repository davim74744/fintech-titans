import { type CSSProperties, type FormEvent, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { apiFetch } from '../lib/api.js';

/**
 * MAIL-03 (docs/plan.md): página que o Better Auth abre depois do GET de
 * validação (`/reset-password/:token?callbackURL=...`, ver auth-config.ts) —
 * chega aqui com `?token=...` (token válido) ou `?error=INVALID_TOKEN`
 * (inválido/expirado/ausente). Sem o truque de fragmento usado em
 * VerifyEmailPage.tsx: o GET que trouxe até aqui só CONFERE o token (sem
 * consumir nada), então não existe risco de um scanner de e-mail "gastar"
 * o token antes da pessoa clicar em nada.
 *
 * Quem de fato consome o token é o POST disparado no submit deste form
 * (`/api/auth/reset-password`) — uso único, atômico (MAIL-02, GETDEL no
 * Redis).
 */
export function ResetPasswordPage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token');
  const hasInvalidLink = !token || searchParams.has('error');

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [phase, setPhase] = useState<'idle' | 'pending' | 'done' | 'error'>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (password !== confirmPassword) {
      setPhase('error');
      setErrorMessage('As senhas não coincidem.');
      return;
    }
    setPhase('pending');
    setErrorMessage(null);
    try {
      await apiFetch('/api/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ newPassword: password, token }),
      });
      setPhase('done');
    } catch (error) {
      setPhase('error');
      setErrorMessage(
        error instanceof Error ? error.message : 'Não foi possível redefinir sua senha.',
      );
    }
  }

  return (
    <main style={pageStyle}>
      <div style={cardStyle}>
        <h1 style={titleStyle}>Redefinir senha</h1>

        {hasInvalidLink ? (
          <>
            <p style={textStyle}>
              Este link de recuperação é inválido ou expirou. Solicite um novo.
            </p>
            <Link to="/esqueci-senha" style={linkStyle}>
              Solicitar novo link →
            </Link>
          </>
        ) : phase === 'done' ? (
          <>
            <p style={textStyle}>
              Sua senha foi redefinida com sucesso. Todas as sessões anteriores foram encerradas por
              segurança.
            </p>
            <Link to="/login" style={linkStyle}>
              Ir para o login →
            </Link>
          </>
        ) : (
          <form onSubmit={onSubmit}>
            <p style={textStyle}>Escolha uma nova senha para sua conta Titans Hub.</p>
            <input
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              placeholder="Nova senha"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              style={inputStyle}
            />
            <input
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              placeholder="Confirme a nova senha"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              style={inputStyle}
            />
            {phase === 'error' && errorMessage && (
              <p style={{ ...textStyle, color: '#ef4444', fontSize: 14 }}>{errorMessage}</p>
            )}
            <button type="submit" disabled={phase === 'pending'} style={buttonStyle}>
              {phase === 'pending' ? 'Salvando…' : 'Redefinir minha senha'}
            </button>
          </form>
        )}
      </div>
    </main>
  );
}

const pageStyle: CSSProperties = {
  minHeight: '100vh',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  background: '#eef2fa',
  fontFamily:
    "'Inter',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif",
  padding: '24px',
};

const cardStyle: CSSProperties = {
  width: '100%',
  maxWidth: 440,
  background: '#ffffff',
  borderRadius: 16,
  padding: '40px 36px',
  textAlign: 'center',
  boxShadow: '0 1px 3px rgba(11,16,32,0.08)',
};

const titleStyle: CSSProperties = {
  margin: '0 0 12px',
  fontSize: 24,
  fontWeight: 800,
  color: '#0b1020',
};

const textStyle: CSSProperties = {
  margin: '0 0 24px',
  fontSize: 15,
  lineHeight: 1.6,
  color: '#4c4e79',
};

const inputStyle: CSSProperties = {
  width: '100%',
  boxSizing: 'border-box',
  padding: '14px 16px',
  fontSize: 15,
  border: '1px solid #d8dce8',
  borderRadius: 8,
  marginBottom: 20,
  // Sem isto, o Chrome aplica o color-scheme dark do SO/navegador a
  // inputs nativos (fundo quase preto, placeholder ilegível) mesmo com o
  // resto da página em tema claro — achado real (teste ao vivo no
  // sandbox, VerifyEmailPage.tsx nunca teve input pra isso aparecer).
  colorScheme: 'light',
  background: '#ffffff',
  color: '#0b1020',
};

const buttonStyle: CSSProperties = {
  width: '100%',
  padding: '16px 28px',
  fontSize: 16,
  fontWeight: 700,
  color: '#ffffff',
  background: '#4527e8',
  border: 'none',
  borderRadius: 8,
  cursor: 'pointer',
};

const linkStyle: CSSProperties = {
  display: 'inline-block',
  marginTop: 24,
  fontSize: 14,
  color: '#4527e8',
  fontWeight: 600,
  textDecoration: 'none',
};
