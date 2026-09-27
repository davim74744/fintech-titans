import { Popover } from '@base-ui/react/popover';
import { useLogin, useNotification } from '@refinedev/core';
import { useQueryClient } from '@tanstack/react-query';
import * as CountryFlags from 'country-flag-icons/react/3x2';
import {
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  FingerprintPattern,
  Gift,
  LifeBuoy,
  Lock,
  Mail,
  User,
} from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  type ClipboardEvent,
  type ComponentType,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router';
import banner from '../assets/titans-hub-banner.png';
import miniLogo from '../assets/titans-logo.png';
import { ApiError, apiFetch } from '../lib/api.js';
import { BRAZIL, COUNTRIES, type Country } from '../lib/countries.js';
import {
  GENERIC_PASSKEY_LOGIN_ERROR,
  passkeyErrorCode,
  passkeySupported,
} from '../lib/passkey-errors.js';
import { useTurnstileConfig } from '../lib/public-config.js';
import { useTurnstileWidget } from '../lib/use-turnstile-widget.js';

/** Estado visual do botão de submit — só troca por evento real (a promise do
 * `apiFetch` resolvendo/rejeitando), nunca por timer sozinho. */
type SubmitPhase = 'idle' | 'pending' | 'success' | 'error';

/**
 * Piso de tempo pro "carregando" ficar visível — pedido do usuário: se a API
 * responder rápido demais (ex: erro de conexão cai na hora), o spinner nem
 * chega a aparecer e o botão parece que "pulou" direto pro X. Isso não finge
 * a resposta da API (ela já chegou de verdade quando isso roda) — só seguro
 * a troca visual por um instante quando a resposta real foi mais rápida que
 * esse piso. Se a API demorar mais que isso, `wait` vira 0 e nada muda.
 */
const MIN_PENDING_MS = 550;
function afterMinPending(startedAt: number, run: () => void) {
  const wait = Math.max(0, MIN_PENDING_MS - (Date.now() - startedAt));
  window.setTimeout(run, wait);
}

/**
 * Casca visual compartilhada por `/login` e `/register` (banner + coluna do
 * formulário + logo) — duas colunas verticais, banner à esquerda, formulário
 * à direita (prévia visual pedida pelo usuário; depois de testar um corte
 * diagonal por várias rodadas, o pedido final foi voltar pro corte reto
 * vertical, mantendo as cores/tamanhos/ajustes já validados). Cores ficam
 * escopadas em `.ttx-login-split` no app.css, sem tocar no `--ttx-brand`
 * global ainda.
 *
 * Achado real (pedido do usuário): login e cadastro eram duas telas
 * alternadas por estado local (`mode`) na MESMA rota `/login` — sem URL
 * própria pra cada uma. Virou duas rotas de verdade (`/login`, `/register`,
 * ver App.tsx), cada uma com sua própria página; esta casca só recebe o
 * formulário como `children`, sem saber qual é.
 *
 * Sem botões de OAuth de propósito — não temos GitHub/Google configurados no
 * Better Auth, e o próprio protótipo marcava esses botões pra fora.
 *
 * "Esqueci minha senha" leva pra `/esqueci-senha` (MAIL-03, fluxo de verdade
 * contra o Better Auth). "Fale conosco" continua desabilitado: não existe
 * canal de suporte implementado ainda — o botão é só pra fechar a comparação
 * visual com a referência, sem fingir uma funcionalidade que não existe.
 *
 * Achado real (usuário viu o gradiente do banner "andar" com o scroll,
 * mesmo depois de `position: fixed` — testado programaticamente e
 * funcionando num Chromium comum, sem reproduzir). WebKit/Safari (inclusive
 * iOS) tem um bug antigo e bem documentado: `position: fixed` dentro de um
 * ancestral com `overflow: hidden` (`.ttx-login-split` tem isso, pro glow do
 * gradiente não vazar) não fica fixo na viewport de verdade — o navegador
 * trata como se fosse `absolute` relativo a esse ancestral, e ele rola
 * junto. Portal (`createPortal` pra `document.body`) tira o banner e a
 * barra do celular/tablet de dentro dessa árvore inteiramente — não
 * depende de qual navegador tem qual bug de containing block, funciona
 * em qualquer um.
 */
function AuthLayout({ hideBanner, children }: { hideBanner?: boolean; children: ReactNode }) {
  const bannerElement = !hideBanner && (
    <div className="ttx-login-split__banner" aria-hidden="true">
      {/* `<picture>` + `<source media>`, não só CSS `display:none` — o
       * `display:none` já escondia visualmente no celular, mas o
       * navegador baixava os 549KB da imagem de qualquer jeito (uma
       * `<img>` normal sempre busca o `src`, escondida ou não). Assim o
       * banner só é baixado quando a media query bate de verdade (mesmo
       * breakpoint de 1025px do app.css — celular E tablet ficam de
       * fora, pedido do usuário); no celular/tablet carrega só o
       * placeholder transparente de 1x1. */}
      {/* Achado real: o tamanho de `.ttx-login-split__logo` (width:
       * min(...)) precisa ir no `<picture>`, não no `<img>` — sem isso o
       * `<picture>` assume a largura NATURAL da imagem (2155px) pro
       * próprio cálculo de layout, mesmo com o `<img>` renderizando bem
       * menor por CSS; o flex do banner centralizava essa caixa invisível
       * enorme, não a imagem visível, deixando tudo puxado pra esquerda. */}
      <picture className="ttx-login-split__logo">
        <source media="(min-width: 1025px)" srcSet={banner} />
        <img
          src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=="
          alt=""
        />
      </picture>
    </div>
  );
  return (
    <main className={hideBanner ? 'ttx-login-split ttx-login-split--no-banner' : 'ttx-login-split'}>
      {bannerElement && createPortal(bannerElement, document.body)}
      <div className="ttx-login-split__panel">
        <div className="ttx-login-split__content">
          <img src={miniLogo} alt="TitansHub" className="ttx-login-split__mini-logo" />
          {children}
        </div>
      </div>
      {/* Barra decorativa no rodapé — aparece no celular e no tablet (CSS,
       * mesmo breakpoint de 1025px do banner — os dois ficam sem banner
       * agora), cores do projeto em vez das da imagem de referência que o
       * usuário mandou. Não é mais `position: fixed` nem portal (pedido do
       * usuário — ver comentário em app.css) — elemento normal, no fluxo. */}
      {!hideBanner && <div className="ttx-login-split__mobile-accent" aria-hidden="true" />}
    </main>
  );
}

export function LoginPage() {
  const navigate = useNavigate();
  // Passo de TOTP (LoginForm) some com o banner de propósito, pedido do
  // usuário — a tela de código fica só com o formulário, centralizada.
  const [totpActive, setTotpActive] = useState(false);
  return (
    <AuthLayout hideBanner={totpActive}>
      <LoginForm
        onSwitchToSignup={() => navigate('/register')}
        onForgotPassword={() => navigate('/esqueci-senha')}
        onTotpStepChange={setTotpActive}
      />
    </AuthLayout>
  );
}

export function RegisterPage() {
  const navigate = useNavigate();
  return (
    <AuthLayout>
      <SignupForm onSwitchToLogin={() => navigate('/login')} />
    </AuthLayout>
  );
}

/**
 * Cores do `animate={{backgroundColor}}` por variante — `ghost` (passkey,
 * cor/borda "antiga" pedida de volta pelo usuário) fica transparente em
 * repouso e só vira azul/verde/vermelho durante a cerimônia; `primary`
 * (Entrar/Criar conta) é sólido o tempo todo, como sempre foi.
 */
function phaseColors(variant: 'primary' | 'ghost'): Record<SubmitPhase, string> {
  return {
    idle: variant === 'ghost' ? 'rgba(0, 0, 0, 0)' : '#1d4ed8',
    pending: '#1d4ed8',
    success: '#16a34a',
    error: '#ef4444',
  };
}

/**
 * Botão "Entrar"/"Criar conta" animado com `motion` (`motion/react`) —
 * pedido explícito do usuário pra usar a biblioteca do plano (seção 3.1:
 * `Motion`), mesmo essa fase (P1, login) sendo antes da fase prevista pra
 * ela (P6, editor). `AnimatePresence` (sem `mode="wait"`, pra cruzar/crossfade
 * em vez de esperar um sumir pra o outro entrar) troca o conteúdo (texto ⇄
 * spinner ⇄ certo ⇄ x); a cor de fundo acompanha o `phase` via `animate`,
 * com uma curva própria separada da mola do hover/tap (`transition` com
 * `default`/`backgroundColor` diferentes). `useReducedMotion` desliga
 * escala/mola/giro/desenho de traço, deixando só a troca de cor e de ícone.
 *
 * `variant="ghost"` (passkey): mesmo spinner/certo/x do botão principal,
 * mas com a cor/borda transparente que o botão de passkey já tinha antes —
 * só o `.ttx-btn--ghost` do CSS muda de classe, a animação é a mesma.
 */
function SubmitButton({
  phase,
  idleLabel,
  waitingOn,
  type = 'submit',
  className,
  onClick,
  variant = 'primary',
}: {
  phase: SubmitPhase;
  idleLabel: ReactNode;
  /** Ex: widget do Turnstile em modo visível ainda não resolvido — o botão
   * continua com a cor/texto de repouso, só fica clicável quando isso some. */
  waitingOn?: boolean;
  /** `button` pro login com passkey (dispara a cerimônia via JS, não um form submit). */
  type?: 'submit' | 'button';
  /** Extra além de `ttx-btn ttx-btn--primary`/`ttx-btn--ghost` — ex: espaçamento próprio do passkey. */
  className?: string;
  /** Só faz sentido com `type="button"` — `type="submit"` já dispara via `<form onSubmit>`. */
  onClick?: () => void;
  variant?: 'primary' | 'ghost';
}) {
  const shouldReduceMotion = useReducedMotion();
  const interactive = phase === 'idle' && !waitingOn;
  const colors = phaseColors(variant);
  return (
    <motion.button
      type={type}
      className={['ttx-btn', variant === 'ghost' ? 'ttx-btn--ghost' : 'ttx-btn--primary', className]
        .filter(Boolean)
        .join(' ')}
      style={{ width: '100%', position: 'relative', overflow: 'hidden' }}
      disabled={!interactive}
      onClick={onClick}
      animate={{ backgroundColor: colors[phase] }}
      transition={{
        default: { type: 'spring', stiffness: 400, damping: 17 },
        backgroundColor: { duration: 0.25, ease: 'easeOut' },
      }}
      whileHover={
        interactive && !shouldReduceMotion
          ? variant === 'ghost'
            ? { scale: 1.02, boxShadow: '0 6px 18px rgba(0, 0, 0, 0.28)' }
            : {
                scale: 1.03,
                backgroundColor: '#2547d6',
                boxShadow: '0 10px 26px rgba(29, 78, 216, 0.5)',
              }
          : {}
      }
      whileTap={interactive && !shouldReduceMotion ? { scale: 0.97 } : {}}
      /* Achado real: `box-shadow` aqui precisa ser gerenciado pelo Motion
       * (`whileFocus`), não por CSS `:focus-visible` — como já é usado em
       * `whileHover`, o Motion escreve esse valor via JS a cada frame do
       * próprio loop de animação, e isso ganha de QUALQUER regra CSS
       * (mesmo com `!important`, testado ao vivo). O `outline:none` global
       * continua vindo do CSS (esse não é gerenciado pelo Motion). */
      whileFocus={
        interactive && !shouldReduceMotion ? { boxShadow: '0 0 0 3px rgba(29, 78, 216, 0.5)' } : {}
      }
    >
      <span
        style={{
          position: 'relative',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          width: '100%',
          height: '1.3em',
        }}
      >
        <AnimatePresence initial={false}>
          {phase === 'pending' ? (
            <IconSwap key="pending">
              <SpinnerIcon />
            </IconSwap>
          ) : phase === 'success' ? (
            <IconSwap key="success">
              <CheckIcon />
            </IconSwap>
          ) : phase === 'error' ? (
            <IconSwap key="error">
              <CrossIcon />
            </IconSwap>
          ) : (
            <IconSwap key="idle">{idleLabel}</IconSwap>
          )}
        </AnimatePresence>
      </span>
    </motion.button>
  );
}

/**
 * Mesma sensação de mola do botão principal (`SubmitButton`, `whileHover`/
 * `whileTap`), só que sem a troca de cor de fundo — pedido do usuário pra
 * "ficar bonito" nos botões secundários da tela (passkey, trocar
 * login/cadastro), não só no botão azul de submit. `whileFocus` some no
 * anel de foco pelo mesmo motivo documentado no `SubmitButton`: o Motion
 * escreve `boxShadow` via JS a cada frame quando ele já é usado em
 * `whileHover`, e isso ganha de CSS `:focus-visible` puro.
 */
function GhostMotionButton({
  className,
  disabled,
  onClick,
  children,
}: {
  className: string;
  disabled?: boolean;
  onClick?: () => void;
  children: ReactNode;
}) {
  const shouldReduceMotion = useReducedMotion();
  const interactive = !disabled;
  return (
    <motion.button
      type="button"
      className={className}
      disabled={disabled}
      onClick={onClick}
      whileHover={
        interactive && !shouldReduceMotion
          ? { scale: 1.02, boxShadow: '0 6px 18px rgba(0, 0, 0, 0.28)' }
          : {}
      }
      whileTap={interactive && !shouldReduceMotion ? { scale: 0.97 } : {}}
      whileFocus={
        interactive && !shouldReduceMotion ? { boxShadow: '0 0 0 3px rgba(29, 78, 216, 0.5)' } : {}
      }
      transition={{ type: 'spring', stiffness: 400, damping: 17 }}
    >
      {children}
    </motion.button>
  );
}

/**
 * O fade/escala aqui embaixo, o giro do spinner e o traço do certo/x NÃO
 * seguem `useReducedMotion` — só o hover/tap do botão (acima) segue. Esses
 * três são feedback breve de status ("carregando"/"deu certo"/"deu errado"),
 * não movimento decorativo contínuo; a maioria dos apps mantém esse tipo de
 * indicador girando mesmo com "reduzir movimento" ativado no sistema
 * (diferente de parallax, autoplay de vídeo etc., que É o que essa
 * preferência mira). Pedido do usuário: sempre visível e animado.
 */
function IconSwap({ children }: { children: ReactNode }) {
  return (
    <motion.span
      style={{
        position: 'absolute',
        inset: 0,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
      initial={{ opacity: 0, scale: 0.6 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.6 }}
      transition={{ duration: 0.22, ease: 'easeOut' }}
    >
      {children}
    </motion.span>
  );
}

/**
 * Código de 6 dígitos em caixinhas separadas (pedido do usuário: "aqueles
 * bonitinho assim - - - - - -") — só pro TOTP do app autenticador, não pro
 * código de backup (formato/tamanho diferente, alfanumérico com traço, ver
 * PasswordField/LoginForm). `value` continua sendo uma string só (os 6
 * dígitos concatenados) pro resto do código não precisar saber que a UI é
 * separada em caixas.
 */
function OtpInput({
  length = 6,
  value,
  onChange,
}: {
  length?: number;
  value: string;
  onChange: (value: string) => void;
}) {
  const refs = useRef<Array<HTMLInputElement | null>>([]);
  const chars = Array.from({ length }, (_, i) => value[i] ?? '');

  function setCharAt(index: number, char: string) {
    const next = [...chars];
    next[index] = char;
    onChange(next.join('').replace(/\s+$/, ''));
  }

  function onCellChange(index: number, raw: string) {
    const digit = raw.replace(/\D/g, '').slice(-1);
    setCharAt(index, digit);
    if (digit && index < length - 1) refs.current[index + 1]?.focus();
  }

  function onKeyDown(index: number, event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Backspace') {
      if (chars[index]) {
        setCharAt(index, '');
      } else if (index > 0) {
        setCharAt(index - 1, '');
        refs.current[index - 1]?.focus();
      }
    } else if (event.key === 'ArrowLeft' && index > 0) {
      refs.current[index - 1]?.focus();
    } else if (event.key === 'ArrowRight' && index < length - 1) {
      refs.current[index + 1]?.focus();
    }
  }

  function onPaste(index: number, event: ClipboardEvent<HTMLInputElement>) {
    const digits = event.clipboardData.getData('text').replace(/\D/g, '');
    if (!digits) return;
    event.preventDefault();
    const next = [...chars];
    for (let i = 0; i < digits.length && index + i < length; i++) {
      next[index + i] = digits.charAt(i);
    }
    onChange(next.join('').replace(/\s+$/, ''));
    refs.current[Math.min(index + digits.length, length - 1)]?.focus();
  }

  return (
    <div className="ttx-otp-input">
      {chars.map((char, index) => (
        <input
          // biome-ignore lint/suspicious/noArrayIndexKey: posição da caixa É a identidade aqui, não muda de ordem
          key={index}
          ref={(el) => {
            refs.current[index] = el;
          }}
          type="text"
          inputMode="numeric"
          autoComplete={index === 0 ? 'one-time-code' : 'off'}
          maxLength={1}
          className="ttx-otp-input__cell"
          value={char}
          onChange={(e) => onCellChange(index, e.target.value)}
          onKeyDown={(e) => onKeyDown(index, e)}
          onPaste={(e) => onPaste(index, e)}
          // Clicar numa caixa já preenchida seleciona o dígito, pra digitar
          // por cima substituir em vez de ser bloqueado pelo maxLength=1
          // (achado real: sem isto, o navegador recusa o novo caractere
          // porque o campo já está "cheio", mesmo clicando nele de novo).
          onFocus={(e) => e.target.select()}
        />
      ))}
    </div>
  );
}

/**
 * Campo de texto com ícone à esquerda (e-mail/nome) — pedido do usuário pra
 * "deixar 100%". Mesmo wrapper (`.ttx-login-split__icon-field`) que
 * `PasswordField` usa pro cadeado, reaproveitado aqui em vez de duplicar o
 * CSS de posicionamento.
 */
function IconField({
  id,
  label,
  type = 'text',
  autoComplete,
  placeholder,
  required = true,
  value,
  onChange,
  icon,
}: {
  id: string;
  label: string;
  type?: string;
  autoComplete?: string;
  placeholder: string;
  /** Falso só pro Código de Indicação até agora — todos os outros campos deste form são obrigatórios. */
  required?: boolean;
  value: string;
  onChange: (value: string) => void;
  icon: ReactNode;
}) {
  return (
    <div className="ttx-field">
      <label htmlFor={id}>{label}</label>
      <div className="ttx-login-split__icon-field">
        <span className="ttx-login-split__icon-field-icon" aria-hidden="true">
          {icon}
        </span>
        <input
          id={id}
          name={id}
          type={type}
          autoComplete={autoComplete}
          placeholder={placeholder}
          required={required}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      </div>
    </div>
  );
}

function PasswordField({
  id,
  label = 'Senha',
  autoComplete,
  value,
  onChange,
  minLength,
}: {
  id: string;
  /** "Confirmar senha" reusa este componente (mesmo olhinho/estilo), só troca o rótulo. */
  label?: string;
  autoComplete: string;
  value: string;
  onChange: (value: string) => void;
  minLength?: number;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="ttx-field">
      <label htmlFor={id}>{label}</label>
      {/* `position:relative` fica só neste wrapper (em volta do input, sem o
       * label) — antes envolvia o campo inteiro (label + input), então o
       * botão "olhinho" centralizava (top:50%) na altura do bloco inteiro,
       * não na altura real do input, e ficava visivelmente alto demais. */}
      <div className="ttx-login-split__password-field ttx-login-split__icon-field">
        <span className="ttx-login-split__icon-field-icon" aria-hidden="true">
          <Lock size={18} strokeWidth={2.5} />
        </span>
        <input
          id={id}
          name={id}
          type={visible ? 'text' : 'password'}
          autoComplete={autoComplete}
          /* Placeholder acompanha o olhinho: mostrando a senha em texto
           * puro, um placeholder com pontinhos ficaria estranho (nada a ver
           * com o que vai ser digitado); escondida, o contrário — um
           * placeholder legível destoa dos pontinhos mascarados de verdade. */
          placeholder={visible ? 'Sua senha' : '••••••••'}
          required
          minLength={minLength}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
        <button
          type="button"
          className="ttx-login-split__password-toggle"
          aria-label={visible ? 'Ocultar senha' : 'Mostrar senha'}
          onClick={() => setVisible((v) => !v)}
        >
          {visible ? <EyeOff size={22} strokeWidth={2.5} /> : <Eye size={22} strokeWidth={2.5} />}
        </button>
      </div>
    </div>
  );
}

/**
 * Formatação `(XX) 9XXXX-XXXX` só faz sentido pro número nacional
 * brasileiro (DDD de 2 dígitos + 9 dígitos, o primeiro sendo o "9" fixo dos
 * celulares) — pra qualquer outro país só mostramos os dígitos crus, sem
 * inventar uma máscara que não foi verificada pra aquele formato.
 */
function formatBrPhoneDisplay(digits: string): string {
  if (digits.length <= 2) return digits;
  if (digits.length <= 7) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
}

/**
 * Achado real: a primeira versão desenhava a bandeira com emoji (Regional
 * Indicator Symbols) — sem a fonte colorida certa no sistema, o navegador
 * cai pro fallback de texto simples ("BR" em vez do desenho da bandeira,
 * visto ao testar de verdade). SVG de `country-flag-icons` (3x2, MIT,
 * ~1KB por bandeira) não depende de fonte nenhuma.
 */
function CountryFlag({ iso2, className }: { iso2: string; className: string }) {
  const Flag = (CountryFlags as Record<string, ComponentType<{ className?: string }>>)[iso2];
  return Flag ? <Flag className={className} /> : null;
}

function normalizeForSearch(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
}

/**
 * Painel de escolha de país — pedido do usuário: "ícone de vários países com
 * o prefixo... abre tipo um mini modal, com o prefixo, a bandeira, e o nome
 * do país". `Popover` do Base UI (não `Dialog`): ancora no gatilho em vez de
 * centralizar/escurecer a tela inteira, mais perto do "mini" pedido do que
 * um modal cheio. `open`/`onOpenChange` controlados só pra poder fechar
 * sozinho ao escolher um país (`onClick` do item).
 */
function CountryPicker({
  country,
  onChange,
}: {
  country: Country;
  onChange: (country: Country) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  // Achado real (testado ao vivo): sem tirar acento, buscar "japa" não batia
  // com "Japão" ("ã" ≠ "a") — bem provável de acontecer com usuário
  // brasileiro digitando sem acento de propósito. NFD decompõe a letra do
  // acento em caracteres separados (`a` + marca combinante), daí é só
  // remover as marcas (intervalo Unicode das combining diacritical marks).
  const normalizedQuery = normalizeForSearch(query);
  const filtered = normalizedQuery
    ? COUNTRIES.filter(
        (c) => normalizeForSearch(c.name).includes(normalizedQuery) || c.dial.includes(normalizedQuery),
      )
    : COUNTRIES;

  return (
    <Popover.Root
      open={open}
      onOpenChange={(next: boolean) => {
        setOpen(next);
        if (!next) setQuery('');
      }}
    >
      <Popover.Trigger className="ttx-login-split__phone-ddi-trigger" aria-label="Escolher país">
        <CountryFlag iso2={country.iso2} className="ttx-country-flag" />
        <span>+{country.dial}</span>
        <ChevronDown size={14} strokeWidth={2.5} />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner sideOffset={8} align="start">
          <Popover.Popup className="ttx-country-picker">
            <input
              type="text"
              className="ttx-country-picker__search"
              placeholder="Buscar país ou código"
              // biome-ignore lint/a11y/noAutofocus: painel abre pra busca ser o primeiro passo — pedido do padrão descrito pelo usuário
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <div className="ttx-country-picker__list" role="listbox">
              {filtered.map((c) => (
                <button
                  key={c.iso2}
                  type="button"
                  role="option"
                  aria-selected={c.iso2 === country.iso2}
                  className="ttx-country-picker__item"
                  onClick={() => {
                    onChange(c);
                    setQuery('');
                    setOpen(false);
                  }}
                >
                  <CountryFlag iso2={c.iso2} className="ttx-country-flag" />
                  <span className="ttx-country-picker__item-name">{c.name}</span>
                  <span className="ttx-country-picker__item-dial">+{c.dial}</span>
                </button>
              ))}
              {filtered.length === 0 && (
                <p className="ttx-country-picker__empty">Nenhum país encontrado.</p>
              )}
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

function PhoneField({
  id,
  country,
  onCountryChange,
  value,
  onChange,
}: {
  id: string;
  country: Country;
  onCountryChange: (country: Country) => void;
  /** Dígitos do número nacional só (sem prefixo do país, sem máscara). */
  value: string;
  onChange: (digits: string) => void;
}) {
  const isBr = country.iso2 === 'BR';
  // Formato BR é fixo (11 dígitos); pra outros países não temos máscara
  // verificada, então só limitamos a um teto genérico alto o bastante pra
  // não cortar um número internacional válido.
  const maxDigits = isBr ? 11 : 14;
  return (
    <div className="ttx-field">
      <label htmlFor={id}>Celular</label>
      <div className="ttx-login-split__icon-field ttx-login-split__phone-field">
        <CountryPicker country={country} onChange={onCountryChange} />
        <input
          id={id}
          name={id}
          type="tel"
          inputMode="numeric"
          autoComplete="tel-national"
          placeholder={isBr ? '(00) 00000-0000' : 'Número, com DDD/código de área'}
          required
          value={isBr ? formatBrPhoneDisplay(value) : value}
          onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, maxDigits))}
        />
      </div>
    </div>
  );
}

/**
 * Mensagem por código de erro do desafio de MFA (two-factor plugin,
 * `verify-totp`/`verify-backup-code`) — códigos vêm de
 * `TWO_FACTOR_ERROR_CODES` (better-auth), não inventados aqui.
 */
function totpErrorMessage(error: unknown): string {
  const code = error instanceof ApiError ? error.code : undefined;
  switch (code) {
    case 'INVALID_CODE':
      return 'Código inválido.';
    case 'INVALID_BACKUP_CODE':
      return 'Código de backup inválido.';
    case 'TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE':
      return 'Muitas tentativas nesta verificação. Volte e entre de novo para tentar outra vez.';
    case 'ACCOUNT_TEMPORARILY_LOCKED':
      return 'Conta temporariamente bloqueada por excesso de tentativas. Tente novamente mais tarde.';
    default:
      return 'Não foi possível confirmar o código.';
  }
}

function LoginForm({
  onSwitchToSignup,
  onForgotPassword,
  onTotpStepChange,
}: {
  onSwitchToSignup: () => void;
  onForgotPassword: () => void;
  onTotpStepChange: (active: boolean) => void;
}) {
  const [phase, setPhase] = useState<SubmitPhase>('idle');
  const pendingStartedAt = useRef(0);
  const { open } = useNotification();
  const { data: turnstile } = useTurnstileConfig();
  const {
    containerRef: turnstileRef,
    token: turnstileToken,
    consumeToken,
  } = useTurnstileWidget(turnstile);
  /* Segundo passo do login (seção 12 do plano: "MFA obrigatório para...
   * ações financeiras sensíveis"; two-factor plugin já configurado em
   * apps/api/src/auth/auth-config.ts). `sign-in/email` devolve
   * `twoFactorRedirect:true` (sem sessão nova) quando a conta tem TOTP
   * ativo — ver `createAuthProvider` em lib/auth-provider.ts, que traduz
   * isso pra `success:false` com `error.name === 'two_factor_required'`
   * em vez do toast genérico de erro. */
  const [step, setStep] = useState<'credentials' | 'totp'>('credentials');
  const [totpCode, setTotpCode] = useState('');
  const [useBackupCode, setUseBackupCode] = useState(false);

  useEffect(() => {
    onTotpStepChange(step === 'totp');
  }, [step, onTotpStepChange]);

  /* `mutationOptions.onSuccess` aqui SUBSTITUI o handler interno do
   * `useLogin` (a lib espalha `mutationOptions` por cima do próprio,
   * `packages/@refinedev/core`), que era quem disparava o toast de erro —
   * por isso chamamos `open()` (do `notificationProvider`, ligado ao Sonner
   * em App.tsx) manualmente aqui também. */
  const { mutate: login } = useLogin<{
    email: string;
    password: string;
    turnstileToken?: string | null;
  }>({
    mutationOptions: {
      onSuccess: (data) => {
        afterMinPending(pendingStartedAt.current, () => {
          if (!data.success && data.error?.name === 'two_factor_required') {
            setPhase('idle');
            setStep('totp');
            return;
          }
          if (data.success) {
            setPhase('success');
            // Segura o "certo" visível um instante antes do reload completo
            // (ver auth-provider.ts) — sem isso a tela troca rápido demais
            // pra dar tempo de ver o ícone.
            window.setTimeout(() => window.location.assign('/dashboard'), 650);
          } else {
            setPhase('error');
            if (data.error) {
              open?.({
                key: 'login-error',
                type: 'error',
                message: data.error.name,
                description: data.error.message,
              });
            }
            window.setTimeout(() => setPhase('idle'), 1800);
          }
        });
      },
    },
  });
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  // Fase própria (não a `phase` do form de credenciais) — os dois botões
  // são independentes, cada um com seu próprio spinner/certo/x.
  const [passkeyPhase, setPasskeyPhase] = useState<SubmitPhase>('idle');
  const passkeyStartedAt = useRef(0);

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    pendingStartedAt.current = Date.now();
    setPhase('pending');
    login({ email, password, turnstileToken: consumeToken() });
  }

  /* Cerimônia WebAuthn de verdade acontece dentro de `signIn.passkey()`
   * (lib/auth-client.ts) — aqui só reage ao resultado. Sem passo de MFA
   * depois: verificação local (PIN/biometria) é obrigatória no servidor
   * agora (auth-config.ts, hook `authentication.afterVerification`), então
   * a própria passkey já é o segundo fator, não um substituto de senha só.
   *
   * Mensagem de erro SEMPRE genérica de propósito (GENERIC_PASSKEY_LOGIN_ERROR,
   * lib/passkey-errors.ts) — mesmo raciocínio do login por senha
   * (auth-provider.ts: "sem usuário enumerável"): diferenciar "credencial
   * desconhecida" de "verificação falhou" de "expirou" daria pista sobre
   * quais credenciais/contas existem pra quem está tentando. A diferenciação
   * por código (passkeyErrorMessage) continua só pra SettingsPage.tsx, onde
   * quem está gerenciando já é dono autenticado da própria conta. */
  async function onPasskeyLogin() {
    passkeyStartedAt.current = Date.now();
    setPasskeyPhase('pending');
    const { authClient } = await import('../lib/auth-client.js');
    const { data, error } = await authClient.signIn.passkey();
    if (error) {
      // Cancelar o diálogo do navegador é uma ação normal, não um erro do
      // usuário — não assusta com toast nem com o X pra isso.
      if (passkeyErrorCode(error) === 'AUTH_CANCELLED') {
        setPasskeyPhase('idle');
        return;
      }
      afterMinPending(passkeyStartedAt.current, () => {
        setPasskeyPhase('error');
        open?.({
          key: 'passkey-login-error',
          type: 'error',
          message: 'Chave de acesso',
          description: GENERIC_PASSKEY_LOGIN_ERROR,
        });
        window.setTimeout(() => setPasskeyPhase('idle'), 1800);
      });
      return;
    }
    if (data) {
      afterMinPending(passkeyStartedAt.current, () => {
        setPasskeyPhase('success');
        window.setTimeout(() => window.location.assign('/dashboard'), 650);
      });
    }
  }

  // `useCallback` (não função solta) de propósito: o efeito de auto-submit
  // logo abaixo precisa de uma referência estável em suas deps, senão
  // dispararia de novo a cada render deste componente (qualquer re-render,
  // não só quando o código muda) — Biome (`useExhaustiveDependencies`) pegou
  // essa dependência faltando quando a função era recriada a cada chamada.
  const submitTotp = useCallback(
    async (code: string) => {
      pendingStartedAt.current = Date.now();
      setPhase('pending');
      try {
        // Mesmo endpoint pra TOTP de login e pra confirmar a ativação em
        // SettingsPage.tsx (o better-auth diferencia pelo cookie de sessão:
        // aqui não há sessão de verdade ainda, só o cookie curto de desafio
        // que o hook de sign-in/email deixou).
        await apiFetch(
          useBackupCode
            ? '/api/auth/two-factor/verify-backup-code'
            : '/api/auth/two-factor/verify-totp',
          { method: 'POST', body: JSON.stringify({ code }) },
        );
        afterMinPending(pendingStartedAt.current, () => {
          setPhase('success');
          window.setTimeout(() => window.location.assign('/dashboard'), 650);
        });
      } catch (error) {
        afterMinPending(pendingStartedAt.current, () => {
          setPhase('error');
          // Limpa o código digitado — além de ser o padrão de UX em apps com
          // código de 6 dígitos, evita o auto-submit (efeito abaixo) reenviar
          // o mesmo código errado num loop assim que `phase` volta pra 'idle'.
          setTotpCode('');
          open?.({
            key: 'totp-error',
            type: 'error',
            message: 'Verificação em duas etapas',
            description: totpErrorMessage(error),
          });
          window.setTimeout(() => setPhase('idle'), 1800);
        });
      }
    },
    [useBackupCode, open],
  );

  function onSubmitTotp(event: FormEvent) {
    event.preventDefault();
    submitTotp(totpCode);
  }

  // Pedido do usuário: confirma sozinho assim que o 6º dígito é digitado,
  // sem precisar clicar em "Confirmar". Só pro código do app (o de backup
  // não tem tamanho fixo pra detectar "completo"); `phase === 'idle'` evita
  // reenviar enquanto já está confirmando/depois de confirmado.
  useEffect(() => {
    if (!useBackupCode && totpCode.length === 6 && phase === 'idle') {
      submitTotp(totpCode);
    }
  }, [totpCode, useBackupCode, phase, submitTotp]);

  if (step === 'totp') {
    return (
      <form onSubmit={onSubmitTotp} className="ttx-login-split__totp-form">
        <h1 className="ttx-login-split__title" style={{ textAlign: 'center' }}>
          Verificação em duas etapas
        </h1>
        <p className="ttx-login-split__mfa-hint" style={{ textAlign: 'center' }}>
          {useBackupCode
            ? 'Digite um dos seus códigos de backup.'
            : 'Digite o código de 6 dígitos do seu aplicativo autenticador.'}
        </p>
        {useBackupCode ? (
          <div className="ttx-field">
            <label htmlFor="totp-code">Código de backup</label>
            <input
              id="totp-code"
              name="totp-code"
              autoComplete="one-time-code"
              required
              value={totpCode}
              onChange={(e) => setTotpCode(e.target.value)}
            />
          </div>
        ) : (
          <OtpInput value={totpCode} onChange={setTotpCode} />
        )}
        <SubmitButton
          phase={phase}
          idleLabel="Confirmar"
          waitingOn={!useBackupCode && totpCode.length < 6}
        />
        <div className="ttx-login-split__totp-actions">
          <GhostMotionButton
            className="ttx-btn ttx-btn--ghost ttx-login-split__backup-btn"
            onClick={() => {
              setUseBackupCode((v) => !v);
              setTotpCode('');
            }}
          >
            {useBackupCode ? 'Usar código do aplicativo' : 'Usar um código de backup'}
          </GhostMotionButton>
          <GhostMotionButton
            className="ttx-btn ttx-login-split__back-btn"
            onClick={() => {
              setStep('credentials');
              setTotpCode('');
              setPhase('idle');
            }}
          >
            Voltar
          </GhostMotionButton>
        </div>
      </form>
    );
  }

  return (
    <form onSubmit={onSubmit}>
      <h1 className="ttx-login-split__title">Acesse sua conta</h1>
      <IconField
        id="email"
        label="E-mail"
        type="email"
        autoComplete="username"
        placeholder="Seu Email"
        value={email}
        onChange={setEmail}
        icon={<Mail size={18} strokeWidth={2.5} />}
      />
      <PasswordField
        id="password"
        autoComplete="current-password"
        value={password}
        onChange={setPassword}
      />
      <button type="button" className="ttx-login-split__forgot" onClick={onForgotPassword}>
        Esqueci minha senha
      </button>
      {turnstile?.enabled && <div ref={turnstileRef} className="ttx-login-split__turnstile" />}
      <SubmitButton
        phase={phase}
        idleLabel="Entrar"
        waitingOn={(!!turnstile?.enabled && !turnstileToken) || passkeyPhase !== 'idle'}
      />
      {passkeySupported && (
        <SubmitButton
          type="button"
          variant="ghost"
          className="ttx-login-split__passkey-btn"
          phase={passkeyPhase}
          idleLabel={
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <FingerprintPattern size={18} strokeWidth={2.5} />
              Entrar com Passkey
            </span>
          }
          waitingOn={phase !== 'idle'}
          onClick={onPasskeyLogin}
        />
      )}
      <hr className="ttx-login-split__divider" />
      <GhostMotionButton className="ttx-login-split__switch-card" onClick={onSwitchToSignup}>
        <span>
          <strong>Não tem uma conta?</strong>
          <span>Crie sua conta grátis</span>
        </span>
        <ChevronRight size={19} strokeWidth={2.5} />
      </GhostMotionButton>
      <button type="button" className="ttx-login-split__support" disabled title="Em breve">
        <LifeBuoy size={16} strokeWidth={2.5} />
        Precisa de atendimento? Fale conosco
      </button>
    </form>
  );
}

function SignupForm({ onSwitchToLogin }: { onSwitchToLogin: () => void }) {
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phoneCountry, setPhoneCountry] = useState<Country>(BRAZIL);
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [referralCode, setReferralCode] = useState('');
  const [phase, setPhase] = useState<SubmitPhase>('idle');
  const [error, setError] = useState<string | null>(null);
  const pendingStartedAt = useRef(0);
  const { data: turnstile } = useTurnstileConfig();
  const {
    containerRef: turnstileRef,
    token: turnstileToken,
    consumeToken,
    waitForToken,
  } = useTurnstileWidget(turnstile);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    // Validação client-side barata antes de gastar uma chamada de rede —
    // as duas checagens abaixo não dependem do servidor pra saber que vão
    // falhar. `phase` fica em 'idle' nesses casos (não chega a "pending"),
    // então o botão não anima como se tivesse enviado.
    // Só o formato brasileiro tem tamanho conhecido/validado (11 dígitos);
    // pra outros países aceitamos qualquer coisa que pareça um número de
    // verdade (mínimo genérico) em vez de inventar uma regra por país.
    const phoneValid = phoneCountry.iso2 === 'BR' ? phone.length === 11 : phone.length >= 4;
    if (!phoneValid) {
      setError('Informe um celular válido, com DDD.');
      return;
    }
    if (password !== confirmPassword) {
      setError('As senhas não coincidem.');
      return;
    }
    pendingStartedAt.current = Date.now();
    setPhase('pending');
    setError(null);
    try {
      const signUpToken = turnstile?.enabled ? consumeToken() : null;
      await apiFetch('/api/auth/sign-up/email', {
        method: 'POST',
        body: JSON.stringify({
          name,
          email,
          password,
          // Canônico: código do país + número nacional, só dígitos, sem "+"
          // nem máscara — auth-config.ts (additionalField `phone`).
          phone: phoneCountry.dial + phone,
          // Omitido (não string vazia) quando em branco — additionalField
          // opcional no Better Auth (auth-config.ts); enviar '' gravaria uma
          // string vazia em vez de deixar a coluna null.
          ...(referralCode ? { referralCode } : {}),
        }),
        headers: signUpToken ? { 'x-turnstile-token': signUpToken } : {},
      });
      // Token do Turnstile é de uso único — o sign-in automático abaixo
      // precisa do PRÓXIMO token (já em preparo desde o `consumeToken()`
      // acima), não pode reusar o mesmo do sign-up (use-turnstile-widget.ts).
      const signInToken = turnstile?.enabled ? await waitForToken() : null;
      await apiFetch('/api/auth/sign-in/email', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
        headers: signInToken ? { 'x-turnstile-token': signInToken } : {},
      });
      await queryClient.invalidateQueries({ queryKey: ['me'] });
      afterMinPending(pendingStartedAt.current, () => {
        setPhase('success');
        window.setTimeout(() => window.location.assign('/dashboard'), 650);
      });
    } catch (caught) {
      const message =
        caught instanceof ApiError ? caught.message : 'Não foi possível criar a conta';
      afterMinPending(pendingStartedAt.current, () => {
        setError(message);
        setPhase('error');
        window.setTimeout(() => setPhase('idle'), 1800);
      });
    }
  }

  return (
    <form onSubmit={onSubmit}>
      <h1 className="ttx-login-split__title">Criar conta</h1>
      <IconField
        id="name"
        label="Nome completo"
        placeholder="Digite seu nome completo"
        value={name}
        onChange={setName}
        icon={<User size={18} strokeWidth={2.5} />}
      />
      <IconField
        id="signup-email"
        label="E-mail"
        type="email"
        autoComplete="email"
        placeholder="Digite seu e-mail"
        value={email}
        onChange={setEmail}
        icon={<Mail size={18} strokeWidth={2.5} />}
      />
      <PhoneField
        id="phone"
        country={phoneCountry}
        onCountryChange={setPhoneCountry}
        value={phone}
        onChange={setPhone}
      />
      <PasswordField
        id="signup-password"
        autoComplete="new-password"
        value={password}
        onChange={setPassword}
        minLength={8}
      />
      <PasswordField
        id="signup-confirm-password"
        label="Confirmar senha"
        autoComplete="new-password"
        value={confirmPassword}
        onChange={setConfirmPassword}
        minLength={8}
      />
      <IconField
        id="referral-code"
        label="Código de Indicação"
        autoComplete="off"
        placeholder="Se tiver um código, digite aqui"
        required={false}
        value={referralCode}
        onChange={setReferralCode}
        icon={<Gift size={18} strokeWidth={2.5} />}
      />
      {error && (
        <p role="alert" className="ttx-login-split__error">
          {error}
        </p>
      )}
      {turnstile?.enabled && <div ref={turnstileRef} className="ttx-login-split__turnstile" />}
      <SubmitButton
        phase={phase}
        idleLabel="Criar conta"
        waitingOn={!!turnstile?.enabled && !turnstileToken}
      />
      <hr className="ttx-login-split__divider" />
      <GhostMotionButton className="ttx-login-split__switch-card" onClick={onSwitchToLogin}>
        <span>
          <strong>Já tem uma conta?</strong>
          <span>Entrar</span>
        </span>
        <ChevronRight size={19} strokeWidth={2.5} />
      </GhostMotionButton>
    </form>
  );
}

/**
 * Traços dos três abaixo copiados exatamente do node_modules/lucide-react
 * (`check.mjs`, `x.mjs`, `loader-circle.mjs`) — mesmas coordenadas dos
 * ícones reais da lib (pedido do usuário: usar a biblioteca de ícones do
 * plano em vez de SVG inventado à mão), só que como `motion.path`/
 * `motion.svg` em vez do componente pronto, porque o giro contínuo do
 * spinner e o traço "desenhado" do certo/x (`pathLength`) precisam de
 * acesso direto ao path — não dá pra animar isso por fora envolvendo o
 * componente do lucide.
 */

/** Arco de ~270° (o mesmo path do `LoaderCircle`/`Loader2` do lucide),
 * girando sem parar — `repeat: Infinity` com `ease: 'linear'` pra não ter
 * nenhum soluço na volta de 360° pra 0° (visualmente idênticos). */
function SpinnerIcon() {
  return (
    <motion.svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      animate={{ rotate: 360 }}
      transition={{ repeat: Number.POSITIVE_INFINITY, duration: 0.7, ease: 'linear' }}
    >
      <path
        d="M21 12a9 9 0 1 1-6.219-8.56"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
    </motion.svg>
  );
}

/** Traço "desenhado" (`pathLength` de 0 a 1) em vez de aparecer pronto. */
function CheckIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <motion.path
        d="M20 6 9 17l-5-5"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        initial={{ pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: 0.35, ease: 'easeOut' }}
      />
    </svg>
  );
}

function CrossIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <motion.path
        d="M18 6 6 18"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
        initial={{ pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: 0.25, ease: 'easeOut' }}
      />
      <motion.path
        d="m6 6 12 12"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
        initial={{ pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: 0.25, ease: 'easeOut', delay: 0.15 }}
      />
    </svg>
  );
}
