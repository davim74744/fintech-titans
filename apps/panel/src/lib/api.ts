/**
 * Cliente HTTP fino para `/api/*` (seção 8.1/5.1 do plano: "dataProvider usa
 * fetch e converte Problem Details"). Same-origin: em dev o Vite reencaminha
 * `/api` para o Nest (vite.config.ts), em produção é o Caddy — nunca
 * apontamos para outro host, então cookies HttpOnly da sessão já viajam sem
 * CORS.
 */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

async function parseErrorMessage(response: Response): Promise<{ message: string; code?: string }> {
  const body = await response.json().catch(() => undefined);
  const message =
    body?.detail ?? body?.title ?? body?.message ?? `Erro ${response.status} ao chamar a API`;
  return { message, code: body?.code };
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(path, {
    credentials: 'same-origin',
    ...init,
    headers: {
      // Só manda content-type quando há corpo de verdade: o parser JSON
      // padrão do Fastify rejeita um body vazio com esse header presente
      // (achado real: DELETE sem corpo devolvia 400 "Body cannot be empty").
      ...(init.body ? { 'content-type': 'application/json' } : {}),
      ...init.headers,
    },
  });

  if (!response.ok) {
    const { message, code } = await parseErrorMessage(response);
    throw new ApiError(response.status, message, code);
  }

  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}
