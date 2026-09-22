import { type ReactNode, useEffect, useState } from 'react';

/**
 * Shell único do painel (seção 5.3A/5.2 do plano): sidebar recolhível no
 * mobile (off-canvas), header fixo, uma landmark `<main>`. Estilos em
 * `styles.css` — este pacote builda com `tsc` puro (sem bundler), então CSS
 * não é importado daqui; quem consome (apps/panel) importa
 * `@fintech-titans/ui/styles.css` uma vez no topo do app.
 */
export function AppShell({
  brand,
  nav,
  headerActions,
  children,
}: {
  brand: ReactNode;
  nav: ReactNode;
  headerActions?: ReactNode;
  children: ReactNode;
}) {
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  useEffect(() => {
    if (!mobileNavOpen) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setMobileNavOpen(false);
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [mobileNavOpen]);

  return (
    <div className="ttx-shell" data-mobile-nav-open={mobileNavOpen || undefined}>
      <a className="ttx-shell__skip-link" href="#ttx-main">
        Pular para o conteúdo
      </a>

      <header className="ttx-shell__header">
        <button
          type="button"
          className="ttx-shell__nav-toggle"
          aria-expanded={mobileNavOpen}
          aria-controls="ttx-shell-nav"
          onClick={() => setMobileNavOpen((open) => !open)}
        >
          <MenuIcon />
          <span className="ttx-visually-hidden">
            {mobileNavOpen ? 'Fechar menu' : 'Abrir menu'}
          </span>
        </button>
        <span className="ttx-shell__brand">{brand}</span>
        <div className="ttx-shell__header-actions">{headerActions}</div>
      </header>

      {/* biome-ignore lint/a11y/useKeyWithClickEvents: delegação de clique vindo de <a> reais dentro do nav — Enter num link já dispara "click" nativamente, não precisa de handler de teclado próprio aqui. */}
      <nav
        id="ttx-shell-nav"
        className="ttx-shell__nav"
        aria-label="Navegação principal"
        onClick={(event) => {
          // Fecha o menu off-canvas do mobile ao navegar (delegação: qualquer
          // link dentro do nav, sem precisar que cada item saiba do shell).
          if ((event.target as HTMLElement).closest('a')) setMobileNavOpen(false);
        }}
      >
        {nav}
      </nav>

      {mobileNavOpen && (
        <button
          type="button"
          className="ttx-shell__backdrop"
          aria-label="Fechar menu"
          onClick={() => setMobileNavOpen(false)}
        />
      )}

      <main id="ttx-main" className="ttx-shell__main">
        {children}
      </main>
    </div>
  );
}

function MenuIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" aria-hidden="true">
      <path
        d="M4 6h16M4 12h16M4 18h16"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}
