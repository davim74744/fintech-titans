import { apiFetch } from './api.js';

/**
 * "Recentemente reautenticado" (PK-LOGIN-04, docs/passkey-login.md) — senha
 * ou TOTP, dependendo do que a conta tem ativo (o servidor decide, não o
 * chamador). Usado antes de cadastrar/remover uma passkey; sem isto, uma
 * sessão aberta sozinha já bastaria pra mexer nas credenciais da conta.
 */
export function elevateSecurity(proof: { password: string } | { code: string }) {
  return apiFetch<{ elevated: boolean }>('/api/security/elevate', {
    method: 'POST',
    body: JSON.stringify(proof),
  });
}
