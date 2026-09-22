import { useEffect, useRef, useState } from 'react';
import type { TurnstileConfig } from './public-config.js';

interface TurnstileRenderOptions {
  sitekey: string;
  callback: (token: string) => void;
  'error-callback'?: () => void;
  'expired-callback'?: () => void;
  appearance?: 'always' | 'execute' | 'interaction-only';
  theme?: 'light' | 'dark' | 'auto';
}

interface TurnstileApi {
  render: (container: HTMLElement, options: TurnstileRenderOptions) => string;
  remove: (widgetId: string) => void;
  reset: (widgetId: string) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const SCRIPT_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js';
let scriptLoadPromise: Promise<void> | null = null;

function loadTurnstileScript(): Promise<void> {
  if (window.turnstile) return Promise.resolve();
  if (scriptLoadPromise) return scriptLoadPromise;
  scriptLoadPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Falha ao carregar o Turnstile'));
    document.head.appendChild(script);
  });
  return scriptLoadPromise;
}

/**
 * Renderiza o widget do Turnstile e devolve o token pronto pra usar na
 * próxima chamada à API. Não manda `appearance` baseado em `config.mode` —
 * achado pesquisando a documentação do Cloudflare: isso NÃO funciona como
 * parecia. `appearance` só muda QUANDO um widget do tipo Managed aparece
 * (imediato vs só quando precisa de interação); não existe jeito de, via
 * parâmetro JS, fazer uma site key Managed se comportar como Invisible nem
 * o contrário — widgets Invisible ignoram `appearance` por completo e nunca
 * mostram nada, não importa o que a gente passe aqui. O tipo de verdade
 * fica decidido no dashboard do Cloudflare quando o widget é criado,
 * amarrado à site key; `config.mode` (packages/db/src/schema/settings.ts) é
 * só um rótulo pro admin lembrar qual escolheu, não um controle remoto.
 *
 * Tokens do Turnstile são de uso único (o Cloudflare rejeita como
 * "duplicado" se o mesmo token for verificado duas vezes) — por isso
 * `consumeToken()` já reseta o widget (pede um novo em background) assim
 * que devolve o atual, e `waitForToken()` existe pra quem precisar de um
 * segundo token na mesma submissão (ex: SignupForm faz sign-up e depois um
 * sign-in automático — dois `POST` desafiados, não pode ser o mesmo token
 * nos dois).
 */
export function useTurnstileWidget(config: TurnstileConfig | undefined) {
  const containerRef = useRef<HTMLDivElement>(null);
  const widgetIdRef = useRef<string | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const resolversRef = useRef<((token: string) => void)[]>([]);

  useEffect(() => {
    setToken(null);
    if (!config?.enabled || !config.siteKey) return;
    let cancelled = false;
    const siteKey = config.siteKey;

    loadTurnstileScript().then(() => {
      if (cancelled || !containerRef.current || !window.turnstile) return;
      widgetIdRef.current = window.turnstile.render(containerRef.current, {
        sitekey: siteKey,
        callback: (newToken) => {
          setToken(newToken);
          const resolvers = resolversRef.current;
          resolversRef.current = [];
          for (const resolve of resolvers) resolve(newToken);
        },
        'error-callback': () => setToken(null),
        'expired-callback': () => setToken(null),
      });
    });

    return () => {
      cancelled = true;
      if (widgetIdRef.current && window.turnstile) window.turnstile.remove(widgetIdRef.current);
      widgetIdRef.current = null;
    };
  }, [config?.enabled, config?.siteKey]);

  function consumeToken(): string | null {
    const current = token;
    if (widgetIdRef.current && window.turnstile) {
      setToken(null);
      window.turnstile.reset(widgetIdRef.current);
    }
    return current;
  }

  function waitForToken(timeoutMs = 8_000): Promise<string> {
    if (token) return Promise.resolve(token);
    return new Promise((resolve, reject) => {
      const timer = window.setTimeout(() => {
        resolversRef.current = resolversRef.current.filter((r) => r !== onToken);
        reject(new Error('turnstile_timeout'));
      }, timeoutMs);
      function onToken(t: string) {
        window.clearTimeout(timer);
        resolve(t);
      }
      resolversRef.current.push(onToken);
    });
  }

  return { containerRef, token, consumeToken, waitForToken };
}
