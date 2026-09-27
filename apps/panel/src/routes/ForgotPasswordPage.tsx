import { type CSSProperties, type FormEvent, useState } from 'react';
import { Link } from 'react-router';
import { apiFetch } from '../lib/api.js';

/**
 * MAIL-03 (docs/plan.md): pedido de recuperação de senha (dispara o
 * `sendResetPassword` de auth-config.ts). Mensagem de sucesso é sempre a
 * mesma, exista ou não a conta — o próprio `/request-password-reset` do
 * Better Auth já responde igual nos dois casos (mesmo raciocínio de "sem
 * usuário enumerável" do login, ver auth-provider.ts).
 */
export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [phase, setPhase] = useState<'idle' | 'pending' | 'sent' | 'error'>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setPhase('pending');
    setErrorMessage(null);
    try {
      await apiFetch('/api/auth/request-password-reset', {
        method: 'POST',
        body: JSON.stringify({
          email,
          redirectTo: `${window.location.origin}/redefinir-senha`,
        }),
      });
      setPhase('sent');
    } catch (error) {
      setPhase('error');
      setErrorMessage(error instanceof Error ? error.message : 'Erro ao solicitar recuperação.');
    }
  }

  return (
    <main style={pageStyle}>
      <div style={cardStyle}>
        <h1 style={titleStyle}>Esqueci minha senha</h1>

        {phase === 'sent' ? (
          <p style={textStyle}>
            Se este e-mail existir na nossa base, você vai receber um link para redefinir sua senha
            em instantes. Confira também a caixa de spam.
          </p>
        ) : (
          <form onSubmit={onSubmit}>
            <p style={textStyle}>
              Digite o e-mail da sua conta Titans Hub. Vamos te enviar um link para criar uma senha
              nova.
            </p>
            <input
              type="email"
              required
              autoComplete="username"
              placeholder="Seu e-mail"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              style={inputStyle}
            />
            {phase === 'error' && errorMessage && (
              <p style={{ ...textStyle, color: '#ef4444', fontSize: 14 }}>{errorMessage}</p>
            )}
            <button type="submit" disabled={phase === 'pending'} style={buttonStyle}>
              {phase === 'pending' ? 'Enviando…' : 'Enviar link de recuperação'}
            </button>
          </form>
        )}

        <Link to="/login" style={linkStyle}>
          ← Voltar para o login
        </Link>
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
