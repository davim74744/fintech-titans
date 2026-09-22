/** Cliente HTTP minimalista com cookie jar manual, para os testes de integração. */
export class TestClient {
  private cookies = new Map<string, string>();

  constructor(private readonly baseUrl: string) {}

  private cookieHeader(): string {
    return [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
  }

  /**
   * Separa só no primeiro "=": valores assinados (@fastify/cookie) costumam
   * ter padding base64 com "=" no meio, e um split ingênuo trunca a
   * assinatura, invalidando o cookie no próximo request.
   */
  private captureCookies(response: Response) {
    for (const raw of response.headers.getSetCookie?.() ?? []) {
      const [pair] = raw.split(';');
      if (!pair) continue;
      const eqIndex = pair.indexOf('=');
      if (eqIndex === -1) continue;
      const name = pair.slice(0, eqIndex);
      const value = pair.slice(eqIndex + 1);
      this.cookies.set(name, value);
    }
  }

  async request(path: string, init: RequestInit = {}) {
    const cookieHeader = this.cookieHeader();
    const response = await fetch(`${this.baseUrl}${path}`, {
      ...init,
      headers: {
        // Só manda content-type quando há corpo de verdade: o parser JSON
        // padrão do Fastify rejeita um body vazio com esse header presente
        // (mesmo achado do T06 — DELETE sem corpo devolvia 400 "Body cannot
        // be empty").
        ...(init.body ? { 'content-type': 'application/json' } : {}),
        origin: this.baseUrl,
        ...(cookieHeader ? { cookie: cookieHeader } : {}),
        ...init.headers,
      },
    });
    this.captureCookies(response);
    return response;
  }

  /** Corpo tipado `any` de propósito: é helper de teste, não contrato de produção. */
  // biome-ignore lint/suspicious/noExplicitAny: helper de teste, corpo de resposta não tipado
  async json(path: string, init: RequestInit = {}): Promise<{ response: Response; body: any }> {
    const response = await this.request(path, init);
    const body = await response.json().catch(() => undefined);
    return { response, body };
  }

  post(path: string, body: unknown, headers: Record<string, string> = {}) {
    return this.json(path, { method: 'POST', body: JSON.stringify(body), headers });
  }

  get(path: string) {
    return this.json(path, { method: 'GET' });
  }

  delete(path: string, headers: Record<string, string> = {}) {
    return this.json(path, { method: 'DELETE', headers });
  }

  patch(path: string, body: unknown, headers: Record<string, string> = {}) {
    return this.json(path, { method: 'PATCH', body: JSON.stringify(body), headers });
  }
}
