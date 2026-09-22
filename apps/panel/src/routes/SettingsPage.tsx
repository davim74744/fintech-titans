import { Button, PageHeader, StatusBadge } from '@fintech-titans/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FingerprintPattern } from 'lucide-react';
import QRCode from 'qrcode';
import { type FormEvent, useEffect, useState } from 'react';
import { ApiError, apiFetch } from '../lib/api.js';
import { meQueryOptions, useMe } from '../lib/me.js';
import { passkeyErrorCode, passkeyErrorMessage, passkeySupported } from '../lib/passkey-errors.js';
import { elevateSecurity } from '../lib/security-elevation.js';

/**
 * "Equipe/segurança" (seção 5.3 do plano) — por ora só o pedaço de MFA da
 * própria conta. Backend já pronto desde T04 (two-factor plugin em
 * apps/api/src/auth/auth-config.ts); isto era a peça que faltava (5.3B:
 * "MFA... continuam PENDENTES").
 *
 * Ativar em dois passos, não um: `POST /two-factor/enable` cria um segredo
 * TOTP NÃO verificado e devolve `totpURI`/`backupCodes`, mas
 * `user.twoFactorEnabled` só vira `true` depois de um código válido em
 * `POST /two-factor/verify-totp` (confirmado lendo
 * node_modules/better-auth/dist/plugins/two-factor/totp/index.mjs — não é
 * suposição). Sem o segundo passo, um usuário que errasse ao escanear o QR
 * ficaria "ativado" sem conseguir voltar a logar.
 */
export function SettingsPage() {
  const { data: me } = useMe();

  return (
    <>
      <PageHeader title="Configurações" description="Equipe, segurança e parceiros." />
      <div className="ttx-card" style={{ maxWidth: 560 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 4 }}>
          <h2 style={{ margin: 0 }}>Verificação em duas etapas</h2>
          <StatusBadge tone={me?.user.twoFactorEnabled ? 'success' : 'neutral'}>
            {me?.user.twoFactorEnabled ? 'ativada' : 'desativada'}
          </StatusBadge>
        </div>
        <p className="ttx-region-state__description" style={{ margin: '0 0 16px' }}>
          Peça um código do seu aplicativo autenticador (Google Authenticator, 1Password etc.) a
          cada login, além da senha.
        </p>
        {me?.user.twoFactorEnabled ? <DisableTwoFactor /> : <EnableTwoFactor />}
      </div>

      {passkeySupported && (
        <div className="ttx-card" style={{ maxWidth: 560, marginTop: 24 }}>
          <h2 style={{ margin: '0 0 4px' }}>Chaves de acesso</h2>
          <p className="ttx-region-state__description" style={{ margin: '0 0 16px' }}>
            Entre com a biometria ou o PIN do dispositivo, sem digitar senha — verificação local
            obrigatória, já funciona como segundo fator por si só.
          </p>
          <PasskeySection twoFactorEnabled={!!me?.user.twoFactorEnabled} />
        </div>
      )}

      <div className="ttx-card" style={{ maxWidth: 560, marginTop: 24 }}>
        <h2 style={{ margin: '0 0 4px' }}>Sessões</h2>
        <p className="ttx-region-state__description" style={{ margin: '0 0 16px' }}>
          Se você suspeitar que uma sessão sua ficou aberta em outro lugar sem autorização — por
          exemplo, depois de remover uma chave de acesso que pode ter sido comprometida — encerre
          todas de uma vez. Esta sessão continua ativa.
        </p>
        <RevokeOtherSessions twoFactorEnabled={!!me?.user.twoFactorEnabled} />
      </div>
    </>
  );
}

/**
 * PK-LOGIN-07 (docs/passkey-login.md): "revogação de sessões associada a
 * incidente de credencial" — ação manual, não automática ao remover uma
 * passkey (remover uma chave de acesso é rotina normal na maioria das
 * vezes; encerrar sessões em outros dispositivos sem avisar seria uma
 * surpresa ruim). Reconfirmação pelo mesmo `/api/security/elevate`, mesmo
 * padrão de `PasskeySection` — o backend (`verify-passkey-elevation.ts`)
 * também recusa `/api/auth/revoke-other-sessions` sem o cookie de elevação.
 */
function RevokeOtherSessions({ twoFactorEnabled }: { twoFactorEnabled: boolean }) {
  const [open, setOpen] = useState(false);
  const [proof, setProof] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  function reset() {
    setOpen(false);
    setProof('');
    setError(null);
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await elevateSecurity(twoFactorEnabled ? { code: proof } : { password: proof });
      await apiFetch('/api/auth/revoke-other-sessions', { method: 'POST' });
    } catch (err) {
      setBusy(false);
      setError(apiErrorMessage(err, 'Não foi possível encerrar as sessões.'));
      return;
    }
    setBusy(false);
    reset();
    setDone(true);
  }

  if (done) {
    return (
      <p className="ttx-region-state__description">
        Sessões em outros dispositivos encerradas. Se algum acesso indevido continuar, troque sua
        senha também.
      </p>
    );
  }

  if (!open) {
    return (
      <Button variant="ghost" onClick={() => setOpen(true)}>
        Sair de todos os outros dispositivos
      </Button>
    );
  }

  return (
    <form onSubmit={onSubmit}>
      <p className="ttx-region-state__description" style={{ margin: '0 0 8px' }}>
        Confirme sua identidade para encerrar todas as sessões, exceto esta.
      </p>
      <div className="ttx-field">
        <label htmlFor="revoke-sessions-proof">
          {twoFactorEnabled ? 'Código de 6 dígitos' : 'Sua senha'}
        </label>
        <input
          id="revoke-sessions-proof"
          type={twoFactorEnabled ? 'text' : 'password'}
          inputMode={twoFactorEnabled ? 'numeric' : undefined}
          autoComplete={twoFactorEnabled ? 'one-time-code' : 'current-password'}
          required
          value={proof}
          onChange={(e) => setProof(e.target.value)}
        />
      </div>
      {error && <p className="ttx-form-error">{error}</p>}
      <div className="ttx-mfa-actions">
        <Button variant="ghost" type="button" onClick={reset}>
          Cancelar
        </Button>
        <Button type="submit" disabled={busy}>
          {busy ? 'Confirmando…' : 'Confirmar'}
        </Button>
      </div>
    </form>
  );
}

interface Passkey {
  id: string;
  name: string | null;
  deviceType: string;
  createdAt: string;
}

type PendingAction = { type: 'add' } | { type: 'remove'; id: string; name: string } | null;

/**
 * Adicionar/remover exige reconfirmação (PK-LOGIN-04, docs/passkey-login.md
 * seção 5) — `POST /api/security/elevate` primeiro (senha ou TOTP, o que a
 * conta tiver ativo), só depois a cerimônia WebAuthn/a exclusão de verdade.
 * O backend (register-auth-routes.ts) já recusa `generate-register-options`/
 * `verify-registration`/`delete-passkey` sem o cookie de elevação — isto
 * aqui é a experiência, a garantia real é do servidor.
 */
function PasskeySection({ twoFactorEnabled }: { twoFactorEnabled: boolean }) {
  const queryClient = useQueryClient();
  const [pending, setPending] = useState<PendingAction>(null);
  const [proof, setProof] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const passkeysQuery = useQuery({
    queryKey: ['passkeys'],
    queryFn: () => apiFetch<Passkey[]>('/api/auth/passkey/list-user-passkeys'),
  });

  function resetPending() {
    setPending(null);
    setProof('');
    setError(null);
  }

  async function onConfirm(event: FormEvent) {
    event.preventDefault();
    if (!pending) return;
    setBusy(true);
    setError(null);
    try {
      await elevateSecurity(twoFactorEnabled ? { code: proof } : { password: proof });
    } catch (elevateError) {
      setBusy(false);
      setError(apiErrorMessage(elevateError, 'Não foi possível confirmar.'));
      return;
    }

    if (pending.type === 'add') {
      const { authClient } = await import('../lib/auth-client.js');
      const { error: passkeyError } = await authClient.passkey.addPasskey({
        authenticatorAttachment: 'platform',
      });
      setBusy(false);
      if (passkeyError) {
        if (passkeyErrorCode(passkeyError) !== 'REGISTRATION_CANCELLED') {
          setError(passkeyErrorMessage(passkeyError));
        }
        return;
      }
    } else {
      try {
        await apiFetch('/api/auth/passkey/delete-passkey', {
          method: 'POST',
          body: JSON.stringify({ id: pending.id }),
        });
      } catch (deleteError) {
        setBusy(false);
        setError(apiErrorMessage(deleteError, 'Não foi possível remover.'));
        return;
      }
      setBusy(false);
    }

    resetPending();
    queryClient.invalidateQueries({ queryKey: ['passkeys'] });
  }

  return (
    <>
      {passkeysQuery.isSuccess && passkeysQuery.data.length > 0 && (
        <ul className="ttx-passkey-list">
          {passkeysQuery.data.map((passkey) => (
            <li key={passkey.id} className="ttx-passkey-list__item">
              <span className="ttx-passkey-list__icon">
                <FingerprintPattern size={18} strokeWidth={2.5} />
              </span>
              <span className="ttx-passkey-list__info">
                <strong>{passkey.name || 'Chave sem nome'}</strong>
                <span>
                  {passkey.deviceType === 'multiDevice' ? 'Sincronizada' : 'Este dispositivo'} ·
                  adicionada em {new Date(passkey.createdAt).toLocaleDateString('pt-BR')}
                </span>
              </span>
              <Button
                variant="ghost"
                type="button"
                disabled={pending !== null}
                onClick={() =>
                  setPending({ type: 'remove', id: passkey.id, name: passkey.name || 'esta chave' })
                }
              >
                Remover
              </Button>
            </li>
          ))}
        </ul>
      )}
      {passkeysQuery.isSuccess && passkeysQuery.data.length === 0 && (
        <p className="ttx-region-state__description" style={{ margin: '0 0 16px' }}>
          Nenhuma chave de acesso cadastrada ainda.
        </p>
      )}

      {pending === null && (
        <Button type="button" onClick={() => setPending({ type: 'add' })}>
          Adicionar chave de acesso
        </Button>
      )}

      {pending !== null && (
        <form onSubmit={onConfirm}>
          <p className="ttx-region-state__description" style={{ margin: '0 0 8px' }}>
            {pending.type === 'add'
              ? 'Confirme sua identidade para cadastrar uma nova chave de acesso.'
              : `Confirme sua identidade para remover "${pending.name}".`}
          </p>
          {/* PK-LOGIN-07 (docs/passkey-login.md): avisar antes de remover a
           * última passkey — a conta continua entrando por senha (sempre
           * existe, é o método base), então não é um "ficar trancado pra
           * fora de vez", mas a pessoa precisa saber que o login rápido vai
           * parar de funcionar. */}
          {pending.type === 'remove' && passkeysQuery.data?.length === 1 && (
            <p className="ttx-form-error" style={{ marginBottom: 12 }}>
              Esta é sua última chave de acesso. Depois de removê-la, você vai precisar da sua senha
              para entrar.
            </p>
          )}
          <div className="ttx-field">
            <label htmlFor="security-proof">
              {twoFactorEnabled ? 'Código de 6 dígitos' : 'Sua senha'}
            </label>
            <input
              id="security-proof"
              type={twoFactorEnabled ? 'text' : 'password'}
              inputMode={twoFactorEnabled ? 'numeric' : undefined}
              autoComplete={twoFactorEnabled ? 'one-time-code' : 'current-password'}
              required
              value={proof}
              onChange={(e) => setProof(e.target.value)}
            />
          </div>
          {error && <p className="ttx-form-error">{error}</p>}
          <div className="ttx-mfa-actions">
            <Button variant="ghost" type="button" onClick={resetPending}>
              Cancelar
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? 'Confirmando…' : 'Confirmar'}
            </Button>
          </div>
        </form>
      )}
    </>
  );
}

function apiErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiError) {
    if (error.code === 'INVALID_PASSWORD') return 'Senha incorreta.';
    if (error.code === 'INVALID_CODE') return 'Código inválido.';
    return error.message || fallback;
  }
  return fallback;
}

function EnableTwoFactor() {
  const queryClient = useQueryClient();
  const [step, setStep] = useState<'idle' | 'password' | 'confirm'>('idle');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [enrollment, setEnrollment] = useState<{ totpURI: string; backupCodes: string[] } | null>(
    null,
  );
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!enrollment) {
      setQrDataUrl('');
      return;
    }
    let cancelled = false;
    QRCode.toDataURL(enrollment.totpURI, { margin: 1, width: 200 }).then((url) => {
      if (!cancelled) setQrDataUrl(url);
    });
    return () => {
      cancelled = true;
    };
  }, [enrollment]);

  const enable = useMutation({
    mutationFn: (password: string) =>
      apiFetch<{ method: 'totp'; totpURI: string; backupCodes: string[] }>(
        '/api/auth/two-factor/enable',
        { method: 'POST', body: JSON.stringify({ password, method: 'totp' }) },
      ),
    onSuccess: (data) => {
      setEnrollment({ totpURI: data.totpURI, backupCodes: data.backupCodes });
      setStep('confirm');
    },
  });

  const confirm = useMutation({
    mutationFn: (code: string) =>
      apiFetch('/api/auth/two-factor/verify-totp', {
        method: 'POST',
        body: JSON.stringify({ code }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: meQueryOptions.queryKey });
      setStep('idle');
      setPassword('');
      setCode('');
      setEnrollment(null);
    },
  });

  function onSubmitPassword(event: FormEvent) {
    event.preventDefault();
    enable.mutate(password);
  }

  function onSubmitCode(event: FormEvent) {
    event.preventDefault();
    confirm.mutate(code);
  }

  function copyBackupCodes() {
    if (!enrollment) return;
    navigator.clipboard.writeText(enrollment.backupCodes.join('\n')).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    });
  }

  if (step === 'idle') {
    return <Button onClick={() => setStep('password')}>Ativar verificação em duas etapas</Button>;
  }

  if (step === 'password') {
    return (
      <form onSubmit={onSubmitPassword}>
        <div className="ttx-field">
          <label htmlFor="mfa-password">Confirme sua senha</label>
          <input
            id="mfa-password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>
        {enable.isError && (
          <p className="ttx-form-error">
            {apiErrorMessage(enable.error, 'Não foi possível ativar.')}
          </p>
        )}
        <div className="ttx-mfa-actions">
          <Button variant="ghost" type="button" onClick={() => setStep('idle')}>
            Cancelar
          </Button>
          <Button type="submit" disabled={enable.isPending}>
            Continuar
          </Button>
        </div>
      </form>
    );
  }

  return (
    <form onSubmit={onSubmitCode}>
      <p className="ttx-region-state__description" style={{ margin: '0 0 8px' }}>
        Escaneie o QR no seu aplicativo autenticador:
      </p>
      {qrDataUrl && (
        <img
          src={qrDataUrl}
          alt="QR code para configurar o aplicativo autenticador"
          className="ttx-mfa-qr"
        />
      )}
      <p className="ttx-mfa-secret">
        Não consegue escanear? Digite o código: {extractSecret(enrollment?.totpURI)}
      </p>

      <p className="ttx-region-state__description" style={{ margin: '0 0 8px' }}>
        Guarde estes códigos de backup — cada um funciona uma única vez se você perder acesso ao
        aplicativo. Eles só aparecem agora.
      </p>
      <ul className="ttx-mfa-backup-codes">
        {enrollment?.backupCodes.map((backupCode) => (
          <li key={backupCode}>{backupCode}</li>
        ))}
      </ul>
      <Button variant="ghost" type="button" onClick={copyBackupCodes} style={{ marginBottom: 16 }}>
        {copied ? 'Copiado!' : 'Copiar códigos'}
      </Button>

      <div className="ttx-field">
        <label htmlFor="mfa-confirm-code">Digite o código de 6 dígitos para confirmar</label>
        <input
          id="mfa-confirm-code"
          inputMode="numeric"
          autoComplete="one-time-code"
          required
          value={code}
          onChange={(e) => setCode(e.target.value)}
        />
      </div>
      {confirm.isError && (
        <p className="ttx-form-error">
          {apiErrorMessage(confirm.error, 'Não foi possível confirmar.')}
        </p>
      )}
      <div className="ttx-mfa-actions">
        <Button
          variant="ghost"
          type="button"
          onClick={() => {
            setStep('idle');
            setPassword('');
            setCode('');
            setEnrollment(null);
          }}
        >
          Cancelar
        </Button>
        <Button type="submit" disabled={confirm.isPending}>
          Confirmar e ativar
        </Button>
      </div>
    </form>
  );
}

function DisableTwoFactor() {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');

  const disable = useMutation({
    mutationFn: (password: string) =>
      apiFetch('/api/auth/two-factor/disable', {
        method: 'POST',
        body: JSON.stringify({ password }),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: meQueryOptions.queryKey });
      setOpen(false);
      setPassword('');
    },
  });

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    disable.mutate(password);
  }

  if (!open) {
    return (
      <Button variant="ghost" onClick={() => setOpen(true)}>
        Desativar
      </Button>
    );
  }

  return (
    <form onSubmit={onSubmit}>
      <div className="ttx-field">
        <label htmlFor="mfa-disable-password">Confirme sua senha para desativar</label>
        <input
          id="mfa-disable-password"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </div>
      {disable.isError && (
        <p className="ttx-form-error">
          {apiErrorMessage(disable.error, 'Não foi possível desativar.')}
        </p>
      )}
      <div className="ttx-mfa-actions">
        <Button
          variant="ghost"
          type="button"
          onClick={() => {
            setOpen(false);
            setPassword('');
          }}
        >
          Cancelar
        </Button>
        <Button type="submit" disabled={disable.isPending}>
          Desativar
        </Button>
      </div>
    </form>
  );
}

function extractSecret(totpURI: string | undefined): string {
  if (!totpURI) return '';
  try {
    return new URL(totpURI).searchParams.get('secret') ?? '';
  } catch {
    return totpURI.match(/secret=([^&]+)/)?.[1] ?? '';
  }
}
